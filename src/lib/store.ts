import { create } from "zustand";
import { persist } from "zustand/middleware";
import { BridgeAdapter } from "./extensions/bridge";
import type { InstalledExtension } from "./extensions/manifest";
import { defaultName, useProfileStore } from "./profile";
import { BUILTIN_MANIFESTS, builtinInstalled } from "./extensions/manifest";
import { SIMULATOR_PROVIDER_ID, simulatorAdapter } from "./providers/simulator";
import type {
  AuthStatus,
  Conversation,
  Message,
  SendInput,
} from "./providers/types";

export type InboxView = "inbox" | "people" | "scheduled" | "archive";

export const INBOX_VIEWS: readonly InboxView[] = ["inbox", "people", "scheduled", "archive"];

/** Normaliza valores antigos/desconhecidos (ex.: "priority" de sessões anteriores) para "inbox". */
export function normalizeView(value: unknown): InboxView {
  return typeof value === "string" && (INBOX_VIEWS as readonly string[]).includes(value)
    ? (value as InboxView)
    : "inbox";
}

export interface ScheduledDraft {
  atLabel: string;
  text: string;
}

interface AppState {
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  selectedId: string;
  platformFilter: string; // "all" | platformId
  view: InboxView;
  query: string;
  drafts: Record<string, string>;
  typingByConversation: Record<string, boolean>;
  scheduledByConversation: Record<string, ScheduledDraft>;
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

  selectConversation: (id: string) => void;
  setPlatformFilter: (id: string) => void;
  setView: (view: InboxView) => void;
  setQuery: (q: string) => void;
  setDraft: (conversationId: string, text: string) => void;
  setExtensionsOpen: (open: boolean) => void;

  sendMessage: (conversationId: string, input: SendInput) => Promise<void>;
  editMessage: (conversationId: string, messageId: string, text: string) => void;
  reactToMessage: (conversationId: string, messageId: string, reaction: string) => void;
  deleteMessage: (conversationId: string, messageId: string) => void;
  scheduleMessage: (conversationId: string, draft: ScheduledDraft) => void;
  clearScheduled: (conversationId: string) => void;
  sendScheduledNow: (conversationId: string) => Promise<void>;
  dismissCatchUp: (conversationId: string) => void;

  installExtension: (ext: InstalledExtension) => void;
  removeExtension: (id: string) => void;
  setExtensionEnabled: (id: string, enabled: boolean) => void;
  setExtensionEndpoint: (id: string, endpoint: string) => void;
  connectExtension: (id: string) => Promise<void>;
  disconnectExtension: (id: string) => void;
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

function isHiddenMessage(
  hidden: Record<string, string[]> | undefined,
  conversationId: string,
  messageId: string,
): boolean {
  return hidden?.[conversationId]?.includes(messageId) ?? false;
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
let simulatorWired = false;

function unwireBridge(id: string) {
  bridgeUnsubs.get(id)?.();
  bridgeUnsubs.delete(id);
  bridgeAdapters.delete(id);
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
  const dir = ext.manifest.localBridgeDir;
  if (isTauriRuntime()) {
    const started = await tauriInvoke("start_bridge", { id, dir: dir ?? null });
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
      set({ typingByConversation: { ...state.typingByConversation, [event.conversationId]: event.typing } });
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
  const next = list.map((m) => (m.id === message.id ? clean : m));
  const becameDeleted = clean.deleted || clean.text === "[mensagem apagada]";
  const preview = becameDeleted
    ? previewFromMessages(next, state.hiddenMessageIds?.[conversationId])
    : undefined;
  set({
    messages: {
      ...state.messages,
      [conversationId]: next,
    },
    ...(preview !== undefined
      ? {
          conversations: state.conversations.map((c) =>
            c.id === conversationId ? { ...c, lastPreview: preview } : c,
          ),
        }
      : {}),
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
  set({
    messages: { ...state.messages, [conversationId]: [...list, message] },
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
            unread: message.deleted ? c.unread : isActive ? 0 : c.unread + 1,
          }
        : c,
    ),
  });
}

function wireBridge(
  ext: InstalledExtension,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void,
) {
  unwireBridge(ext.manifest.id); // reconexão não duplica subscrições SSE
  const adapter = new BridgeAdapter(ext.manifest.id, ext.endpoint, ext.manifest.capabilities);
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
    if (event.type === "message.created") receiveMessage(state, set, cid, { ...event.message, conversationId: cid });
    if (event.type === "message.updated") applyUpdatedMessage(state, set, cid, { ...event.message, conversationId: cid });
    if (event.type === "typing") set({ typingByConversation: { ...state.typingByConversation, [cid]: event.typing } });
    if (event.type === "login.updated") {
      set({
        authByExtension: {
          ...state.authByExtension,
          [ext.manifest.id]: { state: event.state, detail: event.detail },
        },
      });
      if (event.state === "logged_in") void syncExtensionConversations(ext.manifest.id, get, set);
    }
  });
  bridgeUnsubs.set(ext.manifest.id, unsub);
  return adapter;
}

async function syncExtensionConversations(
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
        // o sync não pode ressuscitar mensagens já dispensadas.
        messages[c.id] = (await adapter.listMessages(c.id))
          .map(stripAttachmentBytes)
          .filter((m) => !isHiddenMessage(hidden, c.id, m.id));
      } catch {
        messages[c.id] = [];
      }
    }
    // O preview vem da última mensagem VÍVEL da bridge — o preview que a
    // bridge declara pode referir uma mensagem apagada/escondida depois.
    const syncedConversations = conversations.map((c) => {
      const derived = previewFromMessages(messages[c.id] ?? [], hidden[c.id]);
      return derived !== undefined ? { ...c, lastPreview: derived } : c;
    });
    set((s) => ({
      conversations: [...s.conversations.filter((c) => c.providerId !== id), ...syncedConversations].sort(
        (a, b) => b.sortKey - a.sortKey,
      ),
      messages,
      extensions: s.extensions.map((e) => (e.manifest.id === id ? { ...e, enabled: true, connected: true } : e)),
    }));
  } catch {
    /* sincronização falhou: mantém estado anterior (SSE continua a tentar) */
  }
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => {
      wireSimulator(get, set);
      return {
        conversations: [],
        messages: {},
        selectedId: "",
        platformFilter: "all",
        view: "inbox",
        query: "",
        drafts: {},
        typingByConversation: {},
        scheduledByConversation: {},
        extensions: BUILTIN_MANIFESTS.map(builtinInstalled),
        extensionsOpen: false,
        authByExtension: {},
        connectingByExtension: {},
        hiddenMessageIds: {},

        selectConversation: (id) =>
          set((s) => ({
            selectedId: id,
            conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
          })),
        setPlatformFilter: (platformFilter) => set({ platformFilter }),
        setView: (view) => set({ view: normalizeView(view) }),
        setQuery: (query) => set({ query }),
        setDraft: (conversationId, text) =>
          set((s) => ({ drafts: { ...s.drafts, [conversationId]: text } })),
        setExtensionsOpen: (extensionsOpen) => set({ extensionsOpen }),

        sendMessage: async (conversationId, input) => {
          const state = get();
          const conversation = state.conversations.find((c) => c.id === conversationId);
          if (!conversation || (!input.text.trim() && !input.attachments?.length)) return;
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
              if (!get().conversations.some((c) => c.id === conversationId)) return;
            }
          }
          const optimistic: Message = {
            id: `out-${Date.now()}`,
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
            drafts: { ...s.drafts, [conversationId]: "" },
          }));

          try {
            if (conversation.providerId === SIMULATOR_PROVIDER_ID) {
              await simulatorAdapter.sendMessage(conversationId, input);
            } else {
              const adapter = bridgeAdapters.get(conversation.providerId);
              if (!adapter) throw new Error("Extensão não ligada");
              const sent = await adapter.sendMessage(conversationId, input);
              const cleanSent = stripAttachmentBytes(sent);
              set((s) => ({
                messages: {
                  ...s.messages,
                  [conversationId]: (s.messages[conversationId] ?? []).map((m) => {
                    if (m.id !== optimistic.id) return m;
                    // Bridge sem URL de volta: mantém o preview local (blob:)
                    // da mensagem otimista para a imagem não desaparecer.
                    const attachments = (cleanSent.attachments?.length ? cleanSent.attachments : m.attachments)?.map(
                      (a, i) => (a.url ? a : { ...a, url: m.attachments?.[i]?.url }),
                    );
                    return { ...cleanSent, id: m.id, atLabel: sent.atLabel || "Delivered", attachments };
                  }),
                },
              }));
            }
          } catch (err) {
            set((s) => ({
              messages: {
                ...s.messages,
                [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                  m.id === optimistic.id
                    ? {
                        ...m,
                        status: "failed",
                        atLabel: "Failed",
                        error: err instanceof Error && err.message ? err.message : "o envio falhou",
                      }
                    : m,
                ),
              },
            }));
          }
        },

        editMessage: (conversationId, messageId, text) => {
          const before = get().messages[conversationId]?.find((m) => m.id === messageId);
          if (!before) return;
          set((s) => ({
            messages: {
              ...s.messages,
              [conversationId]: (s.messages[conversationId] ?? []).map((m) =>
                m.id === messageId ? { ...m, text, edited: true } : m,
              ),
            },
          }));
          const conv = get().conversations.find((c) => c.id === conversationId);
          const adapter = conv ? bridgeAdapters.get(conv.providerId) : undefined;
          if (!adapter) return; // simulador: efeito só local
          void adapter.editMessage(messageId, text).catch(() => {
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
            (ext ? new BridgeAdapter(ext.manifest.id, ext.endpoint, ext.manifest.capabilities) : undefined);
          if (adapter) void adapter.hideMessage(conversationId, messageId);
        },

        scheduleMessage: (conversationId, draft) =>
          set((s) => ({ scheduledByConversation: { ...s.scheduledByConversation, [conversationId]: draft } })),
        clearScheduled: (conversationId) =>
          set((s) => {
            const next = { ...s.scheduledByConversation };
            delete next[conversationId];
            return { scheduledByConversation: next };
          }),
        sendScheduledNow: async (conversationId) => {
          const draft = get().scheduledByConversation[conversationId];
          if (!draft) return;
          get().clearScheduled(conversationId);
          await get().sendMessage(conversationId, { text: draft.text });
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
            return {
              extensions: s.extensions.filter((e) => e.manifest.id !== id),
              conversations: remaining,
              messages: drop(s.messages),
              drafts: drop(s.drafts),
              scheduledByConversation: drop(s.scheduledByConversation),
              typingByConversation: drop(s.typingByConversation),
              selectedId: removedIds.has(s.selectedId) ? (remaining[0]?.id ?? "") : s.selectedId,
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
          unwireBridge(id); // endpoint novo exige nova ligação
          stopBridgeProcess(id);
          set((s) => {
            const authByExtension = { ...s.authByExtension };
            delete authByExtension[id];
            return {
              authByExtension,
              extensions: s.extensions.map((e) =>
                e.manifest.id === id
                  ? { ...e, endpoint: clean, enabled: false, connected: false, error: undefined }
                  : e,
              ),
            };
          });
        },

        connectExtension: async (id) => {
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext) return;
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
                      enabled: false,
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
        },

        refreshExtensionAuth: async (id) => {
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext) return null;
          const adapter =
            bridgeAdapters.get(id) ??
            new BridgeAdapter(id, ext.endpoint, ext.manifest.capabilities);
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
          const adapter = new BridgeAdapter(id, ext.endpoint, ext.manifest.capabilities);
          const status = await adapter.submitAuthCookie(value.trim());
          set((s) => ({ authByExtension: { ...s.authByExtension, [id]: status } }));
          if (status.state === "logged_in") await get().connectExtension(id);
        },

        logoutExtension: async (id) => {
          const ext = get().extensions.find((e) => e.manifest.id === id);
          if (!ext) return;
          const adapter =
            bridgeAdapters.get(id) ??
            new BridgeAdapter(id, ext.endpoint, ext.manifest.capabilities);
          await adapter.logout().catch(() => undefined);
          unwireBridge(id);
          stopBridgeProcess(id); // sessão terminada: a bridge também pára
          set((s) => {
            const removedIds = new Set(s.conversations.filter((c) => c.providerId === id).map((c) => c.id));
            const remaining = s.conversations.filter((c) => c.providerId !== id);
            const drop = <T,>(rec: Record<string, T>) =>
              Object.fromEntries(Object.entries(rec).filter(([k]) => !removedIds.has(k)));
            return {
              authByExtension: { ...s.authByExtension, [id]: { state: "logged_out" as const } },
              conversations: remaining,
              messages: drop(s.messages),
              drafts: drop(s.drafts),
              scheduledByConversation: drop(s.scheduledByConversation),
              selectedId: removedIds.has(s.selectedId) ? (remaining[0]?.id ?? "") : s.selectedId,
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
      partialize: (s) => ({
        conversations: s.conversations,
        // Bytes transitórios (dataBase64/blob:) nunca persistem no localStorage.
        messages: Object.fromEntries(
          Object.entries(s.messages).map(([id, list]) => [id, list.map(stripAttachmentBytes)]),
        ),
        selectedId: s.selectedId,
        hiddenMessageIds: s.hiddenMessageIds,
        drafts: s.drafts,
        scheduledByConversation: s.scheduledByConversation,
        // Nada corre entre sessões: nenhuma bridge está viva ao reabrir a app.
        extensions: s.extensions.map((e) => ({ ...e, enabled: false, connected: false })),
      }),
      version: 3,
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
              list.filter((m) => !isHiddenMessage(hiddenMessageIds, cid, m.id)),
            ]),
        );
        const onlyForConversations = <T,>(rec: Record<string, T> | undefined) =>
          Object.fromEntries(Object.entries(rec ?? {}).filter(([cid]) => conversationIds.has(cid)));
        const selectedId =
          saved.selectedId && conversations.some((c) => c.id === saved.selectedId)
            ? saved.selectedId
            : (conversations.find((c) => !c.archived)?.id ?? "");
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
                }
              : e.manifest,
            // Ao reabrir a app nenhuma bridge corre: o switch reflete isso.
            enabled: false,
            connected: false,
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
        return {
          ...current,
          ...saved,
          conversations: refreshedConversations,
          messages,
          hiddenMessageIds,
          drafts: onlyForConversations(saved.drafts),
          scheduledByConversation: onlyForConversations(saved.scheduledByConversation),
          selectedId,
          platformFilter: "all",
          view: normalizeView(saved.view),
          query: "",
          extensionsOpen: false,
          extensions: savedExtensions,
        };
      },
      migrate: (persisted) => {
        // v1 → v2: bridges da Fase 2. v2 → v3: extensões da Fase 3
        // (WhatsApp/Signal/Instagram/Messenger). Em ambos os casos,
        // acrescenta as em falta sem apagar o que o utilizador configurou.
        const state = (persisted ?? {}) as { extensions?: InstalledExtension[] };
        const existing = state.extensions ?? [];
        const known = new Set(existing.map((e) => e.manifest.id));
        return {
          ...state,
          extensions: [
            ...existing,
            ...BUILTIN_MANIFESTS.filter((m) => !known.has(m.id)).map(builtinInstalled),
          ],
        } as never;
      },
    },
  ),
);
