import { invoke } from "@tauri-apps/api/core";
import { isAndroidRuntime } from "./platform";
import { isTauriRuntime, useNotificationsStore } from "./notifications";
import { useProfileStore } from "./profile";
import { useAppStore } from "./store";
import { computeAppBadgeCount } from "./appBadgeCount";

/**
 * Modo de fundo (desktop): o backend Rust decide se fechar a janela principal
 * liberta o WebView e mantém a app na bandeja. O frontend sincroniza a
 * preferência (`keepRunningInBackground`), o idioma, o estado não lido e as
 * preferências necessárias para o Rust contar/notificar mensagens com o
 * WebView destruído (listas de conversas escondidas/arquivadas e silenciadas,
 * notificações e pré-visualização).
 */

interface BackgroundPayload extends Record<string, unknown> {
  enabled: boolean;
  language: string;
  unread: number;
  notificationsEnabled: boolean;
  showPreview: boolean;
  sound: string;
  hiddenConversationIds: string[];
  mutedConversationIds: string[];
}

function buildPayload(): BackgroundPayload {
  const notifications = useNotificationsStore.getState();
  const { language } = useProfileStore.getState();
  const app = useAppStore.getState();

  const unread = computeAppBadgeCount({
    conversations: app.conversations,
    hiddenConversationIds: app.hiddenConversationIds,
    conversationArchiveOverrides: app.conversationArchiveOverrides,
    unreadConversationIds: app.unreadConversationIds,
  });

  // O Rust ignora conversas escondidas (como o wireBridge) e arquivadas (como
  // o badge); as silenciadas continuam a contar como não lidas, só não notificam.
  const ignored = new Set<string>(app.hiddenConversationIds ?? []);
  for (const conversation of app.conversations) {
    const archived =
      app.conversationArchiveOverrides?.[conversation.id] ?? conversation.archived;
    if (archived) ignored.add(conversation.id);
  }

  return {
    enabled: notifications.keepRunningInBackground,
    language,
    unread,
    notificationsEnabled: notifications.enabled,
    showPreview: notifications.showPreview,
    sound: notifications.sound,
    hiddenConversationIds: [...ignored],
    mutedConversationIds: [...(app.mutedConversationIds ?? [])],
  };
}

let queue: Promise<void> = Promise.resolve();
let lastQueuedKey = "";

export function syncBackgroundPreferences(): Promise<void> {
  // Mobile não usa bandeja; o comando existe mas é um no-op.
  if (!isTauriRuntime() || isAndroidRuntime()) return Promise.resolve();
  const payload = buildPayload();
  const key = JSON.stringify(payload);
  if (key === lastQueuedKey) return queue;
  lastQueuedKey = key;
  const run = async () => {
    try {
      await invoke("set_background_preferences", payload);
    } catch (err) {
      if (lastQueuedKey === key) lastQueuedKey = "";
      console.warn("[backgroundMode] sincronizar preferências falhou:", err);
    }
  };
  // Serializa invocações para a última preferência nunca chegar fora de ordem.
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

let initialized = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSyncSoon(): void {
  if (syncTimer !== null) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void syncBackgroundPreferences();
  }, 120);
}

/** Chamado uma vez no arranque (main.tsx), antes do primeiro render. */
export function initBackgroundMode(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  void syncBackgroundPreferences();
  useNotificationsStore.subscribe((state, prev) => {
    if (
      state.keepRunningInBackground !== prev.keepRunningInBackground ||
      state.enabled !== prev.enabled ||
      state.showPreview !== prev.showPreview ||
      state.sound !== prev.sound
    ) {
      void syncBackgroundPreferences();
    }
  });
  useProfileStore.subscribe((state, prev) => {
    if (state.language !== prev.language) void syncBackgroundPreferences();
  });
  useAppStore.subscribe((state, prev) => {
    if (
      state.conversations !== prev.conversations ||
      state.hiddenConversationIds !== prev.hiddenConversationIds ||
      state.conversationArchiveOverrides !== prev.conversationArchiveOverrides ||
      state.mutedConversationIds !== prev.mutedConversationIds ||
      state.unreadConversationIds !== prev.unreadConversationIds
    ) {
      scheduleSyncSoon();
    }
  });
}
