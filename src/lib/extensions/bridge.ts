import type {
  AttachmentRef,
  AuthStatus,
  Conversation,
  Message,
  ProviderAdapter,
  ProviderEvent,
  SearchResult,
  SendInput,
  SetupInfo,
} from "../providers/types";

/** Nome de evento Tauri para eventos de uma bridge. O Tauri só aceita
 *  alfanuméricos, `-`, `/`, `:` e `_`; ids como `com.strawberry.signal` têm
 *  pontos, por isso são sanitizados (`.` → `_`) de forma idêntica no Rust. */
export function bridgeEventName(providerId: string): string {
  return `bridge-event-${providerId.replace(/[^a-zA-Z0-9_\-/:]/g, "_")}`;
}

/** Resolve URLs relativas de anexos (`/media/:id`) contra a origem da bridge. */
function absolutizeUrl(baseUrl: string, url?: string): string | undefined {
  if (!url) return undefined;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return url.startsWith("/") ? `${baseUrl}${url}` : `${baseUrl}/${url}`;
}

function withAbsoluteAttachmentUrls(baseUrl: string, message: Message): Message {
  if (!message.attachments?.length) return message;
  return {
    ...message,
    attachments: message.attachments.map((a) => {
      const url = absolutizeUrl(baseUrl, a.url);
      return url && url !== a.url ? { ...a, url } : a;
    }),
  };
}

/** URLs `blob:` são previews locais da app: não fazem sentido para a bridge. */
function forWire(attachments?: AttachmentRef[]): AttachmentRef[] | undefined {
  return attachments?.map((a) => (a.url?.startsWith("blob:") ? { ...a, url: undefined } : a));
}

/**
 * Cliente do protocolo Bridge v1 (REST + SSE).
 *
 * Endpoints esperados numa extensão bridge:
 *   GET  /health                       → { ok: true }
 *   GET  /capabilities                 → { capabilities: string[] }
 *   GET  /conversations                → Conversation[]
 *   GET  /conversations/:id/messages   → Message[]
 *   POST /messages/send { conversationId, text, replyTo?, attachments? } → Message
 *   POST /messages/edit { messageId, text }
 *   POST /messages/delete { conversationId, messageId }  (v1.2, opcional; 501 sem handler)
 *   GET  /conversations/:id/messages/search?q=…         (v1.3, opcional; 501 sem handler)
 *   POST /messages/react { messageId, reaction }
 *   POST /messages/typing { conversationId, typing }  (opcional; 501 sem handler)
 *   POST /messages/read { conversationId, messageIds }  (v1.4, opcional; 501 sem handler)
 *   GET  /events  (SSE: ProviderEvent em JSON, campo `data`)
 *
 * Bridge v1.1 (extensões com sessão pessoal, opcionais):
 *   GET  /auth/status → { state, detail? }   (404 = bridge sem fluxo de login)
 *   GET  /auth/qr     → { qr: string }        (data URL de imagem ou texto URI)
 *   POST /auth/cookie { value }               (importa cookie de sessão, só localhost)
 *   POST /auth/logout                         (termina sessão remota + local)
 *
 * Bridge v1.5 (setup de dependências, opcional; ver `setup` em /auth/status):
 *   POST /setup/install → SetupInfo | null (inicia download; 501 sem handler)
 *   POST /setup/cancel  → { ok: true }     (aborta download em curso)
 *
 * As conversas/mensagens devolvidas já vêm no formato normalizado de
 * `providers/types.ts`, com providerId = id da extensão.
 *
 * Transporte stdio (M2, desktop): os mesmos métodos vão por JSON-RPC
 * NDJSON para o núcleo Rust (`bridge_rpc`), sem porta nenhuma; eventos
 * chegam pelo evento Tauri `bridge-event-<id sanitizado>` e media `/media/:id` vem
 * como data URL via `getMedia`. Browser/dev continua em HTTP+SSE.
 *
 * Token de bridge remota (M3a, só HTTP): se a bridge corre com
 * STRAWBERRY_BRIDGE_TOKEN, o adapter envia `Authorization: Bearer …` em
 * fetch e `?token=` só no SSE /events (EventSource não manda headers).
 * O token vive só em memória de runtime (nunca persistido — ver store.ts).
 */
export class BridgeAdapter implements ProviderAdapter {
  readonly capabilities: ProviderAdapter["capabilities"];
  private source: EventSource | null = null;
  /** `runtimeId` é o id da CONTA (processo stdio, evento Tauri, prefixo das
   *  conversas); `providerId` é o id da extensão (providerId das conversas). */
  private readonly runtimeId: string;

  constructor(
    runtimeId: string,
    readonly providerId: string,
    private baseUrl: string,
    capabilities: ProviderAdapter["capabilities"],
    private readonly stdio = false,
    private readonly token?: string,
  ) {
    this.runtimeId = runtimeId;
    this.capabilities = capabilities;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  private async rpc<T>(method: string, params?: unknown): Promise<T> {
    const mod = await import("@tauri-apps/api/core");
    return mod.invoke<T>("bridge_rpc", { id: this.runtimeId, method, params: params ?? null });
  }

  private externalId(conversationId: string): string {
    return conversationId.split(":").slice(1).join(":");
  }

  /** stdio: um URL `/media/:id` vira data URL via RPC (undefined se falhar). */
  private async resolveMediaUrl(url: string | undefined): Promise<string | undefined> {
    const match = url?.match(/^\/media\/(.+)$/);
    if (!match) return url;
    try {
      const media = await this.rpc<{ contentType?: string; dataBase64?: string }>("getMedia", {
        id: decodeURIComponent(match[1]),
      });
      return media.dataBase64
        ? `data:${media.contentType ?? "application/octet-stream"};base64,${media.dataBase64}`
        : undefined;
    } catch {
      return undefined;
    }
  }

  /** stdio: anexos `/media/:id` são descarregados em data URLs via RPC. */
  private async resolveMediaUrls(messages: Message[]): Promise<Message[]> {
    if (!this.stdio) return messages;
    return Promise.all(
      messages.map(async (m) => {
        if (!m.attachments?.length) return m;
        const attachments = await Promise.all(
          m.attachments.map(async (a) => ({ ...a, url: await this.resolveMediaUrl(a.url) })),
        );
        return { ...m, attachments };
      }),
    );
  }

  private authHeaders(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { Accept: "application/json", ...this.authHeaders() },
    });
    if (!res.ok) throw new Error(`Bridge ${res.status} em ${path}`);
    return (await res.json()) as T;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      // Propaga o { error } da bridge em vez de um genérico "Bridge 5xx":
      // é a única pista visível no tooltip "Failed" da mensagem.
      let detail = "";
      try {
        const data = (await res.json()) as { error?: string; message?: string };
        detail = data.error ?? data.message ?? "";
      } catch {
        detail = "";
      }
      throw new Error(detail ? `${detail} (Bridge ${res.status} em ${path})` : `Bridge ${res.status} em ${path}`);
    }
    return (await res.json()) as T;
  }

  async health(): Promise<boolean> {
    try {
      const data = this.stdio
        ? await this.rpc<{ ok?: boolean }>("health")
        : await this.get<{ ok?: boolean }>("/health");
      return data.ok === true;
    } catch {
      return false;
    }
  }

  async listConversations(): Promise<Conversation[]> {
    const list = this.stdio
      ? await this.rpc<Conversation[]>("conversations", {})
      : await this.get<Conversation[]>("/conversations");
    return Promise.all(
      list.map(async (c) => {
        // A bridge devolve ids prefixados com o id da extensão; na app a
        // conversa pertence à CONTA (runtimeId) mas mantém providerId da
        // extensão para capabilities/filtros/ícones.
        const raw = c.id ?? "";
        const colon = raw.indexOf(":");
        const external = colon >= 0 ? raw.slice(colon + 1) : raw;
        return {
          ...c,
          id: `${this.runtimeId}:${external}`,
          externalId: c.externalId || external,
          accountId: this.runtimeId,
          providerId: this.providerId,
          capabilities: this.capabilities,
          // stdio: `/media/…` relativo daria 404 na origem Tauri — descarrega
          // o avatar em data URL (falha → undefined, a UI usa as iniciais).
          avatarUrl: this.stdio ? await this.resolveMediaUrl(c.avatarUrl) : absolutizeUrl(this.baseUrl, c.avatarUrl),
        };
      }),
    );
  }

  async listMessages(conversationId: string): Promise<Message[]> {
    const externalId = this.externalId(conversationId);
    if (this.stdio) {
      const list = await this.rpc<Message[]>("messages", { conversationId: externalId });
      return this.resolveMediaUrls(list);
    }
    const list = await this.get<Message[]>(`/conversations/${encodeURIComponent(externalId)}/messages`);
    return list.map((m) => withAbsoluteAttachmentUrls(this.baseUrl, m));
  }

  /** Bridge v1.3 (opcional): pesquisa no histórico do provider. Rejeita com
   *  erro HTTP 501/404 (ou `BridgeError` no stdio) quando sem handler — quem
   *  chama decide o fallback para pesquisa local. */
  async searchMessages(conversationId: string, query: string, limit?: number): Promise<SearchResult> {
    const externalId = this.externalId(conversationId);
    const params = new URLSearchParams({ q: query });
    if (limit != null) params.set("limit", String(limit));
    if (this.stdio) {
      const data = await this.rpc<SearchResult | Message[]>("search", {
        conversationId: externalId,
        q: query,
        ...(limit != null ? { limit } : {}),
      });
      const list = Array.isArray(data) ? data : data.messages;
      return {
        messages: await this.resolveMediaUrls(list ?? []),
        ...(!Array.isArray(data) && data.total != null ? { total: data.total } : {}),
      };
    }
    const data = await this.get<SearchResult | Message[]>(
      `/conversations/${encodeURIComponent(externalId)}/messages/search?${params.toString()}`,
    );
    const list = Array.isArray(data) ? data : data.messages;
    return {
      messages: (list ?? []).map((m) => withAbsoluteAttachmentUrls(this.baseUrl, m)),
      ...(!Array.isArray(data) && data.total != null ? { total: data.total } : {}),
    };
  }

  async sendMessage(conversationId: string, input: SendInput): Promise<Message> {
    const externalId = this.externalId(conversationId);
    const body = {
      conversationId: externalId,
      text: input.text,
      replyTo: input.replyTo,
      attachments: forWire(input.attachments),
    };
    if (this.stdio) {
      const sent = await this.rpc<Message>("send", body);
      const [resolved] = await this.resolveMediaUrls([sent]);
      return resolved;
    }
    const sent = await this.post<Message>("/messages/send", body);
    return withAbsoluteAttachmentUrls(this.baseUrl, sent);
  }

  async editMessage(messageId: string, text: string): Promise<void> {
    if (this.stdio) return this.rpc("edit", { messageId, text });
    await this.post("/messages/edit", { messageId, text });
  }

  /** Bridge v1.2: apaga a mensagem NO provider (≠ hide local). Rejeita com
   *  erro do post() em bridges sem handler (501) — quem chama decide o fallback. */
  async deleteMessage(conversationId: string, messageId: string): Promise<void> {
    const externalId = this.externalId(conversationId);
    if (this.stdio) return this.rpc("delete", { conversationId: externalId, messageId });
    await this.post("/messages/delete", { conversationId: externalId, messageId });
  }

  async reactToMessage(messageId: string, reaction: string): Promise<void> {
    if (this.stdio) return this.rpc("react", { messageId, reaction });
    await this.post("/messages/react", { messageId, reaction });
  }

  /** Typing de saída (opcional): rejeita com 501/404 em bridges sem handler —
   *  quem chama (store) engole a falha, é fire-and-forget. */
  async setTyping(conversationId: string, typing: boolean): Promise<void> {
    const externalId = this.externalId(conversationId);
    if (this.stdio) return this.rpc("typing", { conversationId: externalId, typing });
    await this.post("/messages/typing", { conversationId: externalId, typing });
  }

  /** Confirmação de leitura de saída (Bridge v1.4, opcional): rejeita com
   *  501/404 em bridges sem handler — quem chama (store) engole a falha, é
   *  fire-and-forget. Só é chamado com a capability `readReceipts` e a
   *  definição ligada; `messageIds` são só os ids recém-lidos localmente. */
  async markConversationRead(conversationId: string, messageIds: string[]): Promise<void> {
    const externalId = this.externalId(conversationId);
    if (this.stdio) return this.rpc("read", { conversationId: externalId, messageIds });
    await this.post("/messages/read", { conversationId: externalId, messageIds });
  }

  /**
   * Pede à bridge para ocultar uma mensagem localmente (persistido do lado
   * dela), para o próximo sync não a ressuscitar. Opcional no protocolo:
   * bridges sem `/messages/hide` devolvem 404 — a remoção fica só na app.
   */
  async hideMessage(conversationId: string, messageId: string): Promise<boolean> {
    const externalId = this.externalId(conversationId);
    try {
      if (this.stdio) await this.rpc("hide", { conversationId: externalId, messageId });
      else await this.post("/messages/hide", { conversationId: externalId, messageId });
      return true;
    } catch {
      return false;
    }
  }

  /** Bridge v1.1: estado de login; `null` se a bridge não implementa /auth/*. */
  async getAuthStatus(): Promise<AuthStatus | null> {
    try {
      return this.stdio
        ? await this.rpc<AuthStatus>("authStatus")
        : await this.get<AuthStatus>("/auth/status");
    } catch {
      return null;
    }
  }

  /** Bridge v1.1: QR atual (data URL ou URI em texto); `null` se indisponível. */
  async getAuthQr(): Promise<string | null> {
    try {
      const data = this.stdio
        ? await this.rpc<{ qr?: string }>("authQr")
        : await this.get<{ qr?: string }>("/auth/qr");
      return data.qr ?? null;
    } catch {
      return null;
    }
  }

  /** Bridge v1.1: importa cookie de sessão (enviado só para 127.0.0.1). */
  async submitAuthCookie(value: string): Promise<AuthStatus> {
    return this.stdio
      ? this.rpc<AuthStatus>("authCookie", { value })
      : this.post<AuthStatus>("/auth/cookie", { value });
  }

  /** Bridge v1.1: termina a sessão remota e apaga a sessão local da bridge. */
  async logout(): Promise<void> {
    if (this.stdio) return this.rpc("authLogout", {});
    await this.post("/auth/logout", {});
  }

  /**
   * Bridge v1.5: inicia a instalação das dependências (só deve ser chamado
   * depois de o utilizador ter visto e aceitado o que vai ser descarregado).
   * Devolve o estado corrente; `null` se já não faltar nada.
   */
  async runSetup(): Promise<SetupInfo | null> {
    return this.stdio
      ? this.rpc<SetupInfo | null>("setupInstall", {})
      : this.post<SetupInfo | null>("/setup/install", {});
  }

  /** Bridge v1.5: cancela uma instalação em curso e limpa temporários. */
  async cancelSetup(): Promise<void> {
    if (this.stdio) {
      await this.rpc("setupCancel", {});
      return;
    }
    await this.post("/setup/cancel", {});
  }

  subscribe(
    handler: (event: ProviderEvent) => void,
    options?: { onReconnect?: () => void },
  ): () => void {
    if (this.stdio) {
      // Eventos via Tauri (`bridge-event-<id sanitizado>`), reemitidos pelo supervisor Rust.
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void import("@tauri-apps/api/event")
        .then(({ listen }) =>
          listen<ProviderEvent>(bridgeEventName(this.runtimeId), (e) => {
            const event = e.payload;
            if (event.type === "message.created" || event.type === "message.updated") {
              void this.resolveMediaUrls([event.message]).then(([message]) =>
                handler({ ...event, message }),
              );
            } else {
              handler(event);
            }
          }),
        )
        .then((fn) => {
          if (cancelled) fn();
          else {
            unlisten = fn;
            // Ligação de eventos (re)estabelecida: eventos emitidos entre o
            // arranque da bridge e este listen() perderam-se. Quem chama
            // decide se ressincroniza (guardado pelo estado `connected`).
            options?.onReconnect?.();
          }
        })
        .catch(() => {
          /* sem Tauri: nenhuma subscrição */
        });
      return () => {
        cancelled = true;
        unlisten?.();
      };
    }
    if (typeof EventSource === "undefined") return () => {};
    this.source?.close(); // reconexão: nunca duas ligações SSE ao mesmo tempo
    // EventSource não envia headers: com token, vai em ?token= (só aqui).
    const eventsUrl = this.token
      ? `${this.baseUrl}/events?token=${encodeURIComponent(this.token)}`
      : `${this.baseUrl}/events`;
    this.source = new EventSource(eventsUrl);
    // EventSource reconecta sozinho após uma queda, mas os eventos desse
    // intervalo não são repetidos: avisar na 2.ª abertura em diante (a 1.ª
    // é coberta pelo sync do connectExtension).
    let opened = false;
    this.source.onopen = () => {
      if (opened) options?.onReconnect?.();
      opened = true;
    };
    this.source.onmessage = (ev) => {
      try {
        const event = JSON.parse(ev.data) as ProviderEvent;
        if (event.type === "message.created" || event.type === "message.updated") {
          handler({ ...event, message: withAbsoluteAttachmentUrls(this.baseUrl, event.message) });
        } else {
          handler(event);
        }
      } catch {
        /* evento malformado da bridge: ignorar */
      }
    };
    return () => {
      this.source?.close();
      this.source = null;
    };
  }
}

/** Factory com transporte à escolha: stdio (desktop gerido) ou HTTP (externo/browser).
 *  `token` (M3a) só se aplica ao HTTP de bridges remotas com STRAWBERRY_BRIDGE_TOKEN. */
export function createBridgeAdapter(
  runtimeId: string,
  providerId: string,
  endpoint: string,
  capabilities: ProviderAdapter["capabilities"],
  stdio = false,
  token?: string,
): BridgeAdapter {
  return new BridgeAdapter(runtimeId, providerId, endpoint, capabilities, stdio, token);
}
