import type {
  AttachmentPage,
  AttachmentPageEntry,
  AttachmentPageKind,
  AttachmentRef,
  AuthStatus,
  Conversation,
  ListAttachmentsOptions,
  ListMessagesOptions,
  Message,
  MessagePage,
  ProviderAdapter,
  ProviderEvent,
  SearchResult,
  SendInput,
  SetupInfo,
  SpaceRef,
} from "../providers/types";
import {
  clearResolvedMediaUrls,
  mediaProxyUrl,
  rewriteMessageMediaUrls,
} from "../media/attachmentMedia";
import { effectiveCapabilities, normalizeSendRestriction } from "./conversationCapabilities";

/** Nome de evento Tauri para eventos de uma bridge. O Tauri só aceita
 *  alfanuméricos, `-`, `/`, `:` e `_`; ids como `com.strawberry.signal` têm
 *  pontos, por isso são sanitizados (`.` → `_`) de forma idêntica no Rust. */
export function bridgeEventName(providerId: string): string {
  return `bridge-event-${providerId.replace(/[^a-zA-Z0-9_\-/:]/g, "_")}`;
}

/** Resolve URLs relativas de anexos (`/media/:id`) contra a origem da bridge. */
function absolutizeUrl(baseUrl: string, url?: string): string | undefined {
  if (!url) return undefined;
  if (/^(https?:|data:|blob:|sbmedia:)/i.test(url)) return url;
  return url.startsWith("/") ? `${baseUrl}${url}` : `${baseUrl}/${url}`;
}

type ReplyToContract = NonNullable<Message["replyTo"]>;

/** `replyTo` do contrato: objeto {id?, author, text}. Bridges que emitem só o
 *  id (string solta) são convertidas com author/text vazios; campos não-string
 *  são coagidos para "" em vez de propagarem undefined à UI. */
function sanitizeReplyTo(raw: unknown): ReplyToContract | undefined {
  if (typeof raw === "string") return raw ? { id: raw, author: "", text: "" } : undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" && obj.id ? obj.id : undefined;
  const author = typeof obj.author === "string" ? obj.author : "";
  const text = typeof obj.text === "string" ? obj.text : "";
  if (!id && !author && !text) return undefined;
  return {
    ...(id ? { id } : {}),
    author,
    text,
    ...(obj.authorIsYou === true ? { authorIsYou: true } : {}),
  };
}

/** Garante `text` string e `replyTo` no formato do contrato em mensagens vindas
 *  do wire, para nenhuma bridge rebentar o render com campos em falta. */
function sanitizeBridgeMessage(message: Message): Message {
  if (!message || typeof message !== "object") return message;
  const replyTo = sanitizeReplyTo((message as { replyTo?: unknown }).replyTo);
  const text = typeof message.text === "string" ? message.text : "";
  if (text === message.text && replyTo === message.replyTo) return message;
  return { ...message, text, replyTo };
}

/** Normaliza a resposta de `messages`: array (bridge legada) ou página v1.7. */
function normalizeMessagePage(raw: unknown): MessagePage {
  if (Array.isArray(raw))
    return { messages: (raw as Message[]).map(sanitizeBridgeMessage), hasMore: false };
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const messages = Array.isArray(obj.messages)
      ? (obj.messages as Message[]).map(sanitizeBridgeMessage)
      : [];
    let hasMore = obj.hasMore === true;
    let nextCursor =
      typeof obj.nextCursor === "string" && obj.nextCursor ? obj.nextCursor : undefined;
    if (hasMore && !nextCursor) {
      const oldest = messages[0]?.id;
      if (oldest) nextCursor = oldest;
      else hasMore = false;
    }
    return {
      messages,
      hasMore,
      ...(nextCursor ? { nextCursor } : {}),
      ...(typeof obj.total === "number" ? { total: obj.total } : {}),
    };
  }
  return { messages: [], hasMore: false };
}

const ATTACHMENT_PAGE_KINDS: AttachmentPageKind[] = ["image", "video", "audio", "sticker", "file"];

/** Anexo da página de anexos: só a allowlist de metadados do contrato
 *  (campos ausentes omitidos; nunca texto/bytes vindos do wire). */
function normalizePageAttachment(raw: unknown): AttachmentRef | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const kind =
    typeof obj.kind === "string" && (ATTACHMENT_PAGE_KINDS as string[]).includes(obj.kind)
      ? (obj.kind as AttachmentPageKind)
      : obj.kind === "voice"
        ? "voice"
        : undefined;
  const waveform = Array.isArray(obj.waveform)
    ? obj.waveform.filter((v): v is number => typeof v === "number")
    : undefined;
  return {
    name: typeof obj.name === "string" ? obj.name : "",
    meta: typeof obj.meta === "string" ? obj.meta : "",
    ...(kind ? { kind } : {}),
    ...(typeof obj.mimeType === "string" ? { mimeType: obj.mimeType } : {}),
    ...(typeof obj.url === "string" ? { url: obj.url } : {}),
    ...(typeof obj.sizeBytes === "number" ? { sizeBytes: obj.sizeBytes } : {}),
    ...(typeof obj.durationMs === "number" ? { durationMs: obj.durationMs } : {}),
    ...(waveform?.length ? { waveform } : {}),
  };
}

/** Normaliza a resposta de `attachments`: entradas válidas na ordem do
 *  servidor (mais recente → mais antiga, mesma mensagem contígua). Sem
 *  `nextCursor` com `hasMore`, deriva-o do `messageId` da última entrada. */
function normalizeAttachmentPage(raw: unknown): AttachmentPage {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { entries: [], hasMore: false };
  }
  const obj = raw as Record<string, unknown>;
  const entries: AttachmentPageEntry[] = [];
  if (Array.isArray(obj.entries)) {
    for (const item of obj.entries) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      const messageId = typeof entry.messageId === "string" ? entry.messageId : "";
      const attachment = normalizePageAttachment(entry.attachment);
      if (!messageId || !attachment) continue;
      entries.push({
        messageId,
        ...(typeof entry.ts === "number" ? { ts: entry.ts } : {}),
        attachment,
      });
    }
  }
  let hasMore = obj.hasMore === true;
  let nextCursor =
    typeof obj.nextCursor === "string" && obj.nextCursor ? obj.nextCursor : undefined;
  if (hasMore && !nextCursor) {
    const last = entries[entries.length - 1]?.messageId;
    if (last) nextCursor = last;
    else hasMore = false;
  }
  return {
    entries,
    hasMore,
    ...(nextCursor ? { nextCursor } : {}),
    ...(typeof obj.total === "number" ? { total: obj.total } : {}),
  };
}

/** Conversas cuja bridge respondeu sem paginação (array legado em vez de
 *  `{messages,hasMore,nextCursor}`): o histórico fica com `hasMore=false` e
 *  não há páginas antigas para carregar além das mensagens já carregadas. */
const conversationsWithoutPagination = new Set<string>();

/** `true` quando a última resposta de mensagens desta conversa caiu no
 *  fallback sem paginação da bridge (array legado, `hasMore=false`). */
export function messagePaginationUnavailable(conversationId: string): boolean {
  return conversationsWithoutPagination.has(conversationId);
}

function noteMessagePagePagination(conversationId: string, raw: unknown): void {
  if (!Array.isArray(raw)) {
    conversationsWithoutPagination.delete(conversationId);
    return;
  }
  if (conversationsWithoutPagination.has(conversationId)) return;
  conversationsWithoutPagination.add(conversationId);
  console.warn(
    `[bridge] extensão sem paginação de mensagens na conversa ${conversationId}: fallback hasMore=false; só estão disponíveis as mensagens já carregadas`,
  );
}

function withAbsoluteAttachmentUrls(baseUrl: string, message: Message): Message {
  if (!message.attachments?.length) return message;
  let changed = false;
  const attachments = message.attachments.map((a) => {
    const url = absolutizeUrl(baseUrl, a.url);
    if (url === a.url) return a;
    changed = true;
    return { ...a, url };
  });
  return changed ? { ...message, attachments } : message;
}

/**
 * Cache de media resolvida (stdio: `/media/:id` → data URL) por conta.
 * Evita re-descarregar e duplicar payloads base64 a cada sync; o mesmo URL
 * devolve a mesma string (referência partilhada) enquanto as mensagens a usam.
 * Bounded (LRU por inserção + teto de caracteres) para não reter media antiga.
 */
const MEDIA_CACHE_MAX_ENTRIES = 512;
const MEDIA_CACHE_MAX_CHARS = 32 * 1024 * 1024;
const MEDIA_RESOLVE_CONCURRENCY = 4;

interface AccountMediaCache {
  entries: Map<string, string>;
  chars: number;
}
const mediaCaches = new Map<string, AccountMediaCache>();
const mediaInFlight = new Map<string, Map<string, Promise<string | undefined>>>();

function mediaCacheGet(runtimeId: string, key: string): string | undefined {
  const cache = mediaCaches.get(runtimeId);
  const value = cache?.entries.get(key);
  if (!cache || value === undefined) return undefined;
  // LRU: mover para o fim.
  cache.entries.delete(key);
  cache.entries.set(key, value);
  return value;
}

function mediaCacheSet(runtimeId: string, key: string, value: string): void {
  let cache = mediaCaches.get(runtimeId);
  if (!cache) {
    cache = { entries: new Map(), chars: 0 };
    mediaCaches.set(runtimeId, cache);
  }
  const previous = cache.entries.get(key);
  if (previous !== undefined) {
    cache.chars -= previous.length;
    cache.entries.delete(key);
  }
  cache.entries.set(key, value);
  cache.chars += value.length;
  while (
    cache.entries.size > MEDIA_CACHE_MAX_ENTRIES ||
    (cache.chars > MEDIA_CACHE_MAX_CHARS && cache.entries.size > 1)
  ) {
    const oldest = cache.entries.keys().next().value;
    if (oldest === undefined) break;
    const oldValue = cache.entries.get(oldest);
    cache.entries.delete(oldest);
    if (oldValue !== undefined) cache.chars -= oldValue.length;
  }
}

/** Liberta a cache de media de uma conta (ou de todas, sem argumento). */
export function clearBridgeMediaCache(runtimeId?: string): void {
  clearResolvedMediaUrls(runtimeId);
  if (runtimeId === undefined) {
    mediaCaches.clear();
    mediaInFlight.clear();
  } else {
    mediaCaches.delete(runtimeId);
    mediaInFlight.delete(runtimeId);
  }
  void import("@tauri-apps/api/core")
    .then(({ invoke }) =>
      invoke("clear_bridge_media_cache", runtimeId === undefined ? {} : { accountId: runtimeId }),
    )
    .catch(() => {
      /* sem Tauri (browser/dev): nada a limpar no disco */
    });
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  if (!items.length) return [];
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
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

  /** Features do protocolo Bridge v1.7 anunciadas em runtime por /capabilities
   *  (ou RPC `capabilities`). Bridges antigas → conjunto vazio. */
  private featuresPromise: Promise<Set<string>> | null = null;

  private features(): Promise<Set<string>> {
    if (!this.featuresPromise) {
      this.featuresPromise = (async () => {
        try {
          const data = this.stdio
            ? await this.rpc<{ features?: unknown }>("capabilities", {})
            : await this.get<{ features?: unknown }>("/capabilities");
          return new Set(
            Array.isArray(data?.features)
              ? data.features.filter((f): f is string => typeof f === "string")
              : [],
          );
        } catch {
          return new Set<string>();
        }
      })();
    }
    return this.featuresPromise;
  }

  /** stdio com `media.file`: anexos ficam como URLs sintéticas resolvidas
   *  só quando visíveis; bridges antigas mantêm o caminho legado (base64). */
  private async usesLazyMedia(): Promise<boolean> {
    return this.stdio && (await this.features()).has("media.file");
  }

  private async mapRemoteMessages(
    messages: Message[],
    lazy: boolean,
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<Message[]> {
    if (!this.stdio) return messages.map((m) => withAbsoluteAttachmentUrls(this.baseUrl, m));
    if (lazy) return messages.map((m) => rewriteMessageMediaUrls(this.runtimeId, m));
    return this.resolveMediaUrls(messages, knownMedia);
  }

  /** Resolve as URLs dos anexos da página como no caminho de mensagens:
   *  agrupa as entradas contíguas de cada mensagem em mensagens sintéticas
   *  e passa-as por `mapRemoteMessages` (HTTP: absolutize; stdio lazy:
   *  rewrite `sbmedia:`; stdio legado: data URLs via RPC/cache). */
  private async mapRemoteAttachmentEntries(
    entries: AttachmentPageEntry[],
    lazy: boolean,
  ): Promise<AttachmentPageEntry[]> {
    if (!entries.length) return entries;
    const synthetic: Message[] = [];
    const runByEntry: number[] = [];
    const indexByEntry: number[] = [];
    for (const entry of entries) {
      const run = synthetic.length - 1;
      const last = synthetic[run];
      if (last && last.id === entry.messageId) {
        const index = last.attachments?.length ?? 0;
        last.attachments = [...(last.attachments ?? []), entry.attachment];
        runByEntry.push(run);
        indexByEntry.push(index);
      } else {
        synthetic.push({
          id: entry.messageId,
          conversationId: "",
          side: "in",
          authorName: "",
          text: "",
          atLabel: "",
          status: "received",
          ...(entry.ts != null ? { ts: entry.ts } : {}),
          attachments: [entry.attachment],
        });
        runByEntry.push(synthetic.length - 1);
        indexByEntry.push(0);
      }
    }
    const resolved = await this.mapRemoteMessages(synthetic, lazy);
    return entries.map((entry, i) => ({
      ...entry,
      attachment:
        resolved[runByEntry[i] ?? -1]?.attachments?.[indexByEntry[i] ?? -1] ?? entry.attachment,
    }));
  }

  private externalId(conversationId: string): string {
    return conversationId.split(":").slice(1).join(":");
  }

  private async fetchMediaDataUrl(key: string, mediaId: string): Promise<string | undefined> {
    try {
      const media = await this.rpc<{ contentType?: string; dataBase64?: string }>("getMedia", {
        id: mediaId,
      });
      if (!media.dataBase64) return undefined;
      const dataUrl = `data:${media.contentType ?? "application/octet-stream"};base64,${media.dataBase64}`;
      mediaCacheSet(this.runtimeId, key, dataUrl);
      return dataUrl;
    } catch {
      return undefined;
    }
  }

  /** stdio: um URL `/media/:id` vira data URL via RPC (undefined se falhar).
   *  Resultados são cacheados por conta; pedidos concorrentes para o mesmo
   *  media partilham a mesma promise (sem downloads/base64 duplicados). */
  private async resolveMediaUrl(
    url: string | undefined,
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<string | undefined> {
    const match = url?.match(/^\/media\/(.+)$/);
    if (!url || !match) return url;
    const cached = mediaCacheGet(this.runtimeId, url);
    if (cached !== undefined) return cached;
    // O sync já conhece a data URL desta mensagem (estava no estado): reusa-a
    // em vez de voltar a pedir os bytes à bridge, mesmo depois de a cache LRU
    // ter libertado a entrada.
    const known = knownMedia?.get(url);
    if (known) {
      mediaCacheSet(this.runtimeId, url, known);
      return known;
    }
    let inFlight = mediaInFlight.get(this.runtimeId);
    if (!inFlight) {
      inFlight = new Map();
      mediaInFlight.set(this.runtimeId, inFlight);
    }
    const existing = inFlight.get(url);
    if (existing) return existing;
    const task = this.fetchMediaDataUrl(url, decodeURIComponent(match[1]));
    inFlight.set(url, task);
    void task.then(() => {
      const current = mediaInFlight.get(this.runtimeId);
      if (current?.get(url) === task) current.delete(url);
    });
    return task;
  }

  /** stdio: anexos `/media/:id` são descarregados em data URLs via RPC.
   *  URLs iguais são resolvidas uma só vez; downloads limitados em paralelo
   *  para reduzir picos de memória. Mensagens sem media resolvível mantêm a
   *  mesma referência (sem clones desnecessários). */
  private async resolveMediaUrls(
    messages: Message[],
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<Message[]> {
    if (!this.stdio) return messages;
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const message of messages) {
      for (const attachment of message.attachments ?? []) {
        const url = attachment.url;
        if (url && url.startsWith("/media/") && !seen.has(url)) {
          seen.add(url);
          urls.push(url);
        }
      }
    }
    if (!urls.length) return messages;
    const resolved = new Map<string, string | undefined>();
    await mapWithConcurrency(urls, MEDIA_RESOLVE_CONCURRENCY, async (url) => {
      resolved.set(url, await this.resolveMediaUrl(url, knownMedia));
    });
    let anyChanged = false;
    const out = messages.map((message) => {
      if (!message.attachments?.length) return message;
      let changed = false;
      const attachments = message.attachments.map((attachment) => {
        if (!attachment.url || !resolved.has(attachment.url)) return attachment;
        const next = resolved.get(attachment.url);
        if (next === attachment.url) return attachment;
        changed = true;
        return { ...attachment, url: next };
      });
      if (!changed) return message;
      anyChanged = true;
      return { ...message, attachments };
    });
    return anyChanged ? out : messages;
  }

  private authHeaders(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  /**
   * Erro de resposta HTTP não-ok: propaga o `{ error }`/`{ message }` da
   * bridge com o status no fim, em vez de um genérico "Bridge 5xx". É a
   * única pista visível no tooltip "Failed" da mensagem — e no estado de
   * erro de sync por conta (`lib/syncError.ts`), onde o detalhe distingue
   * expiração de sessão (`SESSION_EXPIRED`) de uma falha genérica.
   */
  private async responseError(res: Response, path: string): Promise<Error> {
    let detail = "";
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      detail = data.error ?? data.message ?? "";
    } catch {
      detail = "";
    }
    return new Error(
      detail ? `${detail} (Bridge ${res.status} em ${path})` : `Bridge ${res.status} em ${path}`,
    );
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { Accept: "application/json", ...this.authHeaders() },
    });
    if (!res.ok) throw await this.responseError(res, path);
    return (await res.json()) as T;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await this.responseError(res, path);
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
    const lazy = await this.usesLazyMedia();
    const list = this.stdio
      ? await this.rpc<Conversation[]>("conversations", {})
      : await this.get<Conversation[]>("/conversations");
    const mapMedia = async (url: string | undefined): Promise<string | undefined> => {
      if (!url) return url;
      if (lazy) return mediaProxyUrl(this.runtimeId, url);
      return this.stdio ? this.resolveMediaUrl(url) : absolutizeUrl(this.baseUrl, url);
    };
    const mapConversation = async (c: Conversation): Promise<Conversation> => {
      // A bridge devolve ids prefixados com o id da extensão; na app a
      // conversa pertence à CONTA (runtimeId) mas mantém providerId da
      // extensão para capabilities/filtros/ícones.
      const raw = c.id ?? "";
      const colon = raw.indexOf(":");
      const external = colon >= 0 ? raw.slice(colon + 1) : raw;
      // stdio com media.file: avatar fica como URL sintética e só é
      // descarregado quando visível; bridges antigas mantêm data URL.
      const avatarUrl = await mapMedia(c.avatarUrl);
      // Bridges antigas ainda mandam `community`/`isCommunityAnnounce`; a
      // partir da v0.3.6 o contrato é `space`/`isSpaceAnnounce`.
      const base = { ...c } as Conversation & {
        community?: SpaceRef;
        isCommunityAnnounce?: boolean;
      };
      const rawSpace = c.space ?? base.community;
      const legacyAnnounce = base.isCommunityAnnounce === true;
      delete base.community;
      delete base.isCommunityAnnounce;
      // Campos v1.8 são normalizados abaixo; nunca deixar passar um valor cru
      // inválido vindo do wire.
      delete base.blocked;
      delete base.sendRestriction;
      delete base.lastOutboundTs;
      const spaceRaw = rawSpace?.id ?? "";
      const spaceColon = spaceRaw.indexOf(":");
      const spaceExternal =
        spaceColon >= 0 && !spaceRaw.slice(0, spaceColon).includes("@")
          ? spaceRaw.slice(spaceColon + 1)
          : spaceRaw;
      const space = rawSpace
        ? {
            ...rawSpace,
            id: `${this.runtimeId}:${spaceExternal}`,
            avatarUrl: await mapMedia(rawSpace.avatarUrl),
          }
        : undefined;
      const isSpaceAnnounce = c.isSpaceAnnounce === true || legacyAnnounce;
      // Bridge v1.8: a conversa pode restringir as capacidades do manifesto
      // (ex.: canal só de leitura). Sem declaração, herda o manifesto inteiro.
      const declaredCaps = Array.isArray(c.capabilities) ? c.capabilities : undefined;
      const capabilities = effectiveCapabilities(this.capabilities, declaredCaps);
      const blocked = c.blocked === true;
      const sendRestriction = normalizeSendRestriction(c.sendRestriction, blocked);
      const lastOutboundTs =
        typeof c.lastOutboundTs === "number" &&
        Number.isFinite(c.lastOutboundTs) &&
        c.lastOutboundTs > 0
          ? c.lastOutboundTs
          : undefined;
      const members = c.members
        ? await Promise.all(
            c.members.map(async (m) => {
              if (!m.avatarUrl) return m;
              return { ...m, avatarUrl: await mapMedia(m.avatarUrl) };
            }),
          )
        : undefined;
      return {
        ...base,
        id: `${this.runtimeId}:${external}`,
        externalId: c.externalId || external,
        accountId: this.runtimeId,
        providerId: this.providerId,
        capabilities,
        avatarUrl,
        ...(blocked ? { blocked: true } : {}),
        ...(sendRestriction ? { sendRestriction } : {}),
        ...(lastOutboundTs !== undefined ? { lastOutboundTs } : {}),
        ...(members ? { members } : {}),
        ...(space ? { space } : {}),
        ...(isSpaceAnnounce ? { isSpaceAnnounce: true } : {}),
      };
    };
    return this.stdio && !lazy
      ? mapWithConcurrency(list, MEDIA_RESOLVE_CONCURRENCY, mapConversation)
      : Promise.all(list.map(mapConversation));
  }

  async listMessages(
    conversationId: string,
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<Message[]> {
    const page = await this.listMessagesPage(conversationId, undefined, knownMedia);
    return page.messages;
  }

  /** Bridge v1.7: `messages` com limit/before devolve `{messages,hasMore,
   *  nextCursor?}`; bridge antiga ignora os params e devolve o array completo
   *  (tratado como histórico completo, hasMore=false). */
  async listMessagesPage(
    conversationId: string,
    options?: ListMessagesOptions,
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<MessagePage> {
    const externalId = this.externalId(conversationId);
    const lazy = await this.usesLazyMedia();
    if (this.stdio) {
      const raw = await this.rpc<unknown>("messages", {
        conversationId: externalId,
        ...(options?.limit != null ? { limit: options.limit } : {}),
        ...(options?.before ? { before: options.before } : {}),
      });
      const page = normalizeMessagePage(raw);
      noteMessagePagePagination(conversationId, raw);
      const messages = await this.mapRemoteMessages(page.messages, lazy, knownMedia);
      return { ...page, messages };
    }
    const qs = new URLSearchParams();
    if (options?.limit != null) qs.set("limit", String(options.limit));
    if (options?.before) qs.set("before", options.before);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const raw = await this.get<unknown>(
      `/conversations/${encodeURIComponent(externalId)}/messages${suffix}`,
    );
    const page = normalizeMessagePage(raw);
    noteMessagePagePagination(conversationId, raw);
    const messages = await this.mapRemoteMessages(page.messages, lazy, knownMedia);
    return { ...page, messages };
  }

  /** Extensão opcional sobre `bridge/1.7` (sem bump): página de anexos por
   *  stdio (`attachments`) ou HTTP (`GET .../attachments`). Campos opcionais
   *  omitidos quando ausentes. Bridge sem handler rejeita 501/404 (ou método
   *  desconhecido no stdio) — quem chama (store) decide o fallback Fase 1.
   *  As URLs já vêm resolvidas como no caminho de mensagens. */
  async listAttachmentsPage(
    conversationId: string,
    options?: ListAttachmentsOptions,
  ): Promise<AttachmentPage> {
    const externalId = this.externalId(conversationId);
    const lazy = await this.usesLazyMedia();
    if (this.stdio) {
      const raw = await this.rpc<unknown>("attachments", {
        conversationId: externalId,
        ...(options?.limit != null ? { limit: options.limit } : {}),
        ...(options?.before ? { before: options.before } : {}),
        ...(options?.kind ? { kind: options.kind } : {}),
      });
      const page = normalizeAttachmentPage(raw);
      return { ...page, entries: await this.mapRemoteAttachmentEntries(page.entries, lazy) };
    }
    const qs = new URLSearchParams();
    if (options?.limit != null) qs.set("limit", String(options.limit));
    if (options?.before) qs.set("before", options.before);
    if (options?.kind) qs.set("kind", options.kind);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const raw = await this.get<unknown>(
      `/conversations/${encodeURIComponent(externalId)}/attachments${suffix}`,
    );
    const page = normalizeAttachmentPage(raw);
    return { ...page, entries: await this.mapRemoteAttachmentEntries(page.entries, lazy) };
  }

  /** Bridge v1.3 (opcional): pesquisa no histórico do provider. Rejeita com
   *  erro HTTP 501/404 (ou `BridgeError` no stdio) quando sem handler — quem
   *  chama decide o fallback para pesquisa local. */
  async searchMessages(
    conversationId: string,
    query: string,
    limit?: number,
    knownMedia?: ReadonlyMap<string, string>,
  ): Promise<SearchResult> {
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
      const lazy = await this.usesLazyMedia();
      return {
        messages: await this.mapRemoteMessages(list ?? [], lazy, knownMedia),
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
      const lazy = await this.usesLazyMedia();
      if (lazy) return rewriteMessageMediaUrls(this.runtimeId, sent);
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

  /** Bridge v1.8: bloqueia/desbloqueia uma DM (capability `block`). O estado
   *  fresco (`blocked`, `sendRestriction`, capacidades) chega no sync seguinte
   *  ou por `conversation.updated`. */
  async setConversationBlocked(conversationId: string, blocked: boolean): Promise<void> {
    const externalId = this.externalId(conversationId);
    if (this.stdio) {
      await this.rpc("block", { conversationId: externalId, blocked });
      return;
    }
    await this.post(`/conversations/${encodeURIComponent(externalId)}/block`, { blocked });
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

  /**
   * Bridge v1.1: QR atual (data URL ou URI em texto); `null` se indisponível.
   * Aditivo: a bridge pode devolver `expiresAt` (epoch ms) para a UI mostrar
   * a contagem decrescente, e aceitar `force` (stdio) para gerar um código
   * novo em vez do cacheado quando o utilizador pede refresh.
   */
  async getAuthQr(
    force: boolean = false,
  ): Promise<{ qr: string; expiresAt?: number } | null> {
    try {
      const data = this.stdio
        ? await this.rpc<{ qr?: string; expiresAt?: number }>(
            "authQr",
            force ? { force: true } : {},
          )
        : await this.get<{ qr?: string; expiresAt?: number }>("/auth/qr");
      if (!data.qr) return null;
      return {
        qr: data.qr,
        expiresAt:
          typeof data.expiresAt === "number" && Number.isFinite(data.expiresAt)
            ? data.expiresAt
            : undefined,
      };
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

  /** Bridge v1.8: submete um passo de autenticação (ex.: password 2FA do
   *  password 2FA) descrito em `AuthStatus.challenge`. */
  async submitAuthStep(challengeId: string, values: Record<string, string>): Promise<AuthStatus> {
    return this.stdio
      ? this.rpc<AuthStatus>("authStep", { challengeId, values })
      : this.post<AuthStatus>("/auth/step", { challengeId, values });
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
              void this.usesLazyMedia().then(async (lazy) => {
                const message = lazy
                  ? rewriteMessageMediaUrls(this.runtimeId, event.message)
                  : (await this.resolveMediaUrls([event.message]))[0];
                handler({ ...event, message });
              });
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
