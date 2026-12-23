import type {
  AttachmentRef,
  AuthStatus,
  Conversation,
  Message,
  ProviderAdapter,
  ProviderEvent,
  SendInput,
} from "../providers/types";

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
 *   POST /messages/react { messageId, reaction }
 *   GET  /events  (SSE: ProviderEvent em JSON, campo `data`)
 *
 * Bridge v1.1 (extensões com sessão pessoal, opcionais):
 *   GET  /auth/status → { state, detail? }   (404 = bridge sem fluxo de login)
 *   GET  /auth/qr     → { qr: string }        (data URL de imagem ou texto URI)
 *   POST /auth/cookie { value }               (importa cookie de sessão, só localhost)
 *   POST /auth/logout                         (termina sessão remota + local)
 *
 * As conversas/mensagens devolvidas já vêm no formato normalizado de
 * `providers/types.ts`, com providerId = id da extensão.
 */
export class BridgeAdapter implements ProviderAdapter {
  readonly capabilities: ProviderAdapter["capabilities"];
  private source: EventSource | null = null;

  constructor(
    readonly providerId: string,
    private baseUrl: string,
    capabilities: ProviderAdapter["capabilities"],
  ) {
    this.capabilities = capabilities;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Bridge ${res.status} em ${path}`);
    return (await res.json()) as T;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Bridge ${res.status} em ${path}`);
    return (await res.json()) as T;
  }

  async health(): Promise<boolean> {
    try {
      const data = await this.get<{ ok?: boolean }>("/health");
      return data.ok === true;
    } catch {
      return false;
    }
  }

  async listConversations(): Promise<Conversation[]> {
    const list = await this.get<Conversation[]>("/conversations");
    return list.map((c) => ({
      ...c,
      providerId: this.providerId,
      capabilities: this.capabilities,
      avatarUrl: absolutizeUrl(this.baseUrl, c.avatarUrl),
    }));
  }

  async listMessages(conversationId: string): Promise<Message[]> {
    const externalId = conversationId.split(":").slice(1).join(":");
    const list = await this.get<Message[]>(`/conversations/${encodeURIComponent(externalId)}/messages`);
    return list.map((m) => withAbsoluteAttachmentUrls(this.baseUrl, m));
  }

  async sendMessage(conversationId: string, input: SendInput): Promise<Message> {
    const externalId = conversationId.split(":").slice(1).join(":");
    const sent = await this.post<Message>("/messages/send", {
      conversationId: externalId,
      text: input.text,
      replyTo: input.replyTo,
      attachments: forWire(input.attachments),
    });
    return withAbsoluteAttachmentUrls(this.baseUrl, sent);
  }

  async editMessage(messageId: string, text: string): Promise<void> {
    await this.post("/messages/edit", { messageId, text });
  }

  async reactToMessage(messageId: string, reaction: string): Promise<void> {
    await this.post("/messages/react", { messageId, reaction });
  }

  /**
   * Pede à bridge para ocultar uma mensagem localmente (persistido do lado
   * dela), para o próximo sync não a ressuscitar. Opcional no protocolo:
   * bridges sem `/messages/hide` devolvem 404 — a remoção fica só na app.
   */
  async hideMessage(conversationId: string, messageId: string): Promise<boolean> {
    const externalId = conversationId.split(":").slice(1).join(":");
    try {
      await this.post("/messages/hide", { conversationId: externalId, messageId });
      return true;
    } catch {
      return false;
    }
  }

  /** Bridge v1.1: estado de login; `null` se a bridge não implementa /auth/*. */
  async getAuthStatus(): Promise<AuthStatus | null> {
    try {
      return await this.get<AuthStatus>("/auth/status");
    } catch {
      return null;
    }
  }

  /** Bridge v1.1: QR atual (data URL ou URI em texto); `null` se indisponível. */
  async getAuthQr(): Promise<string | null> {
    try {
      const data = await this.get<{ qr?: string }>("/auth/qr");
      return data.qr ?? null;
    } catch {
      return null;
    }
  }

  /** Bridge v1.1: importa cookie de sessão (enviado só para 127.0.0.1). */
  async submitAuthCookie(value: string): Promise<AuthStatus> {
    return this.post<AuthStatus>("/auth/cookie", { value });
  }

  /** Bridge v1.1: termina a sessão remota e apaga a sessão local da bridge. */
  async logout(): Promise<void> {
    await this.post("/auth/logout", {});
  }

  subscribe(handler: (event: ProviderEvent) => void): () => void {
    if (typeof EventSource === "undefined") return () => {};
    this.source?.close(); // reconexão: nunca duas ligações SSE ao mesmo tempo
    this.source = new EventSource(`${this.baseUrl}/events`);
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
