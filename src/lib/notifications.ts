import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "sonner";
import { useProfileStore } from "./profile";
import { notificationDeduper } from "./notificationDedupe";

/** Sons personalizados Strawberry disponíveis (ficheiros .opus em public/). */
export const CUSTOM_SOUNDS = [1, 2, 3, 4] as const;

/** Seleção única de som: silencioso, som clássico do SO ou um som Strawberry. */
export const NOTIFICATION_SOUNDS = [
  "none",
  "system",
  "strawberry-1",
  "strawberry-2",
  "strawberry-3",
  "strawberry-4",
] as const;
export type NotificationSound = (typeof NOTIFICATION_SOUNDS)[number];

/** Nome próprio de cada som personalizado (1–4), usado na tab de definições. */
export const CUSTOM_SOUND_NAMES: Record<number, string> = {
  1: "Strawberry",
  2: "Thorns",
  3: "Discoberry",
  4: "Aetherberry",
};

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Deteta Windows na WebView sem depender do plugin `@tauri-apps/plugin-os`. */
function isWindowsRuntime(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  return uaData?.platform === "Windows" || /Windows NT/i.test(navigator.userAgent);
}

interface NotificationsState {
  enabled: boolean;
  osEnabled: boolean;
  /** Fechar a janela esconde para a bandeja e mantém a app a correr (desktop). */
  keepRunningInBackground: boolean;
  showPreview: boolean;
  badgeEnabled: boolean;
  sound: NotificationSound;
  setEnabled: (v: boolean) => void;
  setOsEnabled: (v: boolean) => void;
  setKeepRunningInBackground: (v: boolean) => void;
  setShowPreview: (v: boolean) => void;
  setBadgeEnabled: (v: boolean) => void;
  setSound: (v: NotificationSound) => void;
}

function isCustomSoundNumber(n: unknown): n is (typeof CUSTOM_SOUNDS)[number] {
  return typeof n === "number" && (CUSTOM_SOUNDS as readonly number[]).includes(n);
}

/** Migra modelos anteriores (`customSounds` + `customSound`, ou `sound` legado). */
function migrateSound(s: Record<string, unknown>): NotificationSound {
  if (typeof s.sound === "string" && (NOTIFICATION_SOUNDS as readonly string[]).includes(s.sound)) {
    return s.sound as NotificationSound;
  }
  if (typeof s.customSounds === "boolean") {
    if (!s.customSounds) return "system";
    return isCustomSoundNumber(s.customSound) ? `strawberry-${s.customSound}` : "strawberry-1";
  }
  if (typeof s.sound === "string" && s.sound.startsWith("strawberry-")) {
    const n = Number(s.sound.slice(-1));
    if (isCustomSoundNumber(n)) return `strawberry-${n}`;
  }
  return "strawberry-1";
}

export const useNotificationsStore = create<NotificationsState>()(
  persist(
    (set) => ({
      enabled: true,
      osEnabled: false,
      keepRunningInBackground: true,
      showPreview: true,
      badgeEnabled: true,
      sound: "strawberry-1",
      setEnabled: (enabled) => set({ enabled }),
      setOsEnabled: (osEnabled) => set({ osEnabled }),
      setKeepRunningInBackground: (keepRunningInBackground) => set({ keepRunningInBackground }),
      setShowPreview: (showPreview) => set({ showPreview }),
      setBadgeEnabled: (badgeEnabled) => set({ badgeEnabled }),
      setSound: (sound) => set({ sound }),
    }),
    {
      name: "strawberry-notifications-v1",
      version: 3,
      // No Windows "system" é silencioso (o plugin silencia o toast sem `sound`),
      // por isso instalações que nunca mudaram o som passam a ouvir Strawberry.
      migrate: (persisted, version) => {
        const s = (persisted ?? {}) as Record<string, unknown>;
        return version < 2 && s.sound === "system" ? { ...s, sound: "strawberry-1" } : s;
      },
      partialize: ({
        enabled,
        osEnabled,
        keepRunningInBackground,
        showPreview,
        badgeEnabled,
        sound,
      }) => ({
        enabled,
        osEnabled,
        keepRunningInBackground,
        showPreview,
        badgeEnabled,
        sound,
      }),
      merge: (persisted, current) => {
        const s = (persisted ?? {}) as Record<string, unknown>;
        return {
          ...current,
          enabled: typeof s.enabled === "boolean" ? s.enabled : current.enabled,
          osEnabled: typeof s.osEnabled === "boolean" ? s.osEnabled : current.osEnabled,
          keepRunningInBackground:
            typeof s.keepRunningInBackground === "boolean"
              ? s.keepRunningInBackground
              : current.keepRunningInBackground,
          showPreview: typeof s.showPreview === "boolean" ? s.showPreview : current.showPreview,
          badgeEnabled: typeof s.badgeEnabled === "boolean" ? s.badgeEnabled : current.badgeEnabled,
          sound: migrateSound(s),
        };
      },
    },
  ),
);

// --- Foco da janela -------------------------------------------------------
// No browser os eventos DOM bastam; no Tauri o WebView2 pode continuar a
// dizer `visible`/`hasFocus` com a janela minimizada (sem blur nem
// visibilitychange no DOM), pelo que aí o estado nativo da janela é que
// manda (foco + minimizada) — sem isto, uma mensagem na conversa aberta era
// silenciada mesmo minimizada, como se estivesse a vê-la.
let focusTrackingInit = false;
let windowFocused = true;
/** Incrementa a cada mudança de foco: invalida leituras nativas já ultrapassadas. */
let focusSeq = 0;
function setWindowFocused(v: boolean): void {
  focusSeq++;
  windowFocused = v;
}
async function initTauriFocusTracking(): Promise<void> {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    const syncNative = async () => {
      const seq = focusSeq;
      try {
        const [focused, minimized] = await Promise.all([w.isFocused(), w.isMinimized()]);
        if (seq === focusSeq) windowFocused = focused && !minimized;
      } catch { /* sem estado nativo: fica o rastreio DOM */ }
    };
    void syncNative();
    await w.onFocusChanged(({ payload }) => {
      setWindowFocused(payload);
      // O payload pode chegar antes de o SO concluir um restauro a partir de
      // minimizada: confirmar com o estado nativo atual.
      if (payload) void syncNative();
    });
    // Minimizar/restaurar também passa por um resize nativo; cobrir o caso
    // em que a mudança de foco não é emitida (ex.: minimizada no macOS).
    await w.onResized(() => { void syncNative(); });
  } catch { /* sem janela nativa: fica o rastreio DOM */ }
}
function initFocusTracking(): void {
  if (focusTrackingInit || typeof window === "undefined") return;
  focusTrackingInit = true;
  windowFocused = document.hasFocus();
  window.addEventListener("focus", () => setWindowFocused(true));
  window.addEventListener("blur", () => setWindowFocused(false));
  document.addEventListener("visibilitychange", () => {
    setWindowFocused(document.visibilityState === "visible" && document.hasFocus());
  });
  if (isTauriRuntime()) void initTauriFocusTracking();
}
initFocusTracking();
export function isWindowFocused(): boolean {
  initFocusTracking();
  return windowFocused && document.visibilityState === "visible";
}

// --- Sons Strawberry (.opus original; .mp3 só como fallback) ---------------
const audioPool = new Map<number, HTMLAudioElement>();
let lastPlayedAt = 0;
function getAudio(n: number): HTMLAudioElement | undefined {
  if (typeof window === "undefined") return undefined;
  let a = audioPool.get(n);
  if (!a) {
    // Nem todas as WebViews aceitam Ogg Opus (ex.: WKWebView/Safari antigos);
    // onde não aceitam, usa a cópia .mp3 gerada dos mesmos ficheiros.
    const probe = document.createElement("audio");
    const opusOk =
      probe.canPlayType('audio/ogg; codecs="opus"') !== "" || probe.canPlayType("audio/opus") !== "";
    a = new Audio(opusOk ? `/Strawberry_notification_${n}.opus` : `/Strawberry_notification_${n}.mp3`);
    a.preload = "auto";
    if (opusOk) {
      a.addEventListener(
        "error",
        () => {
          if (a) {
            a.src = `/Strawberry_notification_${n}.mp3`;
            a.load();
          }
        },
        { once: true },
      );
    }
    audioPool.set(n, a);
  }
  return a;
}
function unlockAudio(): void {
  audioPool.forEach((a) => { try { a.load(); } catch { /* noop */ } });
}
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", unlockAudio, { once: true });
  window.addEventListener("keydown", unlockAudio, { once: true });
}
export function playStrawberrySound(n: number, opts?: { force?: boolean }): void {
  const a = getAudio(n);
  if (!a) return;
  const now = Date.now();
  if (!opts?.force) {
    if (now - lastPlayedAt < 1000) return;
    if (!a.paused) return;
  }
  lastPlayedAt = now;
  try {
    a.currentTime = 0;
    void a.play().catch(() => undefined);
  } catch { /* autoplay bloqueado: próximo gesto desbloqueia */ }
}
function playConfiguredSound(): void {
  const { sound } = useNotificationsStore.getState();
  // "none" é silencioso em todo o lado; "system" fica a cargo do SO (na
  // webview focada não há como tocar o som clássico — silencioso).
  if (sound.startsWith("strawberry-")) playStrawberrySound(Number(sound.slice(-1)));
}
export function previewCustomSound(n: number): void {
  playStrawberrySound(n, { force: true });
}

// --- Notificações do SO (Tauri; Web Notifications no browser) ---------------
export function supportsOsNotifications(): boolean {
  if (isTauriRuntime()) return true;
  return typeof window !== "undefined" && "Notification" in window;
}

/** Sonner renders toasts in a portal above dialogs; clicks there must not dismiss them. */
export function isNotificationToastTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("[data-sonner-toaster], [data-react-aria-top-layer]"));
}

let tauriPermissionDenied = false;

export async function getOsPermission(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted } = await import("@tauri-apps/plugin-notification");
      return await isPermissionGranted();
    } catch { return false; }
  }
  return supportsOsNotifications() && Notification.permission === "granted";
}
/** Estado da permissão para mostrar a dica de bloqueio nas definições. */
export async function getOsPermissionStatus(): Promise<"granted" | "denied" | "prompt"> {
  if (!supportsOsNotifications()) return "prompt";
  if (isTauriRuntime()) {
    return (await getOsPermission()) ? "granted" : tauriPermissionDenied ? "denied" : "prompt";
  }
  return Notification.permission === "default" ? "prompt" : Notification.permission;
}
export async function requestOsPermission(): Promise<"granted" | "denied"> {
  if (isTauriRuntime()) {
    try {
      const { requestPermission } = await import("@tauri-apps/plugin-notification");
      const result = (await requestPermission()) === "granted" ? "granted" : "denied";
      tauriPermissionDenied = result === "denied";
      return result;
    } catch { return "denied"; }
  }
  if (!supportsOsNotifications()) return "denied";
  try {
    return (await Notification.requestPermission()) === "granted" ? "granted" : "denied";
  } catch { return "denied"; }
}
// Mapa id→conversa das notificações do SO (espelho do mapa Rust no modo de
// fundo, com o mesmo limite de 512): clicar uma notificação antiga abre a
// conversa dela, não a última notificada. O `extra.conversationId` vai no
// payload da notificação; o mapa é o fallback quando ele não vem no clique.
const MAX_OS_NOTIFICATION_CONVERSATIONS = 512;
const osNotificationConversations = new Map<number, string>();
let nextOsNotificationId = 1;
let browserNotificationOpenHandler: ((conversationId: string) => void) | null = null;

function rememberOsNotificationConversation(id: number, conversationId: string): void {
  osNotificationConversations.delete(id);
  osNotificationConversations.set(id, conversationId);
  while (osNotificationConversations.size > MAX_OS_NOTIFICATION_CONVERSATIONS) {
    const oldest = osNotificationConversations.keys().next().value;
    if (oldest === undefined) break;
    osNotificationConversations.delete(oldest);
  }
}

function takeOsNotificationConversation(id: number): string | undefined {
  const conversationId = osNotificationConversations.get(id);
  if (conversationId !== undefined) osNotificationConversations.delete(id);
  return conversationId;
}

// Sem `sound` o toast é silencioso no Windows (o plugin omite <audio>), o que
// evita ding duplicado com o mp3. Só "system" pede o som do SO: no Windows,
// "IM" mapeia para ms-winsoundevent:Notification.IM em tauri-winrt-notification.
async function sendOsNotification(
  title: string,
  body: string,
  opts?: { silent?: boolean; conversationId?: string },
): Promise<boolean> {
  const sound = useNotificationsStore.getState().sound;
  const silent = opts?.silent ?? sound === "none";
  if (!(await getOsPermission())) return false;
  if (isTauriRuntime()) {
    try {
      const { sendNotification } = await import("@tauri-apps/plugin-notification");
      const osSound = !silent && sound === "system" && isWindowsRuntime() ? { sound: "IM" } : {};
      const conversationId = opts?.conversationId;
      const notificationId = conversationId ? nextOsNotificationId++ : undefined;
      if (notificationId !== undefined && conversationId) {
        rememberOsNotificationConversation(notificationId, conversationId);
      }
      sendNotification({
        title,
        body,
        ...(notificationId !== undefined ? { id: notificationId } : {}),
        ...(conversationId ? { extra: { conversationId } } : {}),
        ...(silent ? { silent: true } : {}),
        ...osSound,
      });
      return true;
    } catch { return false; }
  }
  try {
    const n = new Notification(title, { body, ...(silent ? { silent: true } : {}) });
    const conversationId = opts?.conversationId;
    n.onclick = () => {
      window.focus();
      if (conversationId) browserNotificationOpenHandler?.(conversationId);
      n.close();
    };
    return true;
  } catch { return false; }
}

let lastNotifiedConversationId = "";
export function getLastNotifiedConversationId(): string { return lastNotifiedConversationId; }

export async function testNotification(title = "Strawberry", body = "Notificação de teste"): Promise<void> {
  // Teste dá sempre feedback na app e exercita também o canal do SO (pede
  // permissão se necessário), independentemente do interruptor que controla
  // as notificações automáticas de mensagens novas.
  showToast(title, body);
  if (!(await getOsPermission())) await requestOsPermission();
  await sendOsNotification(title, body, { silent: useNotificationsStore.getState().sound === "none" });
  playConfiguredSound();
}

let clicksInitialized = false;
export function initOsNotificationClicks(onOpen: (conversationId: string) => void): void {
  // No browser quem recebe o clique é o `onclick` de cada Notification
  // (com a conversa dela); no Tauri é o `onAction` do plugin abaixo — que
  // em background também é recebido pelo handler Rust (sem WebView não
  // chega aqui: o Rust guarda a conversa como pendente ao recriar).
  browserNotificationOpenHandler = onOpen;
  if (clicksInitialized || !isTauriRuntime()) return;
  clicksInitialized = true;
  void (async () => {
    try {
      const { onAction } = await import("@tauri-apps/plugin-notification");
      await onAction((event) => {
        const notification = event.notification;
        const mapped = notification?.id !== undefined
          ? takeOsNotificationConversation(notification.id)
          : undefined;
        const extraId = notification?.extra?.conversationId;
        const conversationId =
          (typeof extraId === "string" && extraId ? extraId : undefined) ??
          mapped ??
          // Legado: toast mostrado antes desta correção, sem id/extra — só
          // nessas não é possível saber qual foi a clicada.
          lastNotifiedConversationId;
        if (conversationId) onOpen(conversationId);
      });
    } catch { /* sem plugin: cliques ignorados */ }
  })();
}

// --- Regra principal (chamada pela store em mensagens novas) ----------------
export interface NotifyOptions {
  conversationId: string;
  /** Id da mensagem: impede notificar duas vezes o mesmo evento reemitido. */
  messageId?: string;
  /** Timestamp epoch-ms da mensagem: assinatura estável entre reemissões. */
  messageTs?: number;
  title: string;
  preview: string;
  muted: boolean;
  isActive: boolean;
  onOpen?: () => void;
}
function showToast(
  title: string,
  body: string,
  onOpen?: () => void,
  toastId?: string,
): void {
  const lang = useProfileStore.getState().language;
  toast(title, {
    ...(toastId ? { id: toastId } : {}),
    description: body,
    ...(onOpen ? { duration: 9000 } : {}),
    // preventDefault: sem isto o Sonner fecha o popup ao clicar na ação.
    action: onOpen
      ? {
          label: lang === "en" ? "Open chat" : "Abrir chat",
          onClick: (e) => {
            e.preventDefault();
            onOpen();
          },
        }
      : undefined,
  });
}

export function notifyNewMessage(opts: NotifyOptions): void {
  const { enabled, osEnabled, showPreview } = useNotificationsStore.getState();
  if (!enabled || opts.muted) return;
  // A bridge pode reemitir o mesmo `message.created` (reconexão, replay do
  // signal-cli, sync que repõe a mensagem, id que muda ao resolver o
  // contacto): o mesmo evento nunca pode encher o centro de notificações.
  if (!notificationDeduper.shouldNotify(opts)) return;
  const toastId = opts.messageId
    ? `strawberry-msg:${opts.conversationId}:${opts.messageId}`
    : undefined;
  lastNotifiedConversationId = opts.conversationId;
  const lang = useProfileStore.getState().language;
  const body = !showPreview
    ? lang === "en"
      ? "New message"
      : "Nova mensagem"
    : opts.preview.length > 120
      ? `${opts.preview.slice(0, 117)}…`
      : opts.preview;
  const focused = isWindowFocused();
  if (opts.isActive && focused) return; // conversa aberta e janela focada: silêncio
  if (focused) {
    showToast(opts.title, body, opts.onOpen, toastId);
    playConfiguredSound();
    return;
  }
  if (osEnabled) {
    void sendOsNotification(opts.title, body, { conversationId: opts.conversationId }).then((ok) => {
      if (!ok) showToast(opts.title, body, opts.onOpen, toastId);
      playConfiguredSound();
    });
  } else {
    showToast(opts.title, body, opts.onOpen, toastId);
    playConfiguredSound();
  }
}
