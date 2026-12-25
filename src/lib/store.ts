import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { BridgeAdapter, createBridgeAdapter } from "./extensions/bridge";
import { isLocalEndpoint } from "./extensions/pairing";
import type { InstalledExtension } from "./extensions/manifest";
import { defaultName, useProfileStore } from "./profile";
import { BUILTIN_MANIFESTS } from "./extensions/manifest";
import { SIMULATOR_PROVIDER_ID, simulatorAdapter } from "./providers/simulator";
import type {
  AttachmentRef,
  AuthStatus,
  Conversation,
  Message,
  SendInput,
} from "./providers/types";
import { notifyNewMessage } from "./notifications";
import {
  messageMotionKey,
  type LiveMotionKind,
  type MessageLiveEvent,
} from "./messageMotion";
import { isWithinScheduleGrace } from "./scheduleTime";
import {
  deleteScheduledAttachments,
  loadScheduledAttachments,
  saveScheduledAttachments,
} from "./scheduledAttachments";
import {
  isPendingDue,
  isPendingHeld,
  isPendingPaused,
  joinPendingText,
  pendingRemainingMs,
  type PendingSend,
  type QueuePendingSendInput,
} from "./pendingSend";

export type InboxView = "inbox" | "people" | "scheduled" | "archive";

/** Resultado de uma edição (a store deixa de engolir falhas). */
export interface EditMessageResult {
  ok: boolean;
  error?: string;
  conversationId?: string;
  messageId?: string;
  key?: string;
  attemptedText?: string;
}

export const INBOX_VIEWS: readonly InboxView[] = ["inbox", "people", "scheduled", "archive"];

/** Normaliza valores antigos/desconhecidos (ex.: "priority" de sessões anteriores) para "inbox". */
export function normalizeView(value: unknown): InboxView {
  return typeof value === "string" && (INBOX_VIEWS as readonly string[]).includes(value)
    ? (value as InboxView)
    : "inbox";
}

/** Mensagem agendada localmente (texto + citação + anexos, entregues pelo runner). */
export interface ScheduledMessage {
  id: string;
  conversationId: string;
  /** Epoch ms (UTC) do envio. A etiqueta visível é sempre calculada a partir daqui. */
  sendAt: number;
  text: string;
  createdAt: number;
  replyTo?: SendInput["replyTo"];
  attachments?: AttachmentRef[];
}

export interface ScheduleMessageInput {
  text: string;
  sendAt: number;
  replyTo?: SendInput["replyTo"];
  attachments?: AttachmentRef[];
}

/** Resultado de uma pesquisa na conversa: origem honesta dos resultados. */
export interface ConversationSearchOutcome {
  source: "extension" | "local";
  /** Total reportado pela bridge quando devolve só um subconjunto. */
  total?: number;
  /** `true` quando a extensão declara `search` mas falhou (501/offline). */
  fallback?: boolean;
}

interface AppState {
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  selectedId: string;
  platformFilter: string; // "all" | platformId
  view: InboxView;
  query: string;
  drafts: Record<string, string>;
  /** Hora escolhida no composer para o draft, por conversa; só é commitada pelo Send. */
  draftSendAt: Record<string, number>;
  typingByConversation: Record<string, boolean>;
  /** Agendados persistidos (vários por conversa, ordenados na UI por sendAt). */
  scheduledMessages: ScheduledMessage[];
  /** Agendados em entrega nesta sessão (efémero; nunca persiste). */
  scheduledInFlight: Record<string, true>;
  /** Envio pendente por conversa (anular envio / juntar envio). Efémero. */
  pendingSends: Record<string, PendingSend>;
  /** Envios pendentes em entrega nesta sessão (efémero; nunca persiste). */
  pendingSendInFlight: Record<string, true>;
  extensions: InstalledExtension[];
  extensionsOpen: boolean;
  /** Estado de login (Bridge v1.1) por id de extensão; efémero, não persiste. */
  authByExtension: Record<string, AuthStatus>;
  /** Arranque de bridge em curso por id de extensão; efémero, não persiste. */
  connectingByExtension: Record<string, boolean>;
  /** Mensagens removidas localmente pelo utilizador, por conversa. Persiste e
   * filtra todos os syncs: remover na app não apaga no provider, mas a
   * mensagem não volta a aparecer após reconnect. */
  hiddenMessageIds: Record<string, string[]>;
  /** Ids de mensagens recebidas que o utilizador já viu, por conversa.
   *  Persiste para que um resync da bridge (que mantém o seu próprio
   *  contador de não-lidas, nunca limpo pela app) não ressuscite o badge
   *  de uma conversa já aberta aqui. */
  readMessageIds: Record<string, string[]>;
  /** Ids de mensagens fixadas pelo utilizador, por conversa (ordem de fixação;
   *  a UI ordena pela ordem cronológica das mensagens). Persiste. */
  pinnedMessageIds: Record<string, string[]>;
  /** Conversas silenciadas pelo utilizador (sem toast nem som de mensagem nova). */
  mutedConversationIds: string[];
  /** Sequência e últimos eventos de motion live (efémeros; nunca persistem). */
  liveSeq: number;
  liveEvents: Record<string, MessageLiveEvent>;

  selectConversation: (id: string) => void;
  closeConversation: () => void;
  setPlatformFilter: (id: string) => void;
  setView: (view: InboxView) => void;
  setQuery: (q: string) => void;
  setDraft: (conversationId: string, text: string) => void;
  setDraftSendAt: (conversationId: string, sendAt: number | null) => void;
  stopLocalTyping: (conversationId: string) => void;
  setConversationMuted: (id: string, muted: boolean) => void;
  setExtensionsOpen: (open: boolean) => void;

  /** `true` quando a mensagem foi aceite pelo provider (sucesso); falhas ficam na bolha. */
  sendMessage: (
    conversationId: string,
    input: SendInput,
    options?: { preserveDraft?: boolean },
  ) => Promise<boolean>;
  editMessage: (conversationId: string, messageId: string, text: string) => Promise<EditMessageResult>;
  reactToMessage: (conversationId: string, messageId: string, reaction: string) => void;
  /** Fixa/desafixa uma mensagem da conversa (ignora mensagens inexistentes/apagadas). */
  togglePinMessage: (conversationId: string, messageId: string) => void;
  unpinMessage: (conversationId: string, messageId: string) => void;
  deleteMessage: (conversationId: string, messageId: string) => void;
  /** Delete remoto no provider (capability `delete`): sucesso → tombstone
   *  `deleted`; falha/501 → fallback honesto para remoção local (deleteMessage). */
  deleteMessageRemote: (conversationId: string, messageId: string) => Promise<void>;
  /** Pesquisa na conversa: usa a bridge quando declara `search`, com fallback
   *  honesto para pesquisa local sobre as mensagens carregadas. */
  searchConversation: (conversationId: string, query: string) => Promise<ConversationSearchOutcome>;
  scheduleMessage: (conversationId: string, input: ScheduleMessageInput) => ScheduledMessage | null;
  rescheduleMessage: (id: string, sendAt: number) => void;
  cancelScheduled: (id: string) => void;
  sendScheduledNow: (id: string) => Promise<boolean>;
  /** Envia os agendados dentro da janela de tolerância; devolve os entregues com sucesso. */
  dispatchDueScheduled: (now?: number) => Promise<ScheduledMessage[]>;
  /** Reassocia os bytes de anexos agendados guardados no IndexedDB após reabrir a app. */
  hydrateScheduledAttachments: () => Promise<void>;
  /** Enfileira um envio com contagem decrescente (não limpa o rascunho). */
  queuePendingSend: (conversationId: string, input: QueuePendingSendInput) => PendingSend | null;
  /** Anula o pendente e devolve-o (ou null se já está a sair). */
  cancelPendingSend: (conversationId: string) => PendingSend | null;
  /** Entrega já o pendente da conversa (mesmo pausado). */
  sendPendingNow: (conversationId: string) => Promise<boolean>;
  /** Entrega os pendentes cujo tempo acabou; devolve os enviados. */
  dispatchDuePendingSends: (now?: number) => Promise<PendingSend[]>;
  pausePendingSend: (conversationId: string, now?: number) => void;
  resumePendingSend: (conversationId: string, now?: number) => void;
  /** Junta mais uma linha (parágrafo) a um pendente "Juntar envio". */
  appendJoinPending: (conversationId: string, text: string, now?: number) => PendingSend | null;
  /** Congela/retoma o pendente "Juntar envio" conforme há texto por confirmar. */
  syncJoinPendingHold: (conversationId: string, hasDraft: boolean, now?: number) => void;
  /** Devolve os buffers "Juntar envio" ao rascunho (fecho/reload: não se perde texto). */
  flushJoinPendingsToDrafts: () => void;
  dismissCatchUp: (conversationId: string) => void;

  installExtension: (ext: InstalledExtension) => void;
  removeExtension: (id: string) => void;
  setExtensionEnabled: (id: string, enabled: boolean) => void;
  setExtensionEndpoint: (id: string, endpoint: string) => void;
  connectExtension: (
    id: string,
    opts?: { preserveEnabledOnFailure?: boolean },
  ) => Promise<void>;
  /** Arranque: religa (em paralelo) todas as extensões locais que ficaram
   *  ligadas na sessão anterior. Idempotente — chamadas repetidas (ex.:
   *  StrictMode) devolvem a mesma promise em curso. */
  connectEnabledExtensionsOnBoot: () => Promise<void>;
  disconnectExtension: (id: string) => void;
  /** Ressincroniza (debounced/coalescido) todas as bridges já ligadas e
   *  com sessão iniciada — chamado ao voltar o foco/visibilidade à app. */
  syncConnectedExtensions: () => void;
  refreshExtensionAuth: (id: string) => Promise<AuthStatus | null>;
  submitExtensionCookie: (id: string, value: string) => Promise<void>;
  logoutExtension: (id: string) => Promise<void>;
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item || typeof item.id !== "string" || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/**
 * Remove bytes de anexos antes de persistir/tratar mensagens vindas de fora:
 * `dataBase64` (envio, transitório) e URLs `blob:` (previews locais) nunca
 * entram no localStorage. As mensagens otimistas em memória mantêm os bytes
 * para o Retry durante a sessão.
 */
function stripAttachmentBytes(message: Message): Message {
  if (!message.attachments?.length) return message;
  return {
    ...message,
    attachments: message.attachments.map(({ dataBase64: _bytes, url, ...rest }) => ({
      ...rest,
      ...(url && !url.startsWith("blob:") ? { url } : {}),
    })),
  };
}

/** Cópia para o localStorage: sem bytes/blob/data URL nem a chave transitória de motion. */
function stripForPersistence(message: Message): Message {
  const clean = stripAttachmentBytes(message);
  const attachments = clean.attachments?.map((a) => {
    if (!a.url?.startsWith("data:")) return a;
    const { url: _url, ...rest } = a;
    return rest;
  });
  const withoutData: Message = attachments ? { ...clean, attachments } : clean;
  if (withoutData.clientId === undefined) return withoutData;
  const { clientId: _clientId, ...rest } = withoutData;
  return rest;
}

/** Anexos de agendados no localStorage: só metadados; os bytes vivem no IndexedDB. */
function stripScheduledForPersistence(entry: ScheduledMessage): ScheduledMessage {
  if (!entry.attachments?.length) return entry;
  return {
    ...entry,
    attachments: entry.attachments.map(({ dataBase64: _bytes, url, ...rest }) => ({
      ...rest,
      ...(url && !url.startsWith("blob:") && !url.startsWith("data:") ? { url } : {}),
    })),
  };
}

/** localStorage pode encher (mensagens grandes): persistir é best-effort e
 *  nunca deve lançar dentro de um `set` da store e abortar envios/syncs. */
const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      localStorage.setItem(name, value);
    } catch (err) {
      console.warn("[store] falha a persistir estado local", err);
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name);
    } catch {
      /* ignore */
    }
  },
};

/**
 * Regista um evento de motion live e avança o seq. Guarda só o último evento
 * por chave (bursts substituem-se) e poda eventos antigos para a memória não
 * crescer. Nunca é incluído no partialize.
 */
function markLive(
  s: Pick<AppState, "liveEvents" | "liveSeq">,
  conversationId: string,
  key: string,
  kind: LiveMotionKind,
  extra?: Partial<
    Pick<MessageLiveEvent, "burst" | "status" | "error" | "previousText" | "attemptedText">
  >,
): Pick<AppState, "liveEvents" | "liveSeq"> {
  const now = Date.now();
  const seq = (s.liveSeq ?? 0) + 1;
  const liveEvents: Record<string, MessageLiveEvent> = { ...(s.liveEvents ?? {}) };
  for (const [eventKey, event] of Object.entries(liveEvents)) {
    if (now - event.at > 15_000) delete liveEvents[eventKey];
  }
  liveEvents[key] = { seq, kind, key, conversationId, at: now, ...extra };
  return { liveEvents, liveSeq: seq };
}

/** Burst de chegadas (ms): a primeira recebe o gesto completo; as seguintes
 *  entram com slide+fade curto. */
const RECEIVE_BURST_WINDOW_MS = 650;
const receiveBurstState = new Map<string, { at: number; count: number }>();
function nextReceiveBurst(conversationId: string): number {
  const now = Date.now();
  const previous = receiveBurstState.get(conversationId);
  const burst = previous && now - previous.at < RECEIVE_BURST_WINDOW_MS ? previous.count + 1 : 0;
  receiveBurstState.set(conversationId, { at: now, count: burst });
  return burst;
}

/** Funda mensagens devolvidas pela pesquisa remota na lista carregada,
 *  mantendo a ordem cronológica da bridge em vez de as append no fim. */
function mergeMessagesInOrder(existing: Message[], remote: Message[]): Message[] {
  const present = new Set(existing.map((m) => m.id));
  const indexById = new Map(existing.map((m, i) => [m.id, i]));
  const result = [...existing];
  let insertAt = 0;
  for (const message of remote) {
    const anchor = indexById.get(message.id);
    if (anchor !== undefined) {
      insertAt = Math.max(insertAt, anchor + 1);
      continue;
    }
    if (present.has(message.id)) continue;
    result.splice(insertAt, 0, message);
    insertAt++;
  }
  return result;
}

function isHiddenMessage(
  hidden: Record<string, string[]> | undefined,
  conversationId: string,
  messageId: string,
): boolean {
  return hidden?.[conversationId]?.includes(messageId) ?? false;
}

function isIncomingVisible(message: Message): boolean {
  return message.side === "in" && !message.deleted && message.text !== "[mensagem apagada]";
}

/** Ids das mensagens recebidas visíveis de uma lista (as únicas que contam
 *  para não-lidas / registo de leitura). */
function incomingVisibleIds(list: Message[] | undefined, hiddenIds?: string[]): string[] {
  const hidden = new Set(hiddenIds ?? []);
  return (list ?? []).filter((m) => isIncomingVisible(m) && !hidden.has(m.id)).map((m) => m.id);
}

function unionIds(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing);
  return [...existing, ...incoming.filter((id) => !seen.has(id))];
}

/** Mensagens apagadas nunca contam como fixadas (nem sobrevivem a um sync). */
function isPinnedMessageDeleted(message: Pick<Message, "deleted" | "text">): boolean {
  return Boolean(message.deleted || message.text === "[mensagem apagada]");
}

/** Substitui a lista de pins de uma conversa, apagando a chave quando fica vazia. */
function setConversationPins(
  rec: Record<string, string[]> | undefined,
  conversationId: string,
  ids: string[],
): Record<string, string[]> {
  const next = { ...(rec ?? {}) };
  if (ids.length === 0) delete next[conversationId];
  else next[conversationId] = ids;
  return next;
}

/** Remove um pin; devolve a referência original quando nada muda. */
function withoutPinnedMessageId(
  rec: Record<string, string[]> | undefined,
  conversationId: string,
  messageId: string,
): Record<string, string[]> | undefined {
  const ids = rec?.[conversationId];
  if (!rec || !ids?.includes(messageId)) return rec;
  return setConversationPins(rec, conversationId, ids.filter((id) => id !== messageId));
}

/** Migra o pin quando uma mensagem otimista adota o id definitivo do provider. */
function renamePinnedMessageId(
  rec: Record<string, string[]> | undefined,
  conversationId: string,
  fromId: string,
  toId: string,
): Record<string, string[]> | undefined {
  const ids = rec?.[conversationId];
  if (!rec || !ids?.includes(fromId) || fromId === toId) return rec;
  const renamed = Array.from(new Set(ids.map((id) => (id === fromId ? toId : id))));
  return setConversationPins(rec, conversationId, renamed);
}

function dedupeMessages(map: Record<string, Message[]>): Record<string, Message[]> {
  const out: Record<string, Message[]> = {};
  for (const [conversationId, list] of Object.entries(map ?? {})) {
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    out[conversationId] = list.filter((message) => {
      if (!message || typeof message.id !== "string" || seen.has(message.id)) return false;
      seen.add(message.id);
      return true;
    }).map(stripAttachmentBytes);
  }
  return out;
}

/** Última mensagem visível (ignora apagadas/escondidas) para o preview da
 *  conversa na sidebar. undefined = nada visível (manter o preview atual). */
/**
 * Mantém mensagens locais em voo/falhadas ao substituir a lista pelo sync.
 * A bridge só conhece mensagens já confirmadas; sem isto, a bolha otimista
 * ("sending…") desaparecia no sync e uma falha posterior não tinha onde
 * ser marcada — e o envio bem-sucedido também não era reinserido.
 */
function mergeLocalOptimisticMessages(
  synced: Message[],
  local: Message[],
  hiddenIds?: string[],
): Message[] {
  const present = new Set(synced.map((m) => m.id));
  const localOnly = local.filter(
    (m) =>
      (m.status === "sending" || m.status === "failed" || m.id.startsWith("out-")) &&
      !present.has(m.id) &&
      !(hiddenIds ?? []).includes(m.id),
  );
  return localOnly.length ? [...synced, ...localOnly] : synced;
}

function previewFromMessages(list: Message[], hiddenIds?: string[]): string | undefined {
  const hidden = new Set(hiddenIds ?? []);
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (!m || m.deleted || hidden.has(m.id)) continue;
    const text = m.text?.trim();
    if (text) {
      if (text === "[mensagem apagada]") continue;
      return text;
    }
    if (m.attachments?.length) return `📎 ${m.attachments[0].name}`;
  }
  return undefined;
}

const bridgeAdapters = new Map<string, BridgeAdapter>();
const bridgeUnsubs = new Map<string, () => void>();
/**
 * Resync automático (equivalente ao refresh contínuo de apps como o Beeper):
 * o push de eventos pode perder mensagens (bridge que esteve morta um
 * bocado, SSE em reconexão, conversa nova sem evento), por isso cada bridge
 * ligada ressincroniza periodicamente, ao recuperar a ligação de eventos e
 * ao voltar o foco à janela. O sync é coalescido (in-flight + fila) e os
 * pedidos por evento são debounced, para não martelar a bridge.
 */
export const BRIDGE_SYNC_INTERVAL_MS = 60_000;
const BRIDGE_SYNC_DEBOUNCE_MS = 750;
const bridgeSyncTimers = new Map<string, ReturnType<typeof setInterval>>();
const bridgeSyncDebounce = new Map<string, ReturnType<typeof setTimeout>>();
const bridgeSyncInFlight = new Map<string, Promise<void>>();
const bridgeSyncQueued = new Set<string>();

/**
 * Typing nos dois sentidos. ENTRADA: quem escreve no provider avisa
 * (START_TYPING) e o indicador dele expira ao fim de ~15s, por isso cada
 * START arma uma expiração — um STOP perdido não deixa a UI presa em
 * "a escrever…" para sempre. SAÍDA: ao escrever aqui, avisamos o provider
 * (capability `typing` + `setTyping` do adapter), com refresh antes dos 15s
 * e STOP ao apagar/enviar/parar de escrever — sempre fire-and-forget.
 */
export const TYPING_INDICATOR_EXPIRY_MS = 15_000;
const OUTBOUND_TYPING_REFRESH_MS = 8_000;
const OUTBOUND_TYPING_IDLE_STOP_MS = 12_000;
const inboundTypingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const outboundTypingState = new Map<
  string,
  { lastSentAt: number; idleTimer: ReturnType<typeof setTimeout> | null }
>();

function applyInboundTyping(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  typing: boolean,
) {
  const existing = inboundTypingTimers.get(conversationId);
  if (existing) clearTimeout(existing);
  inboundTypingTimers.delete(conversationId);
  set({ typingByConversation: { ...state.typingByConversation, [conversationId]: typing } });
  if (typing) {
    const timer = setTimeout(() => {
      inboundTypingTimers.delete(conversationId);
      set((s) =>
        s.typingByConversation[conversationId]
          ? { typingByConversation: { ...s.typingByConversation, [conversationId]: false } }
          : {},
      );
    }, TYPING_INDICATOR_EXPIRY_MS);
    inboundTypingTimers.set(conversationId, timer);
  }
}

function sendOutboundTyping(get: () => AppState, conversationId: string, typing: boolean) {
  const conversation = get().conversations.find((c) => c.id === conversationId);
  if (!conversation?.capabilities.includes("typing")) return;
  if (conversation.providerId === SIMULATOR_PROVIDER_ID) return;
  const adapter = bridgeAdapters.get(conversation.providerId);
  if (!adapter?.setTyping) return;
  void adapter.setTyping(conversationId, typing).catch(() => {});
}

function stopOutboundTyping(get: () => AppState, conversationId: string) {
  const entry = outboundTypingState.get(conversationId);
  if (!entry) return;
  outboundTypingState.delete(conversationId);
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  sendOutboundTyping(get, conversationId, false);
}

function noteOutboundTyping(get: () => AppState, conversationId: string, hasText: boolean) {
  if (!hasText) {
    stopOutboundTyping(get, conversationId);
    return;
  }
  const now = Date.now();
  let entry = outboundTypingState.get(conversationId);
  if (!entry) {
    entry = { lastSentAt: now, idleTimer: null };
    outboundTypingState.set(conversationId, entry);
    sendOutboundTyping(get, conversationId, true);
  } else if (now - entry.lastSentAt >= OUTBOUND_TYPING_REFRESH_MS) {
    entry.lastSentAt = now;
    sendOutboundTyping(get, conversationId, true);
  }
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => stopOutboundTyping(get, conversationId), OUTBOUND_TYPING_IDLE_STOP_MS);
}
/** Ligações em curso: um segundo pedido para a mesma extensão (ex.: boot +
 *  envio de mensagem, ou duplo efeito do StrictMode) aguarda a primeira
 *  promessa em vez de voltar antes de o adapter estar registado. */
const extensionConnectInFlight = new Map<string, Promise<void>>();
let bootConnectPromise: Promise<void> | null = null;

/** A bridge pode ressincronizar sozinha? Ligada e (sem auth conhecida ou
 *  com sessão iniciada) — nunca durante a espera de QR/login. */
function canAutoSync(state: AppState, id: string): boolean {
  const ext = state.extensions.find((e) => e.manifest.id === id);
  if (!ext?.connected) return false;
  const auth = state.authByExtension[id];
  return !auth || auth.state === "logged_in";
}
/**
 * Tokens de bridges REMOTAS (M3a) por id de extensão — só em memória de
 * runtime, nunca no estado persistido: os segredos vivem apenas no
 * ambiente do processo da bridge (política em extensions/manifest.ts),
 * por isso o token não entra no manifesto nem no localStorage. Quem faz
 * pairing (M3b) chama setBridgeToken() durante a sessão; ao reabrir a
 * app, a bridge remota volta a pedir o token.
 */
const bridgeTokens = new Map<string, string>();

export function setBridgeToken(id: string, token: string | null | undefined): void {
  const clean = token?.trim();
  if (clean) bridgeTokens.set(id, clean);
  else bridgeTokens.delete(id);
}

/** Há token de bridge remota ativo nesta sessão para a extensão? (UI M3b) */
export function hasBridgeToken(id: string): boolean {
  return bridgeTokens.has(id);
}
let simulatorWired = false;

function unwireBridge(id: string) {
  bridgeUnsubs.get(id)?.();
  bridgeUnsubs.delete(id);
  bridgeAdapters.delete(id);
  for (const [cid, entry] of outboundTypingState) {
    if (cid.startsWith(`${id}:`)) {
      outboundTypingState.delete(cid);
      if (entry.idleTimer) clearTimeout(entry.idleTimer);
    }
  }
  for (const [cid, timer] of inboundTypingTimers) {
    if (cid.startsWith(`${id}:`)) {
      inboundTypingTimers.delete(cid);
      clearTimeout(timer);
    }
  }
  const timer = bridgeSyncTimers.get(id);
  if (timer !== undefined) clearInterval(timer);
  bridgeSyncTimers.delete(id);
  const debounce = bridgeSyncDebounce.get(id);
  if (debounce !== undefined) clearTimeout(debounce);
  bridgeSyncDebounce.delete(id);
  bridgeSyncQueued.delete(id);
  bridgeSyncInFlight.delete(id);
}

/**
 * Bridges geridas pelo núcleo: o processo vive enquanto a extensão está
 * ligada (incl. a fase de login por QR) e pára ao desligar/remover/sair.
 * Desktop (Tauri): o Rust arranca/pára os processos — o utilizador nunca
 * gere terminais nem portas. Browser (dev web): pede ao hub de bridges em
 * modo `--control-only` (scripts/bridge-hub.mjs) para arrancar/parar; se o
 * hub não estiver a correr, a app apenas tenta ligar ao endpoint (útil com
 * `pnpm bridges` manual).
 */
const BRIDGE_HUB_CONTROL = "http://127.0.0.1:8795";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Bridges built-in do harness comum: no desktop correm em modo stdio (M2,
 * zero portas, via `bridge_rpc`); no browser/dev continuam HTTP pelo hub.
 * A bridge de exemplo (echo) e extensões externas ficam sempre em HTTP.
 * Manifestos persistidos antigos (transport "bridge") também contam.
 */
const STDIO_BRIDGE_IDS = new Set([
  "com.strawberry.telegram",
  "com.strawberry.matrix",
  "com.strawberry.email",
  "com.strawberry.whatsapp",
  "com.strawberry.signal",
  "com.strawberry.instagram",
  "com.strawberry.messenger",
]);

/**
 * M3b: extensão em modo remoto? Flag persistida ou, para registos antigos,
 * derivada do endpoint: host fora de localhost = bridge HTTP remota.
 */
export function effectiveRemote(ext: InstalledExtension): boolean {
  return ext.remote ?? !isLocalEndpoint(ext.endpoint);
}

function useStdioTransport(ext: InstalledExtension): boolean {
  return (
    // M3b: endpoint remoto (host fora de localhost) nunca é processo local.
    !effectiveRemote(ext) &&
    isTauriRuntime() &&
    !!ext.manifest.localBridgeDir &&
    (ext.manifest.transport === "sidecar" || STDIO_BRIDGE_IDS.has(ext.manifest.id))
  );
}

export function adapterFor(ext: InstalledExtension): BridgeAdapter {
  const stdio = useStdioTransport(ext);
  return createBridgeAdapter(
    ext.manifest.id,
    ext.endpoint,
    ext.manifest.capabilities,
    stdio,
    // M3a: token só faz sentido no HTTP de bridges remotas (stdio ignora).
    stdio ? undefined : bridgeTokens.get(ext.manifest.id),
  );
}

async function tauriInvoke(
  cmd: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  if (!isTauriRuntime()) return { ok: false, error: "Tauri indisponível (browser)" };
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke(cmd, args);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function hubControl(action: "start" | "stop", id: string, dir?: string): Promise<boolean> {
  try {
    const url = new URL(`${BRIDGE_HUB_CONTROL}/${action}`);
    url.searchParams.set("id", id);
    if (dir) url.searchParams.set("dir", dir);
    const res = await fetch(url, { method: "POST" });
    return res.ok;
  } catch {
    return false; // hub desligado: quem decide é o /health a seguir
  }
}

async function ensureBridgeRunning(ext: InstalledExtension): Promise<{ ok: boolean; error?: string }> {
  const { id } = ext.manifest;
  // M3b: bridge remota corre no endpoint do utilizador (PC/VPS/LAN) — nunca
  // arrancar processo local nem pedir ao hub para arrancar a nossa cópia.
  if (effectiveRemote(ext)) return { ok: true };
  const dir = ext.manifest.localBridgeDir;
  if (isTauriRuntime()) {
    const started = await tauriInvoke("start_bridge", { id, dir: dir ?? null, stdio: useStdioTransport(ext) });
    if (started.ok) return { ok: true };
    // Sem bridge local declarada, arrancar falha — mas pode haver uma bridge
    // externa a responder no endpoint; quem decide é o /health.
    return dir ? { ok: false, error: started.error } : { ok: true };
  }
  if (dir) await hubControl("start", id, dir);
  return { ok: true };
}

async function bridgeLogTail(id: string): Promise<string> {
  if (!isTauriRuntime()) return "";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const tail = await invoke<string>("bridge_logs", { id });
    return tail.trim();
  } catch {
    return "";
  }
}

function stopBridgeProcess(id: string) {
  void (async () => {
    if (isTauriRuntime()) await tauriInvoke("stop_bridge", { id });
    else await hubControl("stop", id);
  })();
}

function wireSimulator(
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  if (simulatorWired) return;
  simulatorWired = true;
  simulatorAdapter.subscribe((event) => {
    const state = get();
    if (event.type === "message.updated") {
      applyUpdatedMessage(state, set, event.conversationId, event.message);
    } else if (event.type === "message.created") {
      receiveMessage(state, set, event.conversationId, event.message);
    } else if (event.type === "typing") {
      applyInboundTyping(state, set, event.conversationId, event.typing);
    }
  });
}

function applyUpdatedMessage(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  message: Message,
) {
  if (isHiddenMessage(state.hiddenMessageIds, conversationId, message.id)) return;
  const clean = stripAttachmentBytes(message);
  const list = state.messages[conversationId] ?? [];
  const previous =
    list.find((m) => m.id === message.id) ??
    (message.clientId ? list.find((m) => m.clientId === message.clientId) : undefined);
  if (!previous) return;
  // Preserva a identidade estável de motion/clientId durante atualizações e
  // o preview local (blob:) de anexos quando o provider não devolve URL.
  const attachments = clean.attachments?.length
    ? clean.attachments.map((a, i) =>
        a.url ? a : { ...a, url: previous.attachments?.[i]?.url },
      )
    : previous.attachments;
  const merged: Message = {
    ...clean,
    id: clean.id || previous.id,
    clientId: previous.clientId ?? clean.clientId,
    attachments,
  };
  const key = messageMotionKey(previous);
  const next = list.map((m) => (m === previous ? merged : m));
  const wasDeleted = Boolean(previous.deleted || previous.text === "[mensagem apagada]");
  const isDeleted = Boolean(merged.deleted || merged.text === "[mensagem apagada]");
  const becameDeleted = isDeleted && !wasDeleted;
  const restored = wasDeleted && !isDeleted;
  const statusChanged = previous.status !== merged.status;
  let live: Partial<Pick<AppState, "liveEvents" | "liveSeq">> = {};
  if (restored) {
    live = markLive(state, conversationId, key, "restore");
  } else if (becameDeleted) {
    live = markLive(state, conversationId, key, "remote-delete");
  } else if (statusChanged) {
    live = markLive(
      state,
      conversationId,
      key,
      merged.status === "failed" ? "send-failed" : "receipt",
      { status: merged.status },
    );
  }
  const preview = isDeleted
    ? previewFromMessages(next, state.hiddenMessageIds?.[conversationId])
    : undefined;
  let pinnedMessageIds: Record<string, string[]> | undefined = state.pinnedMessageIds;
  if (previous.id !== merged.id) {
    pinnedMessageIds = renamePinnedMessageId(
      pinnedMessageIds,
      conversationId,
      previous.id,
      merged.id,
    );
  }
  if (isDeleted) {
    pinnedMessageIds = withoutPinnedMessageId(pinnedMessageIds, conversationId, merged.id);
  }
  set({
    ...live,
    messages: {
      ...state.messages,
      [conversationId]: next,
    },
    ...(pinnedMessageIds !== state.pinnedMessageIds
      ? { pinnedMessageIds: pinnedMessageIds ?? {} }
      : {}),
    ...(preview !== undefined
      ? {
          conversations: state.conversations.map((c) =>
            c.id === conversationId ? { ...c, lastPreview: preview } : c,
          ),
        }
      : {}),
  });
}

/** Evento `message.deleted` (Bridge v1.2): a mensagem fica como tombstone
 *  local (`deleted`) em vez de desaparecer — mesma semântica de um delete
 *  feito noutro cliente. O X na pill chama deleteMessage (remoção local). */
function applyDeletedMessage(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  messageId: string,
) {
  if (isHiddenMessage(state.hiddenMessageIds, conversationId, messageId)) return;
  const list = state.messages[conversationId] ?? [];
  const previous = list.find((m) => m.id === messageId);
  if (!previous) return;
  if (previous.deleted || previous.text === "[mensagem apagada]") return;
  const next = list.map((m) => (m.id === messageId ? { ...m, deleted: true } : m));
  set({
    ...markLive(state, conversationId, messageMotionKey(previous), "remote-delete"),
    messages: { ...state.messages, [conversationId]: next },
    pinnedMessageIds: withoutPinnedMessageId(state.pinnedMessageIds, conversationId, messageId) ?? {},
    conversations: state.conversations.map((c) =>
      c.id === conversationId
        ? { ...c, lastPreview: previewFromMessages(next, state.hiddenMessageIds?.[conversationId]) ?? "" }
        : c,
    ),
  });
}

function receiveMessage(
  state: AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
  conversationId: string,
  message: Message,
) {
  if (isHiddenMessage(state.hiddenMessageIds, conversationId, message.id)) return;
  message = stripAttachmentBytes(message);
  const list = state.messages[conversationId] ?? [];
  if (list.some((m) => m.id === message.id)) return;
  const isActive = state.selectedId === conversationId;
  const alreadyRead =
    isIncomingVisible(message) &&
    (state.readMessageIds?.[conversationId]?.includes(message.id) ?? false);
  // Conversa aberta ao chegar: fica lida já (regista o id para o próximo
  // sync não a ressuscitar como não-lida).
  const markRead = isIncomingVisible(message) && isActive && !alreadyRead;
  const conv = state.conversations.find((c) => c.id === conversationId);
  const burst = nextReceiveBurst(conversationId);
  set({
    ...markLive(state, conversationId, messageMotionKey(message), "receive", { burst }),
    messages: { ...state.messages, [conversationId]: [...list, message] },
    ...(markRead
      ? {
          readMessageIds: {
            ...state.readMessageIds,
            [conversationId]: [...(state.readMessageIds?.[conversationId] ?? []), message.id],
          },
        }
      : {}),
    conversations: state.conversations.map((c) =>
      c.id === conversationId
        ? {
            ...c,
            lastPreview:
              message.deleted || message.text === "[mensagem apagada]"
                ? c.lastPreview
                : message.text || (message.attachments?.length ? `📎 ${message.attachments[0].name}` : ""),
            lastAtLabel: message.atLabel.split("·").pop()?.trim() ?? "now",
            sortKey: Date.now(),
            unread: message.deleted ? c.unread : isActive ? 0 : alreadyRead ? c.unread : c.unread + 1,
          }
        : c,
    ),
  });
  // Notificação de mensagem nova (toast/sonner + som ou aviso do SO); as
  // regras de foco/conversa ativa/silêncio vivem em notifications.ts.
  if (isIncomingVisible(message) && !alreadyRead) {
    notifyNewMessage({
      conversationId,
      title: conv?.title ?? conversationId,
      preview: message.text?.trim()
        ? message.text.trim()
        : message.attachments?.length
          ? `📎 ${message.attachments[0].name}`
          : "",
      muted: state.mutedConversationIds?.includes(conversationId) ?? false,
      isActive,
      onOpen: () => useAppStore.getState().selectConversation(conversationId),
    });
  }
}

function wireBridge(
  ext: InstalledExtension,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  unwireBridge(ext.manifest.id); // reconexão não duplica subscrições SSE
  const adapter = adapterFor(ext);
  bridgeAdapters.set(ext.manifest.id, adapter);
  const unsub = adapter.subscribe((event) => {
    const state = get();
    // Ids externos podem conter ':' (ex.: salas Matrix "!x:matrix.org"),
    // por isso só tratamos como completo se já tiver o prefixo do provider.
    const prefix = `${ext.manifest.id}:`;
    const cid =
      event.type !== "login.updated" && !event.conversationId.startsWith(prefix)
        ? `${prefix}${event.conversationId}`
        : event.type !== "login.updated"
          ? event.conversationId
          : "";
    if (event.type === "message.created") {
      receiveMessage(state, set, cid, { ...event.message, conversationId: cid });
      // Conversa desconhecida (primeira mensagem de um DM/grupo novo, ou
      // evento chegado antes do sync inicial): sem sync, a mensagem ficava
      // órfã — guardada mas invisível na sidebar até desligar/ligar.
      if (!state.conversations.some((c) => c.id === cid)) {
        scheduleExtensionSync(ext.manifest.id, get, set);
      }
    }
    if (event.type === "conversation.updated") scheduleExtensionSync(ext.manifest.id, get, set);
    if (event.type === "message.updated") applyUpdatedMessage(state, set, cid, { ...event.message, conversationId: cid });
    if (event.type === "message.deleted") applyDeletedMessage(state, set, cid, event.messageId);
    if (event.type === "typing") applyInboundTyping(state, set, cid, event.typing);
    if (event.type === "login.updated") {
      set({
        authByExtension: {
          ...state.authByExtension,
          [ext.manifest.id]: { state: event.state, detail: event.detail },
        },
      });
      if (event.state === "logged_in") void syncExtensionConversations(ext.manifest.id, get, set);
    }
  }, {
    // Ligação de eventos recuperada (SSE) ou estabelecida (stdio): os
    // eventos do intervalo perderam-se — ressincronizar se já estava ligada.
    onReconnect: () => {
      if (canAutoSync(get(), ext.manifest.id)) scheduleExtensionSync(ext.manifest.id, get, set);
    },
  });
  bridgeUnsubs.set(ext.manifest.id, unsub);
  // Rede de segurança periódica: mesmo que um evento se perca ou a bridge
  // tenha estado morta, o estado converge sozinho no próximo intervalo.
  const syncTimer = setInterval(() => {
    if (canAutoSync(get(), ext.manifest.id)) void syncExtensionConversations(ext.manifest.id, get, set);
  }, BRIDGE_SYNC_INTERVAL_MS);
  bridgeSyncTimers.set(ext.manifest.id, syncTimer);
  return adapter;
}

async function runSyncExtensionConversations(
  id: string,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  const adapter = bridgeAdapters.get(id);
  if (!adapter) return;
  try {
    const conversations = await adapter.listConversations();
    const messages: Record<string, Message[]> = { ...get().messages };
    const hidden = get().hiddenMessageIds ?? {};
    for (const c of conversations) {
      try {
        // Removidas localmente pelo utilizador ficam escondidas para sempre:
        // o sync não pode ressuscitar mensagens já dispensadas. Mantém também
        // o clientId de motion das mensagens já conhecidas (identidade estável
        // entre syncs, sem remount/entrance) e preserva bolhas locais ainda
        // em envio/falhadas, que a bridge ainda não conhece.
        const remote = await adapter.listMessages(c.id);
        const current = get().messages[c.id] ?? [];
        const previousById = new Map(current.map((m) => [m.id, m] as const));
        const synced = remote
          .map(stripAttachmentBytes)
          .filter((m) => !isHiddenMessage(hidden, c.id, m.id))
          .map((m) => {
            const clientId = m.clientId ?? previousById.get(m.id)?.clientId;
            return clientId ? { ...m, clientId } : m;
          });
        messages[c.id] = mergeLocalOptimisticMessages(synced, current, hidden[c.id]);
      } catch {
        messages[c.id] = get().messages[c.id] ?? [];
      }
    }
    // Leituras: a app é a autoridade. A bridge nunca é avisada de que uma
    // conversa foi lida aqui, por isso o `unread` que ela devolve pode
    // ressuscitar badges já limpos a cada reconnect/login.updated. Em vez
    // disso, reconstrói-se o contador a partir dos ids já lidos.
    const before = get();
    const syncedIds = new Set(conversations.map((c) => c.id));
    const nextReadMessageIds: Record<string, string[]> = { ...(before.readMessageIds ?? {}) };
    const nextPinnedMessageIds: Record<string, string[]> = { ...(before.pinnedMessageIds ?? {}) };
    // Conversas deste provider que já não vêm no sync: descarta o registo.
    for (const old of before.conversations) {
      if (old.providerId === id && !syncedIds.has(old.id)) {
        delete nextReadMessageIds[old.id];
        delete nextPinnedMessageIds[old.id];
      }
    }
    // Pins só sobrevivem a mensagens ainda presentes e visíveis na conversa.
    for (const c of conversations) {
      const ids = nextPinnedMessageIds[c.id];
      if (!ids) continue;
      const byId = new Map((messages[c.id] ?? []).map((m) => [m.id, m] as const));
      const kept = Array.from(new Set(ids)).filter((mid) => {
        const message = byId.get(mid);
        return Boolean(message && !isPinnedMessageDeleted(message));
      });
      if (kept.length === 0) delete nextPinnedMessageIds[c.id];
      else nextPinnedMessageIds[c.id] = kept;
    }
    // O preview vem da última mensagem VÍVEL da bridge — o preview que a
    // bridge declara pode referir uma mensagem apagada/escondida depois.
    const syncedConversations = conversations.map((c) => {
      const derived = previewFromMessages(messages[c.id] ?? [], hidden[c.id]);
      const incoming = incomingVisibleIds(messages[c.id] ?? [], hidden[c.id]);
      const present = new Set((messages[c.id] ?? []).map((m) => m.id));
      let readIds = nextReadMessageIds[c.id];
      if (readIds === undefined) {
        // Primeira vez que vemos esta conversa (ou estado anterior a esta
        // correção): sementeiam-se como lidas todas exceto as últimas N,
        // com N = não-lidas atuais (locais, ou as da bridge se for nova).
        const prevUnread = before.conversations.find((p) => p.id === c.id)?.unread ?? c.unread ?? 0;
        const tail = Math.min(Math.max(prevUnread, 0), incoming.length);
        readIds = incoming.slice(0, incoming.length - tail);
      }
      if (c.id === before.selectedId) readIds = unionIds(readIds, incoming);
      readIds = readIds.filter((rid) => present.has(rid));
      nextReadMessageIds[c.id] = readIds;
      const readSet = new Set(readIds);
      const unread =
        c.id === before.selectedId ? 0 : incoming.filter((mid) => !readSet.has(mid)).length;
      const withPreview = derived !== undefined ? { ...c, lastPreview: derived } : c;
      return { ...withPreview, unread };
    });
    set((s) => ({
      conversations: [...s.conversations.filter((c) => c.providerId !== id), ...syncedConversations].sort(
        (a, b) => b.sortKey - a.sortKey,
      ),
      messages,
      readMessageIds: nextReadMessageIds,
      pinnedMessageIds: nextPinnedMessageIds,
      extensions: s.extensions.map((e) => (e.manifest.id === id ? { ...e, enabled: true, connected: true } : e)),
    }));
  } catch {
    /* sincronização falhou: mantém estado anterior (SSE continua a tentar) */
  }
}

/**
 * Sync coalescido: nunca dois syncs em paralelo para a mesma bridge.
 * Um pedido durante um sync em curso fica em fila e corre logo a seguir —
 * é o que torna seguros os disparos automáticos (intervalo, foco,
 * reconexão, eventos de conversa nova) sem duplicar trabalho nem pedidos.
 */
function syncExtensionConversations(
  id: string,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
): Promise<void> {
  const running = bridgeSyncInFlight.get(id);
  if (running) {
    bridgeSyncQueued.add(id);
    return running;
  }
  const promise = (async () => {
    try {
      await runSyncExtensionConversations(id, get, set);
    } finally {
      bridgeSyncInFlight.delete(id);
      if (bridgeSyncQueued.delete(id)) void syncExtensionConversations(id, get, set);
    }
  })();
  bridgeSyncInFlight.set(id, promise);
  return promise;
}

/** Pede um sync debounced (vários eventos seguidos = um só sync). */
function scheduleExtensionSync(
  id: string,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  if (bridgeSyncDebounce.has(id)) return;
  const timer = setTimeout(() => {
    bridgeSyncDebounce.delete(id);
    void syncExtensionConversations(id, get, set);
  }, BRIDGE_SYNC_DEBOUNCE_MS);
  bridgeSyncDebounce.set(id, timer);
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => {
      wireSimulator(get, set);

      /**
       * Entrega um agendado pelo caminho normal de envio. Marca `inFlight`
       * de forma síncrona (evita entrega dupla entre tick/foco/clique), remove
       * a entrada no fim e devolve se o provider aceitou a mensagem.
       */
      const deliverScheduled = async (entry: ScheduledMessage): Promise<boolean> => {
        if (get().scheduledInFlight[entry.id]) return false;
        set((s) => ({
          scheduledInFlight: { ...s.scheduledInFlight, [entry.id]: true },
        }));
        let sent = false;
        try {
          sent = await get().sendMessage(entry.conversationId, {
            text: entry.text,
            ...(entry.replyTo ? { replyTo: entry.replyTo } : {}),
            ...(entry.attachments?.length ? { attachments: entry.attachments } : {}),
          });
        } catch {
          sent = false;
        } finally {
          deleteScheduledAttachments(entry.id);
          set((s) => {
            const scheduledInFlight = { ...s.scheduledInFlight };
            delete scheduledInFlight[entry.id];
            return {
              scheduledInFlight,
              scheduledMessages: s.scheduledMessages.filter((m) => m.id !== entry.id),
            };
          });
        }
        return sent;
      };

      /**
       * Entrega um envio pendente (anular envio / juntar envio) pelo caminho
       * normal de envio. `inFlight` é marcado de forma síncrona para que o
       * tick, o botão "Enviar já" e o Esc nunca disparem duas vezes.
       */
      const deliverPending = async (
        entry: PendingSend,
        opts: { force?: boolean } = {},
      ): Promise<boolean> => {
        if (get().pendingSendInFlight[entry.id]) return false;
        const current = get().pendingSends[entry.conversationId];
        if (!current || current.id !== entry.id) return false;
        if (!opts.force && (isPendingPaused(current) || isPendingHeld(current))) return false;
        // "Juntar envio": se entretanto começou a ser escrita a próxima linha,
        // não envia o combinado a meio (nem com o buffer desatualizado).
        if (
          !opts.force &&
          current.source === "join" &&
          (get().drafts[current.conversationId] ?? "").trim()
        ) {
          return false;
        }
        set((s) => ({
          pendingSendInFlight: { ...s.pendingSendInFlight, [entry.id]: true },
        }));
        let sent = false;
        try {
          sent = await get().sendMessage(
            current.conversationId,
            {
              text: current.text,
              ...(current.replyTo ? { replyTo: current.replyTo } : {}),
              ...(current.attachments?.length ? { attachments: current.attachments } : {}),
            },
            // "Juntar envio" envia só as linhas confirmadas: o texto que ainda
            // está no composer (por confirmar) nunca sai nem é apagado.
            { preserveDraft: current.source === "join" },
          );
        } catch {
          sent = false;
        } finally {
          set((s) => {
            const pendingSendInFlight = { ...s.pendingSendInFlight };
            delete pendingSendInFlight[entry.id];
            const pendingSends = { ...s.pendingSends };
            if (pendingSends[entry.conversationId]?.id === entry.id) {
              delete pendingSends[entry.conversationId];
            }
            return { pendingSendInFlight, pendingSends };
          });
        }
        return sent;
      };

      return {
        conversations: [],
        messages: {},
        selectedId: "",
        platformFilter: "all",
        view: "inbox",
        query: "",
        drafts: {},
        draftSendAt: {},
        typingByConversation: {},
        scheduledMessages: [],
        scheduledInFlight: {},
        pendingSends: {},
        pendingSendInFlight: {},
        extensions: [],
        extensionsOpen: false,
        authByExtension: {},
        connectingByExtension: {},
        hiddenMessageIds: {},
        readMessageIds: {},
        pinnedMessageIds: {},
        mutedConversationIds: [],
        liveSeq: 0,
        liveEvents: {},

        selectConversation: (id) => {
          const prev = get().selectedId;
          if (prev && prev !== id) stopOutboundTyping(get, prev);
          set((s) => ({
            selectedId: id,
            conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
            // Abrir a conversa marca todas as recebidas atuais como lidas —
            // persistido, para o próximo sync não repô-las como não-lidas.
            readMessageIds: {
              ...s.readMessageIds,
              [id]: unionIds(
                s.readMessageIds?.[id] ?? [],
                incomingVisibleIds(s.messages[id], s.hiddenMessageIds?.[id]),
              ),
            },
          }));
        },
        closeConversation: () => {
          const prev = get().selectedId;
          if (prev) stopOutboundTyping(get, prev);
          set({ selectedId: "" });
        },
        setPlatformFilter: (platformFilter) => set({ platformFilter }),
        setView: (view) => set({ view: normalizeView(view) }),
        setQuery: (query) => set({ query }),
        setDraft: (conversationId, text) => {
          set((s) => ({ drafts: { ...s.drafts, [conversationId]: text } }));
          noteOutboundTyping(get, conversationId, text.trim().length > 0);
        },
        setDraftSendAt: (conversationId, sendAt) => {
          set((s) => {
            const draftSendAt = { ...s.draftSendAt };
            if (sendAt == null) delete draftSendAt[conversationId];
            else draftSendAt[conversationId] = sendAt;
            return { draftSendAt };
          });
        },
        stopLocalTyping: (conversationId) => stopOutboundTyping(get, conversationId),
        setConversationMuted: (id, muted) =>
          set((s) => ({
            mutedConversationIds: muted
              ? Array.from(new Set([...(s.mutedConversationIds ?? []), id]))
              : (s.mutedConversationIds ?? []).filter((c) => c !== id),
          })),
        setExtensionsOpen: (extensionsOpen) => set({ extensionsOpen }),

        sendMessage: async (conversationId, input, options) => {
          const state = get();
          const conversation = state.conversations.find((c) => c.id === conversationId);
          if (!conversation || (!input.text.trim() && !input.attachments?.length)) return false;
          // Auto-Ligar ao enviar: após um reload a extensão fica desligada
          // (nada corre entre sessões) e sem adapter o envio falhava com
          // "Extensão não ligada". Se houver manifesto para este provider,
          // ligamos primeiro (arranca a bridge via hub/Tauri e regista o
          // adapter); se a ligação não trouxer a conversa, desistimos.
          if (
            conversation.providerId !== SIMULATOR_PROVIDER_ID &&
            !bridgeAdapters.has(conversation.providerId)
          ) {
            const ext = get().extensions.find((e) => e.manifest.id === conversation.providerId);
            if (ext) {
              try {
                await get().connectExtension(ext.manifest.id);
              } catch {
                // connectExtension já regista o erro; segue para o throw abaixo.
              }
              if (!get().conversations.some((c) => c.id === conversationId)) return false;
            }
          }
          stopOutboundTyping(get, conversationId);
          const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const clientId = `client-${conversationId}-${unique}`;
          const optimistic: Message = {
            id: `out-${unique}`,
            clientId,
            conversationId,
            side: "out",
            authorName: useProfileStore.getState().name || defaultName(useProfileStore.getState().language),
            text: input.text.trim(),
            atLabel: "Sending…",
            status: "sending",
            replyTo: input.replyTo,
            attachments: input.attachments,
          };
          set((s) => ({
            ...markLive(s, conversationId, clientId, "send"),
            messages: { ...s.messages, [conversationId]: [...(s.messages[conversationId] ?? []), optimistic] },
            conversations: s.conversations.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    lastPreview: optimistic.text || (optimistic.attachments?.length ? `📎 ${optimistic.attachments[0].name}` : ""),
                    lastAtLabel: "now",
                    sortKey: Date.now(),
                  }
                : c,
            ),
            ...(options?.preserveDraft
              ? {}
              : {
                  drafts: { ...s.drafts, [conversationId]: "" },
                  draftSendAt: (() => {
                    const next = { ...s.draftSendAt };
                    delete next[conversationId];
                    return next;
                  })(),
                }),
          }));

          // Reconciliação otimista → id do provider, preservando o clientId
          // estável (a linha/bubble não remonta nem repete a entrada).
          const reconcileSent = (sent: Message) => {
            const cleanSent = stripAttachmentBytes(sent);
            set((s) => {
              const list = s.messages[conversationId] ?? [];
              // Adopta o id da bridge (ex.: `conv:ts`) / simulador
              // (`sim-out-…`): os eventos seguintes (recibos delivered/read,
              // reações, edits) vêm com esse id — com o id otimista `out-…`
              // nunca casavam. Se o eco de sync já trouxe a mensagem com esse
              // id, descarta a otimista (dedupe) preservando o clientId nela.
              const bridgeId = cleanSent.id || optimistic.id;
              const existingSynced = list.find((m) => m.id === bridgeId && m.id !== optimistic.id);
              const optimisticEntry = list.find(
                (m) => m.id === optimistic.id || m.clientId === clientId,
              );
              let nextList: Message[];
              if (existingSynced) {
                nextList = list
                  .map((m) => (m.id === bridgeId ? { ...m, clientId: m.clientId ?? clientId } : m))
                  .filter((m) => m.id !== optimistic.id);
              } else if (optimisticEntry) {
                nextList = list.map((m) => {
                  if (m !== optimisticEntry) return m;
                  // Bridge sem URL de volta: mantém o preview local (blob:)
                  // da mensagem otimista para a imagem não desaparecer.
                  const attachments = (cleanSent.attachments?.length ? cleanSent.attachments : m.attachments)?.map(
                    (a, i) => (a.url ? a : { ...a, url: m.attachments?.[i]?.url }),
                  );
                  return {
                    ...cleanSent,
                    id: bridgeId,
                    clientId: m.clientId ?? clientId,
                    atLabel: cleanSent.atLabel || m.atLabel || "Sent",
                    attachments,
                  };
                });
              } else {
                // Um sync pode ter substituído a lista sem a bolha otimista
                // (ex.: mensagem enviada durante o sync). Reinsere a
                // confirmada em vez de a perder até ao próximo sync.
                const attachments = (cleanSent.attachments?.length ? cleanSent.attachments : optimistic.attachments)?.map(
                  (a, i) => (a.url ? a : { ...a, url: optimistic.attachments?.[i]?.url }),
                );
                const confirmed: Message = {
                  ...cleanSent,
                  id: bridgeId,
                  clientId,
                  atLabel: cleanSent.atLabel || "Sent",
                  attachments,
                };
                nextList = [
                  ...list.filter((m) => m.clientId !== clientId && m.id !== bridgeId),
                  confirmed,
                ];
              }
              const reconciled =
                nextList.find((m) => m.id === bridgeId && m.clientId === clientId) ??
                nextList.find((m) => m.id === bridgeId);
              const statusChanged = Boolean(reconciled && reconciled.status !== optimistic.status);
              return {
                ...(statusChanged && reconciled
                  ? markLive(
                      s,
                      conversationId,
                      clientId,
                      reconciled.status === "failed" ? "send-failed" : "receipt",
                      { status: reconciled.status },
                    )
                  : {}),
                messages: { ...s.messages, [conversationId]: nextList },
                pinnedMessageIds:
                  renamePinnedMessageId(
                    s.pinnedMessageIds,
                    conversationId,
                    optimistic.id,
                    bridgeId,
                  ) ?? {},
              };
            });
          };

          try {
            if (conversation.providerId === SIMULATOR_PROVIDER_ID) {
              const sent = await simulatorAdapter.sendMessage(conversationId, input);
              reconcileSent(sent);
            } else {
              const adapter = bridgeAdapters.get(conversation.providerId);
              if (!adapter) throw new Error("Extensão não ligada");
              const sent = await adapter.sendMessage(conversationId, input);
              reconcileSent(sent);
            }
          } catch (err) {
            const error = err instanceof Error && err.message ? err.message : "o envio falhou";
            set((s) => {
              const list = s.messages[conversationId] ?? [];
              let found = false;
              const failedList = list.map((m) => {
                if (m.id !== optimistic.id && m.clientId !== clientId) return m;
                found = true;
                return { ...m, status: "failed" as const, atLabel: "Failed", error };
              });
              if (!found) {
                // A bolha otimista desapareceu (ex.: sync antigo): a falha
                // fica visível na mesma, com Retry/Remove, em vez de sumir.
                failedList.push({ ...optimistic, status: "failed", atLabel: "Failed", error });
              }
              return {
                ...markLive(s, conversationId, clientId, "send-failed", {
                  error,
                  status: "failed",
                }),
                messages: { ...s.messages, [conversationId]: failedList },
              };
            });
            return false;
          }
          return true;
        },

        editMessage: async (conversationId, messageId, text) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return { ok: false, error: "Mensagem não encontrada" };
          // Auto-Ligar também ao editar: após reload/HMR o adapter pode não
          // estar registado; sem isto a edição falhava com "Extensão não ligada".
          const currentConv = get().conversations.find((c) => c.id === conversationId);
          if (
            currentConv &&
            currentConv.providerId !== SIMULATOR_PROVIDER_ID &&
            !bridgeAdapters.has(currentConv.providerId)
          ) {
            const ext = get().extensions.find((e) => e.manifest.id === currentConv.providerId);
            if (ext) {
              try {
                await get().connectExtension(ext.manifest.id);
              } catch {
                // connectExtension já regista o erro; o try abaixo devolve falha.
              }
            }
          }
          const key = messageMotionKey(before);
          set((s) => ({
            ...markLive(s, conversationId, key, "edit-commit", {
              previousText: before.text,
              attemptedText: text,
            }),
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId ? { ...m, text, edited: true } : m,
              ),
            },
          }));
          try {
            const conv = get().conversations.find((c) => c.id === conversationId);
            if (conv?.providerId === SIMULATOR_PROVIDER_ID) {
              await simulatorAdapter.editMessage(messageId, text);
            } else {
              const adapter = conv ? bridgeAdapters.get(conv.providerId) : undefined;
              if (!adapter) throw new Error("Extensão não ligada");
              await adapter.editMessage(messageId, text);
            }
            return { ok: true };
          } catch (err) {
            const error = err instanceof Error && err.message ? err.message : "A edição falhou";
            set((s) => ({
              ...markLive(s, conversationId, key, "edit-failed", {
                error,
                previousText: before.text,
                attemptedText: text,
              }),
              messages: {
                ...s.messages,
                [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        text: before.text,
                        edited: before.edited,
                        clientId: m.clientId ?? before.clientId,
                      }
                    : m,
                ),
              },
            }));
            return {
              ok: false,
              error,
              conversationId,
              messageId,
              key,
              attemptedText: text,
            };
          }
        },

        reactToMessage: (conversationId, messageId, reaction) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return;
          set((s) => ({
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId
                  ? { ...m, reactions: m.reactions?.includes(reaction) ? m.reactions.filter((r) => r !== reaction) : [...(m.reactions ?? []), reaction] }
                  : m,
              ),
            },
          }));
          const conv = get().conversations.find((c) => c.id === conversationId);
          const adapter = conv ? bridgeAdapters.get(conv.providerId) : undefined;
          if (!adapter) return;
          void adapter.reactToMessage(messageId, reaction).catch(() => {
            set((s) => ({
              messages: {
                ...s.messages,
                [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                  m.id === messageId ? before : m,
                ),
              },
            }));
          });
        },

        togglePinMessage: (conversationId, messageId) => {
          set((s) => {
            const current = s.pinnedMessageIds?.[conversationId] ?? [];
            if (current.includes(messageId)) {
              return {
                pinnedMessageIds: setConversationPins(
                  s.pinnedMessageIds,
                  conversationId,
                  current.filter((id) => id !== messageId),
                ),
              };
            }
            const target = (s.messages[conversationId] ?? []).find((m) => m.id === messageId);
            if (!target || isPinnedMessageDeleted(target)) return {};
            return {
              pinnedMessageIds: setConversationPins(s.pinnedMessageIds, conversationId, [
                ...current,
                messageId,
              ]),
            };
          });
        },
        unpinMessage: (conversationId, messageId) => {
          set((s) => {
            const current = s.pinnedMessageIds?.[conversationId];
            if (!current?.includes(messageId)) return {};
            return {
              pinnedMessageIds: setConversationPins(
                s.pinnedMessageIds,
                conversationId,
                current.filter((id) => id !== messageId),
              ),
            };
          });
        },

        deleteMessage: (conversationId, messageId) => {
          set((s) => {
            const list = (s.messages[conversationId] ?? []).filter((m) => m.id !== messageId);
            // Regista a remoção para os próximos syncs não a ressuscitarem.
            const hiddenList = isHiddenMessage(s.hiddenMessageIds, conversationId, messageId)
              ? s.hiddenMessageIds[conversationId]
              : [...(s.hiddenMessageIds?.[conversationId] ?? []), messageId];
            return {
              messages: {
                ...s.messages,
                [conversationId]: list,
              },
              hiddenMessageIds: {
                ...s.hiddenMessageIds,
                [conversationId]: hiddenList,
              },
              pinnedMessageIds:
                withoutPinnedMessageId(s.pinnedMessageIds, conversationId, messageId) ?? {},
              // Preview volta a ser a última mensagem visível que resta.
              conversations: s.conversations.map((c) =>
                c.id === conversationId
                  ? { ...c, lastPreview: previewFromMessages(list, hiddenList) ?? "" }
                  : c,
              ),
            };
          });
          // E pede à bridge para a ocultar também do lado dela (quando
          // implementa /messages/hide) — sobrevive mesmo se esta app perder
          // o registo local. Fire-and-forget: falha silenciosa.
          const providerId = get().conversations.find((c) => c.id === conversationId)?.providerId;
          const registered = providerId ? bridgeAdapters.get(providerId) : undefined;
          // Sem ligação ativa, um adapter efémero a partir do manifesto chega
          // para o POST /messages/hide (não regista SSE nem estado).
          const ext = providerId
            ? get().extensions.find((e) => e.manifest.id === providerId)
            : undefined;
          const adapter =
            registered ??
            (ext ? adapterFor(ext) : undefined);
          if (adapter) void adapter.hideMessage(conversationId, messageId);
        },

        deleteMessageRemote: async (conversationId, messageId) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return;
          // Apagar remotamente só as MINHAS: mensagens de terceiros nunca
          // entram no fluxo (nem tombstone otimista nem degradação local).
          // A remoção local dessas continua disponível via deleteMessage
          // (pill de apagada / mensagem falhada).
          if (before.side !== "out") return;
          const providerId = get().conversations.find((c) => c.id === conversationId)?.providerId;
          const ext = providerId
            ? get().extensions.find((e) => e.manifest.id === providerId)
            : undefined;
          const registered = providerId ? bridgeAdapters.get(providerId) : undefined;
          const adapter =
            registered ??
            (ext ? adapterFor(ext) : undefined);
          // Sem adapter (simulador/desligada): nada remoto para apagar — o
          // comportamento histórico (só local) é o único honesto aqui.
          if (!adapter) {
            get().deleteMessage(conversationId, messageId);
            return;
          }
          // Otimista: tombstone imediato; se a bridge recusar, repõe — e só
          // degrada para remoção local+hide quando não sabe apagar (501).
          const key = messageMotionKey(before);
          const wasPinned = get().pinnedMessageIds?.[conversationId]?.includes(messageId) ?? false;
          const wasDeleted = Boolean(before.deleted || before.text === "[mensagem apagada]");
          set((s) => ({
            ...markLive(s, conversationId, key, "remote-delete"),
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId ? { ...m, deleted: true } : m,
              ),
            },
            pinnedMessageIds: withoutPinnedMessageId(s.pinnedMessageIds, conversationId, messageId) ?? {},
          }));
          try {
            await adapter.deleteMessage(conversationId, messageId);
          } catch (err) {
            // Degrada para remoção local SÓ quando a bridge não sabe apagar
            // remotamente (501/sem handler). Uma recusa explícita (400/
            // permissão/rede) repõe a mensagem e não apaga nada.
            const detail = err instanceof Error ? err.message : "";
            if (/501|not implemented|unsupported|não suport|sem handler|unknown method/i.test(detail)) {
              get().deleteMessage(conversationId, messageId);
              return;
            }
            set((s) => {
              const currentPins = s.pinnedMessageIds?.[conversationId] ?? [];
              const restorePin =
                wasPinned && !wasDeleted && !currentPins.includes(messageId);
              return {
                ...markLive(s, conversationId, key, "restore"),
                messages: {
                  ...s.messages,
                  [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                    m.id === messageId
                      ? {
                          ...m,
                          deleted: before.deleted,
                          clientId: m.clientId ?? before.clientId,
                        }
                      : m,
                  ),
                },
                ...(restorePin
                  ? {
                      pinnedMessageIds: setConversationPins(s.pinnedMessageIds, conversationId, [
                        ...currentPins,
                        messageId,
                      ]),
                    }
                  : {}),
              };
            });
          }
        },

        searchConversation: async (conversationId, query) => {
          const q = query.trim();
          const providerId = get().conversations.find((c) => c.id === conversationId)?.providerId;
          const ext = providerId
            ? get().extensions.find(
                (e) => e.manifest.id === providerId && e.enabled && e.connected,
              )
            : undefined;
          const canSearchRemote = ext?.manifest.capabilities.includes("search") ?? false;
          const registered = providerId ? bridgeAdapters.get(providerId) : undefined;
          const adapter = canSearchRemote
            ? (registered ?? (ext ? adapterFor(ext) : undefined))
            : undefined;
          if (!adapter?.searchMessages) return { source: "local" };

          try {
            const result = await adapter.searchMessages(conversationId, q, 100);
            const hidden = get().hiddenMessageIds[conversationId] ?? [];
            const hits = dedupeById(result.messages ?? [])
              .map(stripAttachmentBytes)
              .filter((m) => !hidden.includes(m.id));
            if (hits.length > 0) {
              set((s) => {
                const existing = s.messages[conversationId] ?? [];
                const merged = mergeMessagesInOrder(existing, hits);
                return merged === existing || merged.length === existing.length
                  ? s
                  : {
                      messages: { ...s.messages, [conversationId]: merged },
                    };
              });
            }
            return {
              source: "extension",
              ...(result.total != null ? { total: result.total } : {}),
            };
          } catch {
            // 501 / 404 / bridge offline: pesquisa local sobre o que já temos,
            // sem fingir que o histórico remoto foi pesquisado.
            return { source: "local", fallback: true };
          }
        },

        scheduleMessage: (conversationId, input) => {
          const text = input.text.trim();
          if ((!text && !input.attachments?.length) || !Number.isFinite(input.sendAt)) return null;
          if (!get().conversations.some((c) => c.id === conversationId)) return null;
          const entry: ScheduledMessage = {
            id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            conversationId,
            sendAt: input.sendAt,
            text,
            createdAt: Date.now(),
            ...(input.replyTo ? { replyTo: { ...input.replyTo } } : {}),
            ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          };
          if (entry.attachments?.length) {
            saveScheduledAttachments(entry.id, entry.attachments);
          }
          set((s) => ({
            scheduledMessages: [...s.scheduledMessages, entry],
            draftSendAt: (() => {
              const next = { ...s.draftSendAt };
              delete next[conversationId];
              return next;
            })(),
          }));
          return entry;
        },
        rescheduleMessage: (id, sendAt) => {
          if (!Number.isFinite(sendAt)) return;
          set((s) => ({
            scheduledMessages: s.scheduledMessages.map((m) =>
              m.id === id ? { ...m, sendAt } : m,
            ),
          }));
        },
        cancelScheduled: (id) =>
          set((s) => {
            // Um agendado em entrega já não pode ser cancelado com segurança.
            if (s.scheduledInFlight[id]) return s;
            deleteScheduledAttachments(id);
            return { scheduledMessages: s.scheduledMessages.filter((m) => m.id !== id) };
          }),
        sendScheduledNow: async (id) => {
          const entry = get().scheduledMessages.find((m) => m.id === id);
          if (!entry) return false;
          return deliverScheduled(entry);
        },
        dispatchDueScheduled: async (now = Date.now()) => {
          const due = get()
            .scheduledMessages.filter(
              (m) => isWithinScheduleGrace(m.sendAt, now) && !get().scheduledInFlight[m.id],
            )
            .sort((a, b) => a.sendAt - b.sendAt);
          const delivered: ScheduledMessage[] = [];
          for (const entry of due) {
            const ok = await deliverScheduled(entry);
            if (ok) delivered.push(entry);
          }
          return delivered;
        },
        queuePendingSend: (conversationId, input) => {
          const text = input.text.trim();
          if ((!text && !input.attachments?.length) || !Number.isFinite(input.delayMs) || input.delayMs <= 0) {
            return null;
          }
          if (!get().conversations.some((c) => c.id === conversationId)) return null;
          if (get().pendingSends[conversationId]) return null;
          const now = input.now ?? Date.now();
          const entry: PendingSend = {
            id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            conversationId,
            text,
            createdAt: now,
            sendAt: now + input.delayMs,
            delayMs: input.delayMs,
            source: input.source,
            ...(input.replyTo ? { replyTo: { ...input.replyTo } } : {}),
            ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          };
          set((s) => ({
            pendingSends: { ...s.pendingSends, [conversationId]: entry },
          }));
          stopOutboundTyping(get, conversationId);
          return entry;
        },
        cancelPendingSend: (conversationId) => {
          const entry = get().pendingSends[conversationId];
          if (!entry || get().pendingSendInFlight[entry.id]) return null;
          set((s) => {
            const pendingSends = { ...s.pendingSends };
            delete pendingSends[conversationId];
            return { pendingSends };
          });
          return entry;
        },
        sendPendingNow: async (conversationId) => {
          const entry = get().pendingSends[conversationId];
          if (!entry) return false;
          return deliverPending(entry, { force: true });
        },
        dispatchDuePendingSends: async (now = Date.now()) => {
          const state = get();
          const due = Object.values(state.pendingSends)
            .filter((entry) => {
              if (!isPendingDue(entry, now) || state.pendingSendInFlight[entry.id]) return false;
              // "Juntar envio" nunca leva texto por confirmar agarrado por engano.
              if (entry.source === "join" && (state.drafts[entry.conversationId] ?? "").trim()) {
                return false;
              }
              return true;
            })
            .sort((a, b) => a.sendAt - b.sendAt);
          const delivered: PendingSend[] = [];
          for (const entry of due) {
            const ok = await deliverPending(entry);
            if (ok) delivered.push(entry);
          }
          return delivered;
        },
        pausePendingSend: (conversationId, now = Date.now()) => {
          const entry = get().pendingSends[conversationId];
          if (!entry || get().pendingSendInFlight[entry.id] || isPendingPaused(entry)) return;
          set((s) => {
            if (s.pendingSends[conversationId]?.id !== entry.id) return s;
            return {
              pendingSends: {
                ...s.pendingSends,
                [conversationId]: {
                  ...entry,
                  pausedAt: now,
                  pausedRemainingMs: pendingRemainingMs(entry, now),
                },
              },
            };
          });
        },
        resumePendingSend: (conversationId, now = Date.now()) => {
          const entry = get().pendingSends[conversationId];
          if (!entry || get().pendingSendInFlight[entry.id] || !isPendingPaused(entry)) return;
          const remaining = Math.max(0, entry.pausedRemainingMs ?? 0);
          set((s) => {
            if (s.pendingSends[conversationId]?.id !== entry.id) return s;
            const resumed: PendingSend = {
              ...entry,
              sendAt: now + remaining,
              createdAt: now + remaining - entry.delayMs,
            };
            delete resumed.pausedAt;
            delete resumed.pausedRemainingMs;
            return { pendingSends: { ...s.pendingSends, [conversationId]: resumed } };
          });
        },
        appendJoinPending: (conversationId, text, now = Date.now()) => {
          const addition = text.trim();
          const entry = get().pendingSends[conversationId];
          if (
            !addition ||
            !entry ||
            entry.source !== "join" ||
            get().pendingSendInFlight[entry.id]
          ) {
            return null;
          }
          const updated: PendingSend = {
            ...entry,
            text: joinPendingText(entry.text, addition),
            createdAt: now,
            sendAt: now + entry.delayMs,
          };
          // A linha foi confirmada: deixa de estar à espera do draft. Se a
          // contagem estava pausada, o congelamento mantém-se.
          delete updated.heldByDraft;
          set((s) => {
            if (s.pendingSends[conversationId]?.id !== entry.id) return s;
            return { pendingSends: { ...s.pendingSends, [conversationId]: updated } };
          });
          return updated;
        },
        syncJoinPendingHold: (conversationId, hasDraft, now = Date.now()) => {
          const entry = get().pendingSends[conversationId];
          if (
            !entry ||
            entry.source !== "join" ||
            get().pendingSendInFlight[entry.id] ||
            isPendingHeld(entry) === hasDraft
          ) {
            return;
          }
          set((s) => {
            const current = s.pendingSends[conversationId];
            if (
              !current ||
              current.id !== entry.id ||
              current.source !== "join" ||
              s.pendingSendInFlight[current.id] ||
              isPendingHeld(current) === hasDraft
            ) {
              return s;
            }
            const next: PendingSend = { ...current };
            if (hasDraft) {
              // Há uma linha a ser escrita: espera por Enter (ou por o draft
              // esvaziar) em vez de disparar a meio.
              next.heldByDraft = true;
              next.sendAt = now + next.delayMs;
            } else {
              delete next.heldByDraft;
              if (!isPendingPaused(next)) {
                next.createdAt = now;
                next.sendAt = now + next.delayMs;
              }
            }
            return { pendingSends: { ...s.pendingSends, [conversationId]: next } };
          });
        },
        flushJoinPendingsToDrafts: () => {
          const state = get();
          const flushable = Object.entries(state.pendingSends).filter(
            ([, entry]) => entry.source === "join" && !state.pendingSendInFlight[entry.id],
          );
          if (!flushable.length) return;
          let drafts = state.drafts;
          const pendingSends = { ...state.pendingSends };
          for (const [conversationId, entry] of flushable) {
            drafts = {
              ...drafts,
              [conversationId]: joinPendingText(entry.text, drafts[conversationId] ?? ""),
            };
            delete pendingSends[conversationId];
          }
          set({ drafts, pendingSends });
        },
        hydrateScheduledAttachments: async () => {
          const stored = await loadScheduledAttachments();
          const ids = Object.keys(stored);
          if (!ids.length) return;
          const present = new Set(get().scheduledMessages.map((m) => m.id));
          for (const id of ids) {
            if (!present.has(id)) deleteScheduledAttachments(id);
          }
          set((s) => ({
            scheduledMessages: s.scheduledMessages.map((entry) => {
              const bytes = stored[entry.id];
              if (!bytes?.length || !entry.attachments?.length) return entry;
              const byName = new Map(bytes.map((a) => [a.name, a]));
              return {
                ...entry,
                attachments: entry.attachments.map((a) => {
                  const extra = byName.get(a.name);
                  if (!extra) return a;
                  return { ...a, ...(extra.dataBase64 ? { dataBase64: extra.dataBase64 } : {}), ...(extra.url ? { url: extra.url } : {}) };
                }),
              };
            }),
          }));
        },
        dismissCatchUp: (conversationId) =>
          set((s) => ({
            conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, catchUp: undefined } : c)),
          })),

        installExtension: (ext) =>
          set((s) => ({
            extensions: [...s.extensions.filter((e) => e.manifest.id !== ext.manifest.id), ext],
          })),
        removeExtension: (id) => {
          bridgeTokens.delete(id);
          unwireBridge(id);
          stopBridgeProcess(id); // desktop: o supervisor pára o processo da bridge
          set((s) => {
            // Remoção limpa (Fase 3): apaga conversas, mensagens, rascunhos,
            // agendados e typing da extensão — sem vestígios na app. A pasta
            // de sessão local da bridge fica indicada no painel (a app não a
            // apaga; a Fase Rust passará a fazê-lo).
            const removedIds = new Set(s.conversations.filter((c) => c.providerId === id).map((c) => c.id));
            const remaining = s.conversations.filter((c) => c.providerId !== id);
            const drop = <T,>(rec: Record<string, T>) =>
              Object.fromEntries(Object.entries(rec).filter(([k]) => !removedIds.has(k)));
            const authByExtension = { ...s.authByExtension };
            delete authByExtension[id];
            const droppedPendingIds = new Set(
              Object.values(s.pendingSends)
                .filter((entry) => removedIds.has(entry.conversationId))
                .map((entry) => entry.id),
            );
            const pendingSendInFlight = Object.fromEntries(
              Object.entries(s.pendingSendInFlight).filter(([entryId]) => !droppedPendingIds.has(entryId)),
            );
            return {
              extensions: s.extensions.filter((e) => e.manifest.id !== id),
              conversations: remaining,
              messages: drop(s.messages),
              drafts: drop(s.drafts),
              draftSendAt: drop(s.draftSendAt),
              pendingSends: drop(s.pendingSends),
              pendingSendInFlight,
              readMessageIds: drop(s.readMessageIds ?? {}),
              hiddenMessageIds: drop(s.hiddenMessageIds ?? {}),
              pinnedMessageIds: drop(s.pinnedMessageIds ?? {}),
            mutedConversationIds: (s.mutedConversationIds ?? []).filter((cid) => !removedIds.has(cid)),
              scheduledMessages: s.scheduledMessages.filter(
                (m) => !removedIds.has(m.conversationId),
              ),
              typingByConversation: drop(s.typingByConversation),
              selectedId: removedIds.has(s.selectedId) ? "" : s.selectedId,
              authByExtension,
            };
          });
        },
        setExtensionEnabled: (id, enabled) => {
          if (!enabled) {
            get().disconnectExtension(id);
            return;
          }
          set((s) => ({
            extensions: s.extensions.map((e) =>
              e.manifest.id === id ? { ...e, enabled: true } : e,
            ),
          }));
          void get().connectExtension(id); // ligar o switch = arrancar a bridge e conectar
        },
        syncConnectedExtensions: () => {
          for (const id of [...bridgeAdapters.keys()]) {
            if (canAutoSync(get(), id)) scheduleExtensionSync(id, get, set);
          }
        },
        disconnectExtension: (id) => {
          unwireBridge(id);
          stopBridgeProcess(id); // sem tentativas de login a decorrer, o processo pára
          set((s) => ({
            authByExtension: { ...s.authByExtension, [id]: { state: "logged_out" as const } },
            extensions: s.extensions.map((e) =>
              e.manifest.id === id ? { ...e, enabled: false, connected: false } : e,
            ),
          }));
        },
        setExtensionEndpoint: (id, endpoint) => {
          const clean = endpoint.trim().replace(/\/$/, "");
          if (!clean) return;
          bridgeTokens.delete(id); // token era do endpoint anterior (M3a)
          unwireBridge(id); // endpoint novo exige nova ligação
          stopBridgeProcess(id);
          // M3b: host fora de localhost = ligação remota (HTTP+token, sem
          // processo local); localhost = bridge gerida como até aqui.
          const remote = !isLocalEndpoint(clean);
          set((s) => {
            const authByExtension = { ...s.authByExtension };
            delete authByExtension[id];
            return {
              authByExtension,
              extensions: s.extensions.map((e) =>
                e.manifest.id === id
                  ? { ...e, endpoint: clean, remote, enabled: false, connected: false, error: undefined }
                  : e,
              ),
            };
          });
        },

        connectExtension: async (id, opts) => {
          const inFlight = extensionConnectInFlight.get(id);
          if (inFlight) return inFlight;
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext) return;
          const task = (async () => {
            set((s) => ({
              connectingByExtension: { ...s.connectingByExtension, [id]: true },
              extensions: s.extensions.map((e) =>
                e.manifest.id === id ? { ...e, enabled: true, error: undefined } : e,
              ),
            }));
            try {
              // Ligar = arrancar a bridge local (declarada no manifesto) e só
              // depois falar com ela. Se o arranque gerido falhar, continua-se
              // para o /health: uma bridge externa pode já estar a responder.
              const started = await ensureBridgeRunning(ext);
              const adapter = wireBridge(ext, get, set);
              let healthy = await adapter.health();
              for (let i = 0; i < 40 && !healthy; i++) {
                await new Promise((r) => setTimeout(r, 500)); // arranque a frio (ex.: Baileys, signal-cli)
                healthy = await adapter.health();
              }
              if (!healthy) {
                const tail = await bridgeLogTail(id);
                throw new Error(
                  [
                    "Bridge não responde em /health.",
                    started.ok ? "" : started.error,
                    tail ? `Log da bridge:\n${tail}` : "",
                    isTauriRuntime()
                      ? "Na app desktop a bridge arranca automaticamente ao ligar — vê o log acima."
                      : "No browser: corre `node scripts/bridge-hub.mjs --control-only` (ou `pnpm bridges`) e tenta outra vez.",
                  ]
                    .filter(Boolean)
                    .join(" "),
                );
              }
              // Bridge v1.1: bridge a correr ≠ conta ligada. Sem login, lista
              // vazia é estado (mostra o fluxo de login), não erro. A bridge
              // fica a correr enquanto a extensão estiver ligada (esperar QR).
              const needsLogin = ext.manifest.auth.type === "qr" || ext.manifest.auth.type === "cookies";
              const authStatus = needsLogin ? await adapter.getAuthStatus() : null;
              if (authStatus) {
                set((s) => ({ authByExtension: { ...s.authByExtension, [id]: authStatus } }));
              }
              if (authStatus && authStatus.state !== "logged_in") {
                set((s) => ({
                  conversations: s.conversations.filter((c) => c.providerId !== id),
                  extensions: s.extensions.map((e) =>
                    e.manifest.id === id ? { ...e, enabled: true, connected: true } : e,
                  ),
                }));
                return;
              }
              await syncExtensionConversations(id, get, set);
            } catch (err) {
              unwireBridge(id);
              stopBridgeProcess(id); // arranque falhado não deixa processo zumbi
              set((s) => ({
                extensions: s.extensions.map((e) =>
                  e.manifest.id === id
                    ? {
                        ...e,
                        // No arranque, a falha não apaga a intenção: a extensão
                        // volta a tentar na próxima abertura (o erro fica visível
                        // em Extensões). À mão, falhar desliga o switch.
                        enabled: opts?.preserveEnabledOnFailure ? e.enabled : false,
                        connected: false,
                        error: err instanceof Error ? err.message : "Falha de ligação",
                      }
                    : e,
                ),
              }));
            } finally {
              set((s) => {
                const connectingByExtension = { ...s.connectingByExtension };
                delete connectingByExtension[id];
                return { connectingByExtension };
              });
            }
          })();
          extensionConnectInFlight.set(id, task);
          try {
            await task;
          } finally {
            if (extensionConnectInFlight.get(id) === task) extensionConnectInFlight.delete(id);
          }
        },

        connectEnabledExtensionsOnBoot: () => {
          if (bootConnectPromise) return bootConnectPromise;
          // Só extensões locais: as remotas exigem token, que por desenho
          // vive só em memória da sessão — reemparelhar é manual.
          const candidates = get().extensions.filter(
            (e) => e.enabled && !e.connected && !effectiveRemote(e),
          );
          bootConnectPromise = Promise.allSettled(
            candidates.map((e) =>
              get().connectExtension(e.manifest.id, { preserveEnabledOnFailure: true }),
            ),
          ).then(() => undefined);
          return bootConnectPromise;
        },

        refreshExtensionAuth: async (id) => {
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext) return null;
          const adapter =
            bridgeAdapters.get(id) ??
            adapterFor(ext);
          const status = await adapter.getAuthStatus();
          if (!status) return null;
          set((s) => ({ authByExtension: { ...s.authByExtension, [id]: status } }));
          if (status.state === "logged_in") {
            if (bridgeAdapters.has(id)) await syncExtensionConversations(id, get, set);
            else await get().connectExtension(id);
          }
          return status;
        },

        submitExtensionCookie: async (id, value) => {
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext || !value.trim()) return;
          const adapter = adapterFor(ext);
          const status = await adapter.submitAuthCookie(value.trim());
          set((s) => ({ authByExtension: { ...s.authByExtension, [id]: status } }));
          if (status.state === "logged_in") await get().connectExtension(id);
        },

        logoutExtension: async (id) => {
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext) return;
          const adapter =
            bridgeAdapters.get(id) ??
            adapterFor(ext);
          await adapter.logout().catch(() => undefined);
          unwireBridge(id);
          stopBridgeProcess(id); // sessão terminada: a bridge também pára
          set((s) => {
            const removedIds = new Set(s.conversations.filter((c) => c.providerId === id).map((c) => c.id));
            const remaining = s.conversations.filter((c) => c.providerId !== id);
            const drop = <T,>(rec: Record<string, T>) =>
              Object.fromEntries(Object.entries(rec).filter(([k]) => !removedIds.has(k)));
            const droppedPendingIds = new Set(
              Object.values(s.pendingSends)
                .filter((entry) => removedIds.has(entry.conversationId))
                .map((entry) => entry.id),
            );
            const pendingSendInFlight = Object.fromEntries(
              Object.entries(s.pendingSendInFlight).filter(([entryId]) => !droppedPendingIds.has(entryId)),
            );
            return {
              authByExtension: { ...s.authByExtension, [id]: { state: "logged_out" as const } },
              conversations: remaining,
              messages: drop(s.messages),
              drafts: drop(s.drafts),
              draftSendAt: drop(s.draftSendAt),
              pendingSends: drop(s.pendingSends),
              pendingSendInFlight,
              readMessageIds: drop(s.readMessageIds ?? {}),
              hiddenMessageIds: drop(s.hiddenMessageIds ?? {}),
              pinnedMessageIds: drop(s.pinnedMessageIds ?? {}),
            mutedConversationIds: (s.mutedConversationIds ?? []).filter((cid) => !removedIds.has(cid)),
              scheduledMessages: s.scheduledMessages.filter(
                (m) => !removedIds.has(m.conversationId),
              ),
              selectedId: removedIds.has(s.selectedId) ? "" : s.selectedId,
              extensions: s.extensions.map((e) =>
                e.manifest.id === id ? { ...e, enabled: false, connected: false } : e,
              ),
            };
          });
        },

      };
    },
    {
      name: "strawberry-app-v1",
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({
        conversations: s.conversations,
        // Bytes transitórios (dataBase64/blob:) e o clientId de motion nunca
        // persistem no localStorage.
        messages: Object.fromEntries(
          Object.entries(s.messages).map(([id, list]) => [id, list.map(stripForPersistence)]),
        ),
        // `selectedId` não persiste: a app abre sempre sem conversa aberta.
        hiddenMessageIds: s.hiddenMessageIds,
        readMessageIds: s.readMessageIds,
        pinnedMessageIds: s.pinnedMessageIds ?? {},
        mutedConversationIds: s.mutedConversationIds ?? [],
        drafts: s.drafts,
        draftSendAt: s.draftSendAt,
        scheduledMessages: s.scheduledMessages.map(stripScheduledForPersistence),
        // `enabled` é a intenção do utilizador e persiste entre sessões (é o
        // switch que ele deixou ligado); `connected` não — nenhuma bridge
        // está viva ao reabrir, até o arranque a religar.
        extensions: s.extensions.map((e) => ({ ...e, connected: false })),
      }),
      version: 4,
      // Estado persistido antigo pode conter conversas/mensagens duplicadas
      // (ou ids de vista antigos como "priority"): normaliza na hidratação.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AppState>;
        // Chats template do simulador foram removidos do produto: mesmo que
        // existam no estado persistido antigo, não voltam a aparecer.
        const conversations = dedupeById(saved.conversations ?? current.conversations).filter(
          (c) => c.providerId !== SIMULATOR_PROVIDER_ID,
        );
        const conversationIds = new Set(conversations.map((c) => c.id));
        const dedupedMessages = dedupeMessages(saved.messages ?? current.messages);
        // Mensagens dispensadas pelo utilizador nunca voltam, nem do disco.
        const allHiddenMessageIds = saved.hiddenMessageIds ?? current.hiddenMessageIds ?? {};
        const hiddenMessageIds = Object.fromEntries(
          Object.entries(allHiddenMessageIds).filter(([cid]) => conversationIds.has(cid)),
        );
        const messages = Object.fromEntries(
          Object.entries(dedupedMessages)
            .filter(([cid]) => conversationIds.has(cid))
            .map(([cid, list]) => [
              cid,
              list
                .filter((m) => !isHiddenMessage(hiddenMessageIds, cid, m.id))
                // Um envio que estava em "sending" quando a app fechou/crashou
                // já não tem pedido vivo nesta sessão: nunca pode reaparecer
                // como spinner infinito; passa a falhado (com Retry/Remove).
                .map((m) =>
                  m.status === "sending"
                    ? {
                        ...m,
                        status: "failed" as const,
                        atLabel: "Failed",
                        error: "envio interrompido — tenta novamente",
                      }
                    : m,
                ),
            ]),
        );
        const onlyForConversations = <T,>(rec: Record<string, T> | undefined) =>
          Object.fromEntries(Object.entries(rec ?? {}).filter(([cid]) => conversationIds.has(cid)));
        // Leituras persistidas: só para conversas existentes, e podadas aos
        // ids ainda presentes (estado antigo não traz o campo → {}).
        const readMessageIds = Object.fromEntries(
          Object.entries(onlyForConversations(saved.readMessageIds ?? current.readMessageIds ?? {})).map(
            ([cid, ids]) => {
              const present = new Set((messages[cid] ?? []).map((m) => m.id));
              return [cid, (Array.isArray(ids) ? ids : []).filter((mid) => present.has(mid))];
            },
          ),
        );
        // Pins persistidos: só conversas existentes, ids ainda presentes e
        // visíveis (nada de apagadas), sem duplicados; listas vazias somem.
        const pinnedMessageIds: Record<string, string[]> = {};
        for (const [cid, ids] of Object.entries(
          onlyForConversations(saved.pinnedMessageIds ?? current.pinnedMessageIds ?? {}),
        )) {
          if (!Array.isArray(ids)) continue;
          const byId = new Map((messages[cid] ?? []).map((m) => [m.id, m] as const));
          const clean: string[] = [];
          for (const mid of ids) {
            const message = typeof mid === "string" ? byId.get(mid) : undefined;
            if (message && !isPinnedMessageDeleted(message) && !clean.includes(mid)) clean.push(mid);
          }
          if (clean.length > 0) pinnedMessageIds[cid] = clean;
        }
        const savedExtensions = (saved.extensions ?? current.extensions).map((e) => {
          const builtin = BUILTIN_MANIFESTS.find((m) => m.id === e.manifest.id);
          return {
            ...e,
            // Manifestos builtin persistidos ficam obsoletos com cada versão
            // da app: refresca capabilities/protocol/localBridgeDir a partir
            // do builtin (senão, ex.: "media" do Signal nunca chega a quem
            // já tinha a extensão instalada). Endpoint/config do utilizador
            // vivem fora do manifesto e mantêm-se.
            manifest: builtin
              ? {
                  ...e.manifest,
                  capabilities: builtin.capabilities,
                  protocol: builtin.protocol ?? e.manifest.protocol,
                  localBridgeDir: builtin.localBridgeDir ?? e.manifest.localBridgeDir,
                  limits: builtin.limits,
                }
              : e.manifest,
            // Ao reabrir a app nenhuma bridge corre ainda: `connected` arranca
            // falso, mas `enabled` (intenção guardada) mantém-se — o arranque
            // religa as extensões que ficaram ligadas.
            enabled: e.enabled ?? false,
            connected: false,
            // Erro de ligação é transitório da sessão anterior: o arranque
            // religa já a seguir e repõe um erro novo se falhar outra vez.
            error: undefined,
          };
        });
        // As conversas também guardam um snapshot de capabilities da altura
        // da sincronização: refresca a partir dos manifestos já refrescados.
        const capsByProvider = new Map(savedExtensions.map((e) => [e.manifest.id, e.manifest.capabilities]));
        const refreshedConversations = conversations.map((c) => {
          const caps = capsByProvider.get(c.providerId);
          // O preview guardado pode referir uma mensagem depois apagada/escondida.
          const derived = previewFromMessages(messages[c.id] ?? [], hiddenMessageIds[c.id]);
          return caps || derived !== undefined
            ? { ...c, ...(caps ? { capabilities: caps } : {}), ...(derived !== undefined ? { lastPreview: derived } : {}) }
            : c;
        });
        // Agendados persistidos: só conversas existentes, entradas válidas e
        // sem duplicados. O antigo `scheduledByConversation` (etiqueta falsa
        // "Hoje, 17:30") é descartado de propósito.
        const rawScheduled = Array.isArray(saved.scheduledMessages) ? saved.scheduledMessages : [];
        const seenScheduled = new Set<string>();
        const scheduledMessages: ScheduledMessage[] = [];
        for (const entry of rawScheduled) {
          if (
            entry &&
            typeof entry.id === "string" &&
            typeof entry.conversationId === "string" &&
            conversationIds.has(entry.conversationId) &&
            typeof entry.sendAt === "number" &&
            Number.isFinite(entry.sendAt) &&
            typeof entry.text === "string" &&
            (entry.text.trim().length > 0 ||
              (Array.isArray(entry.attachments) && entry.attachments.length > 0)) &&
            !seenScheduled.has(entry.id)
          ) {
            seenScheduled.add(entry.id);
            scheduledMessages.push({
              id: entry.id,
              conversationId: entry.conversationId,
              sendAt: entry.sendAt,
              text: entry.text,
              createdAt: typeof entry.createdAt === "number" ? entry.createdAt : entry.sendAt,
              ...(entry.replyTo && typeof entry.replyTo.text === "string"
                ? { replyTo: entry.replyTo }
                : {}),
              ...(Array.isArray(entry.attachments) && entry.attachments.length > 0
                ? {
                    attachments: entry.attachments
                      .filter((a) => a && typeof a.name === "string" && typeof a.meta === "string")
                      .map(({ dataBase64: _bytes, url, ...rest }) => ({
                        ...rest,
                        ...(url && !url.startsWith("blob:") && !url.startsWith("data:") ? { url } : {}),
                      })),
                  }
                : {}),
            });
          }
        }
        return {
          ...current,
          ...saved,
          conversations: refreshedConversations,
          messages,
          hiddenMessageIds,
          readMessageIds,
          pinnedMessageIds,
          mutedConversationIds: (Array.isArray(saved.mutedConversationIds)
            ? saved.mutedConversationIds
            : current.mutedConversationIds ?? []
          ).filter((id) => conversationIds.has(id)),
          drafts: onlyForConversations(saved.drafts),
          draftSendAt: Object.fromEntries(
            Object.entries(onlyForConversations(saved.draftSendAt)).filter(
              ([, at]) => typeof at === "number" && Number.isFinite(at),
            ),
          ),
          scheduledMessages,
          scheduledInFlight: {},
          pendingSends: {},
          pendingSendInFlight: {},
          selectedId: "",
          platformFilter: "all",
          view: normalizeView(saved.view),
          query: "",
          extensionsOpen: false,
          extensions: savedExtensions,
        };
      },
      migrate: (persisted) => {
        // v4: as extensões deixam de vir pré-instaladas — o utilizador escolhe
        //qualquer uma pelo "+" e só depois a ativa. Mantém-se o que foi
        //personalizado ou importado; descartam-se os builtins intocados.
        const state = (persisted ?? {}) as { extensions?: InstalledExtension[] };
        const existing = (state.extensions ?? []).filter((e) => {
          const builtin = BUILTIN_MANIFESTS.find((m) => m.id === e.manifest.id);
          return !builtin || e.endpoint !== (builtin.endpoint ?? "http://127.0.0.1:8787");
        });
        return { ...state, extensions: existing } as never;
      },
    },
  ),
);
