import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Dialog, Popover } from "radix-ui";
import {
  ArrowDown,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Info,
  Lock,
  Menu,
  Mic,
  MoveRight,
  PanelLeftOpen,
  Paperclip,
  Pencil,
  Phone,
  Reply,
  Search,
  Send,
  Settings,
  Smile,
  SmilePlus,
  Sparkles,
  Trash2,
  User,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { PLATFORMS, type AttachmentRef, type Message } from "../../lib/providers/types";
import { useProfileStore } from "../../lib/profile";
import { useAppStore } from "../../lib/store";
import { Avatar } from "../ui/Avatar";
import { Button, IconButton } from "../ui/Button";
import { FocusVapor } from "../ui/FocusVapor";
import { Keycap } from "../ui/Keycap";
import { MessageToolbar, type ToolbarAction } from "../ui/MessageToolbar";
import { ReplyHeader } from "../ui/ReplyHeader";
import { Switch } from "../ui/Switch";
import { Tooltip } from "../ui/Tooltip";

// Referência estável: um `[]` novo por snapshot faz o useSyncExternalStore
// entrar em loop quando não há conversa selecionada (ou sem mensagens).
const EMPTY_MESSAGES: Message[] = [];

const EMOJIS = [
  "😀", "😂", "🥰", "😍", "😊", "🙌", "👍",
  "👏", "🙏", "❤️", "🔥", "✨", "🎉", "💯",
  "👀", "😅", "🤝", "✅", "📎", "🍓", "☕",
];

/** A origem da mensagem já está no cabeçalho da conversa: o meta só mostra
 *  a hora/estado, sem repetir "· WhatsApp" (ou outra plataforma). */
function messageMetaLabel(atLabel: string, platformName: string) {
  const suffix = ` · ${platformName}`;
  const label = atLabel.endsWith(suffix) ? atLabel.slice(0, -suffix.length) : atLabel;
  // Mensagens falhadas antigas traziam "Failed · Retry" no label e o botão
  // Retry era renderizado à parte — não duplicar.
  const noRetry = label.endsWith(" · Retry") ? label.slice(0, -" · Retry".length) : label;
  // O estado (enviada/entregue/lida) lê-se pelo ícone com tooltip — sem palavra.
  return noRetry.replace(/\s+·\s+(Delivered|Seen|Read|Sent|Received)$/i, "");
}

function isImageAttachment(a: AttachmentRef) {
  return a.kind === "image" || !!a.mimeType?.startsWith("image/");
}

function isAudioAttachment(a: AttachmentRef) {
  return a.kind === "audio" || a.kind === "voice" || !!a.mimeType?.startsWith("audio/");
}

const RECEIVED_BUBBLE_SHADOW =
  "0 1px 0 var(--glass-highlight),0 6px 18px color-mix(in srgb,#4a1f2a 5%,transparent)";

/** Duração do clarão de vapor ao chegar mensagem com o utilizador subido
 *  (sincronizada com a animação CSS `.incoming-vapor--visible`). */
const INCOMING_VAPOR_MS = 2000;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

interface PendingAttachment {
  id: string;
  name: string;
  meta: string;
  kind?: "image" | "audio" | "voice" | "file";
  mimeType?: string;
  durationMs?: number;
  sizeBytes?: number;
  width?: number;
  height?: number;
  dataBase64?: string;
  previewUrl?: string;
  error?: string;
}

type LightboxImage = { url: string; name: string; meta: string; caption?: string };

function formatFileMeta(mimeType: string, sizeBytes: number) {
  const kind = mimeType.split("/").pop()?.toUpperCase() || "FILE";
  return `${kind} · ${sizeBytes >= 1024 * 1024 ? `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`}`;
}

function bufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Duração de um ficheiro de áudio local (metadados do browser); undefined
 *  se demorar/falhar — a duração é um extra, nunca bloqueia o anexo. */
function audioDurationMs(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement("audio");
    const finish = (v: number | undefined) => resolve(v);
    const timer = window.setTimeout(() => finish(undefined), 3000);
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : undefined);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };
    el.src = url;
  });
}

async function pendingFromFile(file: File, tr: (key: TranslationKey) => string): Promise<PendingAttachment> {
  const isImage = file.type.startsWith("image/");
  const isAudio = file.type.startsWith("audio/");
  const base: PendingAttachment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name || tr("chat.pastedImage"),
    meta: formatFileMeta(file.type, file.size),
    kind: isImage ? "image" : isAudio ? "audio" : "file",
    mimeType: file.type || undefined,
    sizeBytes: file.size,
    // Preview local (imagem ou player de áudio otimista) na bolha antes da
    // bridge devolver a sua URL; forWire() retira blob: antes do envio.
    previewUrl: isImage || isAudio ? URL.createObjectURL(file) : undefined,
  };
  if (file.size > MAX_IMAGE_BYTES) {
    return { ...base, error: tr("chat.imageTooLarge") };
  }
  try {
    const [dataBase64, dims, durationMs] = await Promise.all([
      file.arrayBuffer().then(bufferToBase64),
      typeof createImageBitmap === "function"
        ? createImageBitmap(file).then((b) => ({ width: b.width, height: b.height })).catch(() => null)
        : Promise.resolve(null),
      isAudio && base.previewUrl ? audioDurationMs(base.previewUrl) : Promise.resolve(undefined),
    ]);
    return { ...base, dataBase64, width: dims?.width, height: dims?.height, durationMs };
  } catch {
    return { ...base, error: tr("chat.fileUnreadable") };
  }
}

/** Imagem dentro da bolha: caixa com proporção reservada (sem saltos de
 *  layout), shimmer enquanto carrega, placeholder na mesma caixa se faltar
 *  a preview, clique abre o lightbox. */
function BubbleImage({
  attachment,
  caption,
  onOpen,
}: {
  attachment: AttachmentRef;
  caption?: string;
  onOpen: (image: LightboxImage) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const { t } = useI18n();
  const url = attachment.url ?? "";
  const aspectRatio =
    attachment.width && attachment.height ? `${attachment.width}/${attachment.height}` : "4/3";
  // Largura definida (não w-full): a bolha é shrink-to-fit e, sem texto a
  // dar-lhe largura, uma caixa w-full com img absoluta colapsava para ~0.
  const boxWidth = "w-[min(320px,62vw)] max-w-full";

  // Sem URL (bytes perdidos ao persistir) ou preview que falhou: a bolha
  // mantém a caixa/aspeto da imagem como se tivesse enviado — nunca colapsa
  // para um chip de texto.
  const placeholder = (showRetry: boolean) => (
    <span
      className={`relative block ${boxWidth} overflow-hidden rounded-[12px] bg-inset`}
      style={{ aspectRatio }}
      role="img"
      aria-label={t("chat.imageAria", { name: attachment.name })}
    >
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center">
        <ImageIcon className="size-5 text-ink-muted" aria-hidden />
        <span className="max-w-full truncate text-[11px] font-medium text-ink-secondary">
          {attachment.name}
        </span>
        {showRetry && (
          <button
            type="button"
            className="focus-aura text-[11px] font-semibold text-ink-secondary underline"
            aria-label={t("chat.retryImageAria", { name: attachment.name })}
            onClick={() => {
              setFailed(false);
              setLoaded(false);
              setRetryNonce((n) => n + 1);
            }}
          >
            {t("chat.tryAgain")}
          </button>
        )}
      </span>
    </span>
  );

  if (!url) return placeholder(false);
  if (failed) return placeholder(true);

  return (
    <button
      type="button"
      aria-label={t("chat.openImageAria", { name: attachment.name })}
      className={`focus-aura group relative block ${boxWidth} cursor-zoom-in overflow-hidden rounded-[12px] bg-inset outline-none`}
      style={{ aspectRatio }}
      onClick={() => onOpen({ url, name: attachment.name, meta: attachment.meta, caption })}
    >
      <img
        key={retryNonce}
        src={url}
        alt={attachment.name}
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={cn(
          "absolute inset-0 size-full object-cover transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0",
        )}
      />
      {!loaded && (
        <span className="absolute inset-0 flex animate-pulse items-center justify-center" aria-hidden>
          <ImageIcon className="size-5 text-ink-muted" />
        </span>
      )}
    </button>
  );
}

export function ConversationView({
  onOpenMobile,
  showExpandSidebar = false,
  onExpandSidebar,
  onOpenSettings,
}: {
  onOpenMobile?: () => void;
  showExpandSidebar?: boolean;
  onExpandSidebar?: () => void;
  onOpenSettings?: () => void;
}) {
  const { t } = useI18n();
  const setExtensionsOpen = useAppStore((s) => s.setExtensionsOpen);
  const conversation = useAppStore((s) => s.conversations.find((c) => c.id === s.selectedId));
  // O manifesto da extensão é a fonte atual das capacidades: o snapshot em
  // `conversation.capabilities` pode vir persistido de uma versão antiga.
  const extensionCaps = useAppStore((s) =>
    conversation
      ? s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.capabilities
      : undefined,
  );
  const messages = useAppStore((s) => (conversation ? (s.messages[conversation.id] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES));
  // Só a ÚLTIMA mensagem enviada mostra o estado (sent/delivered/seen);
  // as restantes mostram só a hora, como no Signal/WhatsApp.
  const lastOutgoingId =
    [...messages].reverse().find((m) => m.side === "out" && !m.deleted && m.text !== "[mensagem apagada]")?.id ?? null;
  // Nome local para "eu": o nome definido em Settings > Profile (o mesmo da
  // sidebar) ou, sem nome definido, o pronome localizado. Nas citações de
  // mensagens minhas mostramos isto em vez do nome do perfil do provider.
  const profileName = useProfileStore((s) => s.name);
  const selfLabel =
    profileName?.trim() && !["You", "Você", "Eu"].includes(profileName.trim()) ? profileName.trim() : t("chat.you");
  const draft = useAppStore((s) => (conversation ? (s.drafts[conversation.id] ?? "") : ""));
  const scheduled = useAppStore((s) => (conversation ? s.scheduledByConversation[conversation.id] : undefined));
  const typing = useAppStore((s) => (conversation ? !!s.typingByConversation[conversation.id] : false));
  const setDraft = useAppStore((s) => s.setDraft);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const editMessage = useAppStore((s) => s.editMessage);
  const reactToMessage = useAppStore((s) => s.reactToMessage);
  const deleteMessage = useAppStore((s) => s.deleteMessage);
  const deleteMessageRemote = useAppStore((s) => s.deleteMessageRemote);
  const scheduleMessage = useAppStore((s) => s.scheduleMessage);
  const clearScheduled = useAppStore((s) => s.clearScheduled);
  const sendScheduledNow = useAppStore((s) => s.sendScheduledNow);
  const dismissCatchUp = useAppStore((s) => s.dismissCatchUp);

  const reduceMotion = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [contactOpen, setContactOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null);
  const dragCounterRef = useRef(0);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;

  // Object URLs de preview só vivem enquanto o composer as referencia.
  useEffect(
    () => () => {
      for (const a of attachmentsRef.current) if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    },
    [],
  );

  // Utilizador subido na conversa (longe do fundo) + mensagens de entrada
  // por ler em baixo: alimentam o botão de salto e o vapor no fundo do
  // viewport. A distância ao fundo usa histerese para não piscar durante
  // scrolls suaves: afasta >160px, só volta ao fundo abaixo de 48px.
  // O vapor é só um clarão de alerta à chegada (banda sólida que aparece e
  // some em ~2s); o indicador persistente de não lidas é o selo do botão.
  const [scrolledAway, setScrolledAway] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const [incomingFlash, setIncomingFlash] = useState(false);
  const incomingFlashTimerRef = useRef<number | undefined>(undefined);
  const scrolledAwayRef = useRef(false);
  const conversationId = conversation?.id;

  useEffect(() => {
    // Nova conversa/mount: começa no fundo, sem pendentes.
    scrolledAwayRef.current = false;
    setScrolledAway(false);
    setUnreadBelow(0);
    window.clearTimeout(incomingFlashTimerRef.current);
    setIncomingFlash(false);
    const el = scrollRef.current;
    if (!el) return;
    const updateAwayFromBottom = () => {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (scrolledAwayRef.current) {
        if (distanceFromBottom < 48) {
          scrolledAwayRef.current = false;
          setScrolledAway(false);
          setUnreadBelow(0);
          window.clearTimeout(incomingFlashTimerRef.current);
          setIncomingFlash(false);
        }
      } else if (distanceFromBottom > 160) {
        scrolledAwayRef.current = true;
        setScrolledAway(true);
      }
    };
    el.addEventListener("scroll", updateAwayFromBottom, { passive: true });
    return () => {
      el.removeEventListener("scroll", updateAwayFromBottom);
      window.clearTimeout(incomingFlashTimerRef.current);
    };
  }, [conversationId]);

  // Só faz auto-scroll quando chegam novas mensagens (ou no mount): reações,
  // edições e eliminações não devem puxar o utilizador para o fundo.
  // Subido na conversa (>160px do fundo), nenhuma mensagem nova força o
  // salto — nem as próprias ("out") que o utilizador acabou de enviar: o
  // botão de salto já aparece por estar afastado, e as de entrada disparam
  // um clarão breve de vapor no fundo do viewport (só alerta visual; o
  // estado persistente vive no selo do botão).
  const prevMessageCountRef = useRef<number | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const prev = prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;
    if (prev === null || messages.length > prev) {
      const newIncomingCount =
        prev === null ? 0 : messages.slice(prev).filter((m) => m.side === "in").length;
      if (scrolledAwayRef.current) {
        // Nunca arrasta o utilizador para baixo: as de entrada contam para o
        // selo/vapor; as próprias apenas ficam por ler em baixo (o botão já
        // está visível por estar afastado do fundo).
        if (newIncomingCount > 0) {
          setUnreadBelow((count) => count + newIncomingCount);
          // Clarão único de ~2s (reinicia se chegarem mais): aparece com a
          // mensagem e some pouco depois, mesmo com não lidas por abrir.
          window.clearTimeout(incomingFlashTimerRef.current);
          setIncomingFlash(true);
          incomingFlashTimerRef.current = window.setTimeout(() => setIncomingFlash(false), INCOMING_VAPOR_MS);
        }
        return;
      }
      el.scrollTo({ top: el.scrollHeight, behavior: prev === null || reduceMotion ? "auto" : "smooth" });
    }
  }, [messages, reduceMotion]);

  if (!conversation) {
    return (
      <main className="flex flex-1 items-center justify-center bg-canvas p-8 text-center">
        <div className="flex flex-col items-center">
          <p className="font-display text-2xl">{t("chat.emptyTitle")}</p>
          <p className="mt-2 text-sm text-ink-muted">{t("chat.emptyHint")}</p>
          <Button
            variant="secondary"
            size="sm"
            data-settings-trigger
            className="mt-4 gap-1.5 md:hidden"
            onClick={() => (onOpenSettings ? onOpenSettings() : setExtensionsOpen(true))}
          >
            <Settings className="size-4" aria-hidden />
            {t("sidebar.settings")}
          </Button>
        </div>
      </main>
    );
  }

  const caps = extensionCaps ?? conversation.capabilities;
  const platformColor = PLATFORMS[conversation.platformId]?.color ?? "#FF2D55";
  const platformLabel = PLATFORMS[conversation.platformId]?.name ?? conversation.platformName;
  const replyTarget = messages.find((m) => m.id === replyToId) ?? null;
  const editingTarget = messages.find((m) => m.id === editingId) ?? null;
  const hasPendingError = attachments.some((a) => a.error);
  const canSend = !hasPendingError && (draft.trim().length > 0 || attachments.length > 0);

  function focusComposer() {
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  // Salto para o fundo: o "no fundo" (e a limpeza dos pendentes) confirma-se
  // no listener de scroll ao chegar perto do fundo; aqui limpa-se já a
  // contagem para o vapor não ficar atrás durante o salto.
  function jumpToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    setUnreadBelow(0);
    el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
  }

  function startReply(id: string) {
    setEditingId(null);
    setReplyToId(id);
    focusComposer();
  }

  function startEdit(id: string, text: string) {
    setReplyToId(null);
    setEditingId(id);
    setDraft(conversation!.id, text);
    focusComposer();
  }

  function clearContext() {
    if (editingId) setDraft(conversation!.id, "");
    setEditingId(null);
    setReplyToId(null);
  }

  async function handleSend() {
    if (!canSend) return;
    if (editingId) {
      editMessage(conversation!.id, editingId, draft.trim());
      setEditingId(null);
      setDraft(conversation!.id, "");
      return;
    }
    const text = draft.trim();
    await sendMessage(conversation!.id, {
      text,
      replyTo: replyTarget ? { id: replyTarget.id, author: replyTarget.side === "in" ? replyTarget.authorName : selfLabel, text: replyTarget.text } : undefined,
      attachments: attachments.length
        ? attachments.map(({ id: _pendingId, previewUrl, error: _err, ...rest }) => ({
            ...rest,
            ...(previewUrl ? { url: previewUrl } : {}),
          }))
        : undefined,
    });
    setReplyToId(null);
    // Revoga previews que já não estão referenciados por nenhuma mensagem
    // (a bridge devolveu url própria, ou o envio falhou sem bolha otimista);
    // os que a bolha ainda usa ficam vivos para o Retry.
    const liveUrls = new Set(
      (useAppStore.getState().messages[conversation!.id] ?? []).flatMap((m) =>
        (m.attachments ?? []).map((a) => a.url).filter(Boolean),
      ),
    );
    for (const a of attachments) {
      if (a.previewUrl && !liveUrls.has(a.previewUrl)) URL.revokeObjectURL(a.previewUrl);
    }
    setAttachments([]);
    clearScheduled(conversation!.id);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  function handleSchedule() {
    const text = draft.trim() || t("chat.scheduledFallback");
    scheduleMessage(conversation!.id, { atLabel: t("chat.scheduledAtLabel"), text });
    if (!draft.trim()) setDraft(conversation!.id, text);
    toast(t("chat.messageScheduled"), { description: `${conversation!.title} · ${t("chat.scheduledAtLabel")}` });
  }

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    const value = draft;
    const focused = !!el && document.activeElement === el;
    const start = focused ? (el!.selectionStart ?? value.length) : value.length;
    const end = focused ? (el!.selectionEnd ?? value.length) : value.length;
    const next = value.slice(0, start) + emoji + value.slice(end);
    setDraft(conversation!.id, next);
    setEmojiOpen(false);
    window.requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (!node) return;
      node.focus();
      const caret = start + emoji.length;
      node.setSelectionRange(caret, caret);
    });
  }

  function mediaGate(): boolean {
    if (caps.includes("media")) return true;
    toast(t("chat.attachments"), {
      description: t("chat.attachmentsGateDesc"),
    });
    return false;
  }

  /** Picker, arrastar-e-largar e colar convergem aqui: viram chips pendentes
   *  acima do input — nada é enviado até premir Send. */
  async function addFiles(input: Iterable<File>) {
    if (!mediaGate()) return;
    const files = [...input];
    // Imagens e áudio são suportados como anexos (Bridge v1.2: kind
    // image/audio); outros tipos continuam fora.
    const accepted = files.filter((f) => f.type.startsWith("image/") || f.type.startsWith("audio/"));
    if (accepted.length < files.length) {
      toast(t("chat.attachments"), { description: t("chat.imagesOnlyDesc") });
    }
    if (!accepted.length) return;
    const added = await Promise.all(accepted.map((f) => pendingFromFile(f, t)));
    setAttachments((prev) => [...prev, ...added]);
  }

  function onFilesSelected(files: FileList | null) {
    if (files) void addFiles(files);
  }

  function removePending(index: number) {
    setAttachments((prev) => {
      const removed = prev[index];
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }

  // Chave estável por mensagem+índice: anexos com o mesmo nome nunca colidem.
  const sharedFiles = messages.flatMap((m) =>
    (m.attachments ?? []).map((a, index) => ({ ...a, key: `${m.id}-${index}` })),
  );

  // Com a sidebar expandida a coluna de leitura fica centrada em 1152px;
  // colapsada usa toda a largura disponível (24px de margem), com as bolhas
  // ainda limitadas a 432px.
  const columnClass = cn(
    "mx-auto w-full px-4 sm:px-6",
    showExpandSidebar ? "max-w-none" : "max-w-[1152px]",
  );

  return (
    <main
      className="relative isolate flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          dragCounterRef.current += 1;
          setDragOver(true);
        }
      }}
      onDragLeave={() => {
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setDragOver(false);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        dragCounterRef.current = 0;
        setDragOver(false);
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Decorative Aurora bloom — very restrained, behind everything */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div
          className="absolute -right-24 -top-32 size-[460px] rounded-full blur-[120px]"
          style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--accent-pink) 20%, transparent), transparent 68%)" }}
        />
        <div
          className="absolute -left-28 bottom-[-140px] size-[420px] rounded-full blur-[120px]"
          style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--accent-peach) 32%, transparent), transparent 70%)" }}
        />
      </div>

      {/* Arrastar-e-largar: overlay tracejado sobre toda a conversa */}
      <AnimatePresence>
        {dragOver && (
          <motion.div
            key="drop-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.15 }}
            className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-berry/70 bg-canvas/70 text-center backdrop-blur-[2px]"
            role="status"
          >
            <Paperclip className="size-7 text-berry" aria-hidden />
            <p className="text-[15px] font-semibold text-ink">{t("chat.dropTitle")}</p>
            <p className="text-[12px] text-ink-muted">{t("chat.dropHint")}</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header — 88px on desktop, 4 always-on actions */}
      <header className="glass app-header-glass absolute inset-x-0 top-0 z-20 flex h-[72px] items-center md:h-[88px]">
        <div className={cn(columnClass, "flex h-full items-center gap-2.5 sm:gap-3")}>
          {onOpenMobile && (
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.openConversations")}
              tooltip={t("chat.openConversations")}
              onClick={onOpenMobile}
              className="md:hidden"
            >
              <Menu />
            </IconButton>
          )}
          {showExpandSidebar && onExpandSidebar && (
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.expandSidebar")}
              tooltip={t("chat.expandSidebar")}
              data-sidebar-toggle="expand"
              onClick={onExpandSidebar}
              className="hidden md:inline-flex"
            >
              <PanelLeftOpen />
            </IconButton>
          )}
          <Avatar
            initials={conversation.initials}
            size="header"
            tone={conversation.tone}
            online={conversation.online}
            src={conversation.avatarUrl}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-semibold leading-[1.25] tracking-[-0.01em] text-ink sm:text-[18px]">
              {conversation.title}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[12.5px] leading-none">
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: platformColor }}
              />
              <span className="truncate font-semibold text-ink">{platformLabel}</span>
              {conversation.online && (
                <>
                  <span aria-hidden className="text-ink-muted">·</span>
                  <span className="text-ink-muted">{t("chat.online")}</span>
                </>
              )}
              {typing && (
                <>
                  <span aria-hidden className="text-ink-muted">·</span>
                  <span className="font-medium text-berry">{t("chat.typing")}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Mobile: a sidebar está fechada, por isso o header dá acesso
                direto às definições (mesmo [data-settings-trigger] da sidebar
                para a restauração de foco no fecho do diálogo). */}
            <IconButton
              variant="panel"
              size="action"
              data-settings-trigger
              aria-label={t("sidebar.settings")}
              tooltip={t("sidebar.settings")}
              onClick={() => (onOpenSettings ? onOpenSettings() : setExtensionsOpen(true))}
              className="md:hidden"
            >
              <Settings />
            </IconButton>
            {caps.includes("calls") && (
              <IconButton
                variant="panel"
                size="action"
                aria-label={t("chat.callAria", { title: conversation.title })}
                tooltip={t("chat.call")}
                onClick={() => toast(t("chat.call"), { description: t("chat.callsUnsupported") })}
                className="hidden sm:inline-flex"
              >
                <Phone />
              </IconButton>
            )}
            {caps.includes("videoCalls") && (
              <IconButton
                variant="panel"
                size="action"
                aria-label={t("chat.videoCallAria", { title: conversation.title })}
                tooltip={t("chat.videoCall")}
                onClick={() => toast(t("chat.videoCall"), { description: t("chat.callsUnsupported") })}
                className="hidden sm:inline-flex"
              >
                <Video />
              </IconButton>
            )}
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.searchConversation")}
              tooltip={t("chat.searchConversation")}
              onClick={() => toast(t("chat.search"), { description: t("chat.searchHintDesc") })}
              className="hidden sm:inline-flex"
            >
              <Search />
            </IconButton>
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.contactInfo")}
              tooltip={t("chat.contactInfo")}
              aria-pressed={contactOpen}
              onClick={() => setContactOpen((v) => !v)}
              className={cn(contactOpen && "border-berry/30 bg-berry/[0.06] text-berry")}
            >
              <Info />
            </IconButton>
          </div>
        </div>
      </header>

      {/* Viewport das mensagens: a banda de vapor vive aqui, sobre o scroll
          (alerta legível por cima das bolhas) e presa ao fundo do viewport —
          nunca sobre o composer, que é irmão abaixo. É só um alerta visual
          breve à chegada de mensagens (incomingFlash); as não lidas
          persistem no selo do botão de salto. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* A banda ocupa exatamente a coluna do composer (mesma max-w/padding),
            nunca a largura toda do viewport, e fica POR CIMA das mensagens
            (z acima do scroller z-[1]) para o alerta se ler sobre as bolhas. */}
        <div className={cn(columnClass, "pointer-events-none absolute inset-x-0 bottom-0 z-[2] flex")}>
          <span aria-hidden className={cn("incoming-vapor", incomingFlash && "incoming-vapor--visible")} />
        </div>

      {/* Scrollable conversation — starts behind the glass header so messages
          refract through it as they scroll up. */}
      <div ref={scrollRef} className="relative z-[1] min-h-0 flex-1 overflow-y-auto pt-[72px] md:pt-[88px]">
        {/* Catch up — clean panel card with Aurora sparkle badge */}
        <AnimatePresence initial={false}>
        {conversation.catchUp && (
          <motion.div
            key="catchup"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut" }}
            className="shrink-0 overflow-hidden"
          >
            <div className={cn(columnClass, "pt-3.5")}>
              <div className="flex min-h-[52px] items-center gap-3 rounded-[16px] border border-line bg-panel px-3 py-2.5 shadow-card">
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-[9px] text-white shadow-[0_4px_12px_color-mix(in_srgb,var(--accent-berry)_38%,transparent),inset_0_1px_0_rgba(255,255,255,0.45)]"
                  style={{
                    backgroundImage:
                      "linear-gradient(135deg, var(--aurora-1) 0%, var(--aurora-3) 42%, var(--aurora-8) 78%, var(--aurora-5) 100%)",
                  }}
                >
                  <Sparkles className="size-[15px]" strokeWidth={2} />
                </span>
                <span className="shrink-0 text-[12.3px] font-semibold text-catchup">{t("chat.catchUp")}</span>
                <p className="min-w-0 flex-1 text-[11.5px] leading-snug text-ink-secondary sm:text-[12.2px]">
                  {conversation.catchUp}
                </p>
                <button
                  type="button"
                  aria-label={t("chat.dismissCatchUp")}
                  onClick={() => dismissCatchUp(conversation.id)}
                  className="focus-aura -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-inset hover:text-ink"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

        {/* Messages — full canvas width, bubbles capped at 432px */}
        <div className={cn(columnClass, "pb-5 pt-5")}>
          <div className="mb-5 flex items-center gap-3">
            <span aria-hidden className="h-px flex-1 bg-line" />
            <span className="inline-flex h-6 items-center rounded-[12px] bg-inset px-3 text-[10.5px] font-medium leading-none text-ink-secondary">
              {conversation.groupLabel}
            </span>
            <span aria-hidden className="h-px flex-1 bg-line" />
          </div>

          {messages.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line p-6 text-center">
              <p className="text-sm font-medium">{t("chat.noMessagesTitle")}</p>
              <p className="mt-1 text-[12px] text-ink-muted">{t("chat.noMessagesHint")}</p>
            </div>
          )}

          <AnimatePresence initial={false}>
            {messages.map((message, index) => {
              const prev = messages[index - 1];
              const next = messages[index + 1];
              const isDeleted = message.deleted || message.text === "[mensagem apagada]";
              const pvDeleted = prev ? prev.deleted || prev.text === "[mensagem apagada]" : false;
              const groupedWithPrev = !isDeleted && !pvDeleted && prev?.side === message.side && prev.authorName === message.authorName;
              const isLastOfGroup = !next || next.side !== message.side || next.authorName !== message.authorName;
              const actions: ToolbarAction[] = [
                ...(caps.includes("reactions")
                  ? [{ id: "react", label: t("chat.addReaction"), icon: SmilePlus, onSelect: () => reactToMessage(conversation.id, message.id, "❤️") } satisfies ToolbarAction]
                  : []),
                ...(caps.includes("reply")
                  ? [{ id: "reply", label: t("chat.reply"), icon: Reply, active: replyToId === message.id, onSelect: () => startReply(message.id) } satisfies ToolbarAction]
                  : []),
                {
                  id: "copy",
                  label: t("chat.copyText"),
                  icon: Copy,
                  onSelect: () => {
                    void (navigator.clipboard?.writeText(message.text) ?? Promise.reject())
                      .then(() => toast(t("chat.copied")))
                      .catch(() => toast(t("chat.clipboardUnavailable")));
                  },
                },
                { id: "forward", label: t("chat.forward"), icon: MoveRight, onSelect: () => toast(t("chat.forward"), { description: t("chat.forwardDesc") }) },
                ...(message.side === "out" && caps.includes("edit")
                  ? [{ id: "edit", label: t("chat.editMessage"), icon: Pencil, disabled: message.status === "sending", onSelect: () => startEdit(message.id, message.text) } satisfies ToolbarAction]
                  : []),
                ...(message.status === "failed" || isDeleted
                  ? [{ id: "remove-failed", label: t("chat.removeMessage"), icon: Trash2, tone: "danger" as const, onSelect: () => deleteMessage(conversation.id, message.id) } satisfies ToolbarAction]
                  : message.side === "out" && caps.includes("delete")
                    ? [{ id: "delete", label: t("chat.deleteMessage"), icon: Trash2, tone: "danger" as const, onSelect: () => void deleteMessageRemote(conversation.id, message.id) } satisfies ToolbarAction]
                    : []),
              ];
              return (
                <motion.div
                  key={message.id}
                  layout
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.24, ease: "easeOut" }}
                  className={cn(
                    "flex flex-col",
                    message.side === "out" ? "items-end" : "items-start",
                    index === 0 ? "pt-0" : groupedWithPrev ? "pt-1" : "pt-3.5",
                  )}
                >
                  {isDeleted ? (
                    <div className="self-center flex items-center gap-1.5 rounded-full border border-line bg-inset px-3 py-1.5 text-[12px] text-ink-muted">
                      <Trash2 className="size-3.5 shrink-0" aria-hidden />
                      <span>{t("chat.deletedPill")}</span>
                      <button
                        type="button"
                        className="focus-aura -mr-1 inline-flex size-6 items-center justify-center rounded-full text-ink-muted transition-colors hover:text-error"
                        title={t("chat.removeDeletedTitle")}
                        aria-label={t("chat.removeDeletedAria")}
                        onClick={() => deleteMessage(conversation.id, message.id)}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  ) : (
                    <>
                  <MessageToolbar
                    actions={actions}
                    label={t("chat.actionsFor", { author: message.authorName })}
                    align={message.side === "in" ? "start" : "end"}
                    side="top"
                    sideOffset={8}
                  >
                    <div
                      className={cn(
                        "max-w-[min(432px,88%)] px-4 py-3 text-[14px] leading-[1.52] sm:text-[14.5px]",
                        message.side === "in"
                          ? cn(
                              "rounded-[18px] rounded-bl-[6px] border border-line bg-panel text-ink",
                              groupedWithPrev && "rounded-tl-[6px]",
                            )
                          : cn(
                              "message-bubble-out rounded-[18px] rounded-br-[6px]",
                              groupedWithPrev && "rounded-tr-[6px]",
                            ),
                      )}
                      style={message.side === "in" ? { boxShadow: RECEIVED_BUBBLE_SHADOW } : undefined}
                    >
                      {message.replyTo && (
                        <div
                          title={message.replyTo.text}
                          className={cn(
                            "mb-2 flex gap-2 rounded-[10px] px-2.5 py-2",
                            message.side === "in" ? "bg-berry/[0.08]" : "bg-white/[0.12]",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "w-[3px] shrink-0 rounded-full",
                              message.side === "in" ? "bg-berry" : "bg-white/70",
                            )}
                          />
                          <span className="min-w-0">
                            <span
                              className={cn(
                                "block truncate text-[12px] font-semibold leading-tight",
                                message.side === "in" ? "text-berry" : "text-white",
                              )}
                            >
                              {message.replyTo.authorIsYou ? selfLabel : message.replyTo.author}
                            </span>
                            <span
                              className={cn(
                                "mt-0.5 block text-[12.5px] leading-snug line-clamp-2",
                                message.side === "in" ? "text-ink-secondary" : "text-white/85",
                              )}
                            >
                              {message.replyTo.text}
                            </span>
                          </span>
                        </div>
                      )}
                      {(message.attachments ?? []).some(
                        (a) => isImageAttachment(a),
                      ) && (
                        <div className="mt-2 flex flex-col gap-1.5">
                          {(message.attachments ?? [])
                            .filter((a) => isImageAttachment(a))
                            .map((a, attachIndex) => (
                              <BubbleImage
                                key={`${a.name}-${attachIndex}`}
                                attachment={a}
                                caption={message.text || undefined}
                                onOpen={setLightbox}
                              />
                            ))}
                        </div>
                      )}
                      {message.text && (
                        <span
                          className={cn(
                            "whitespace-pre-wrap break-words",
                            (message.attachments?.some((a) => isImageAttachment(a)) ?? false) && "mt-2 block",
                          )}
                        >
                          {message.text}
                        </span>
                      )}
                      {(message.attachments ?? [])
                        .filter((a) => !isImageAttachment(a))
                        .map((a, attachIndex) =>
                          isAudioAttachment(a) && a.url ? (
                            // Áudio/voz recebido ou otimista: player nativo;
                            // sem URL (bytes perdidos ao persistir) cai no chip.
                            <span key={`${a.name}-${attachIndex}`} className="mt-2 block w-[min(320px,62vw)] max-w-full">
                              <audio
                                controls
                                preload="metadata"
                                src={a.url}
                                aria-label={a.name}
                                className="w-full"
                              />
                              <span className="mt-1 block truncate text-[11px] opacity-70">
                                {a.name}
                                {a.durationMs != null ? ` · ${Math.round(a.durationMs / 1000)}s` : ""}
                              </span>
                            </span>
                          ) : (
                            <span
                              key={`${a.name}-${attachIndex}`}
                              className={cn(
                                "mt-2 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]",
                                message.side === "in"
                                  ? "bg-inset text-ink-secondary"
                                  : "bg-white/[0.12] text-inherit",
                              )}
                            >
                              <Paperclip className="size-3.5 shrink-0" />
                              <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                              <span className="shrink-0 opacity-70">{a.meta}</span>
                            </span>
                          ),
                        )}
                    </div>
                  </MessageToolbar>
                  {(isLastOfGroup || (message.reactions?.length ?? 0) > 0) && (
                    <span
                      className="mt-1.5 flex items-center gap-1.5 px-1 font-mono text-[10.5px] font-medium text-ink-muted"
                      title={message.status === "failed" && message.error ? message.error : undefined}
                    >
                      {isLastOfGroup && (
                        <>
                          {message.side === "out" && message.id === lastOutgoingId && message.status === "read" && (
                            <Tooltip content={t("chat.statusRead")}>
                              <span className="inline-flex" aria-label={t("chat.statusRead")}>
                                <svg width="0" height="0" className="absolute" aria-hidden="true">
                                  <defs>
                                    <linearGradient id="strawberry-read-checks" x1="0" y1="0" x2="1" y2="1">
                                      <stop offset="0%" stopColor="#BF1E46" />
                                      <stop offset="100%" stopColor="#FF7A59" />
                                    </linearGradient>
                                  </defs>
                                </svg>
                                <CheckCheck className="size-3.5" color="url(#strawberry-read-checks)" aria-hidden />
                              </span>
                            </Tooltip>
                          )}
                          {message.side === "out" && message.id === lastOutgoingId && message.status === "delivered" && (
                            <Tooltip content={t("chat.statusDelivered")}>
                              <span className="inline-flex" aria-label={t("chat.statusDelivered")}>
                                <CheckCheck className="size-3.5" aria-hidden />
                              </span>
                            </Tooltip>
                          )}
                          {message.side === "out" && message.id === lastOutgoingId && (message.status === "sent" || message.status === "received") && (
                            <Tooltip content={t("chat.statusSent")}>
                              <span className="inline-flex" aria-label={t("chat.statusSent")}>
                                <Check className="size-3.5" aria-hidden />
                              </span>
                            </Tooltip>
                          )}
                          {message.status === "sending"
                            ? t("chat.sending")
                            : message.edited
                              ? t("chat.edited", { label: messageMetaLabel(message.atLabel, conversation.platformName) })
                              : messageMetaLabel(message.atLabel, conversation.platformName)}
                          {message.status === "failed" && !(message.attachments?.some((a) => !a.dataBase64)) && (
                            <button
                              type="button"
                              className="focus-aura font-semibold text-error underline"
                              onClick={() => {
                                deleteMessage(conversation.id, message.id);
                                // Os bytes (dataBase64) vivem só na mensagem em
                                // memória: o Retry reenvia-os tal e qual.
                                void sendMessage(conversation.id, {
                                  text: message.text,
                                  attachments: message.attachments,
                                  replyTo: message.replyTo,
                                });
                              }}
                            >
                              {t("chat.retry")}
                            </button>
                          )}
                          {message.status === "failed" && message.attachments?.some((a) => !a.dataBase64) && (
                            <span
                              className="font-medium text-error"
                              title={t("chat.bytesLostTitle")}
                            >
                              {t("chat.bytesLost")}
                            </span>
                          )}
                          {message.status === "failed" && (
                            <button
                              type="button"
                              className="focus-aura inline-flex items-center gap-1 font-semibold text-error underline"
                              title={t("chat.removeFailedTitle")}
                              aria-label={t("chat.removeFailedAria")}
                              onClick={() => deleteMessage(conversation.id, message.id)}
                            >
                              <X className="size-3" aria-hidden />
                              {t("chat.remove")}
                            </button>
                          )}
                        </>
                      )}
                      {message.reactions?.map((r, reactionIndex) => (
                        <span
                          key={`${r}-${reactionIndex}`}
                          className="rounded-pill bg-inset px-1.5 py-0.5 text-[10px]"
                        >
                          {r}
                        </span>
                      ))}
                    </span>
                  )}
                    </>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>

          <AnimatePresence>
            {typing && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex items-start pt-3.5"
              >
                <div
                  className="flex items-center gap-1 rounded-[18px] rounded-bl-[6px] border border-line bg-panel px-4 py-3"
                  style={{ boxShadow: RECEIVED_BUBBLE_SHADOW }}
                  role="status"
                  aria-label={t("chat.typingAria", { title: conversation.title })}
                >
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="size-1.5 animate-typing rounded-full bg-ink-secondary"
                      style={{ animationDelay: `${i * 0.16}s` }}
                    />
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

        {/* Saltar para as mensagens mais recentes: só aparece subido na
            conversa; o selo conta as entradas chegadas por baixo. O botão
            vive dentro da mesma coluna max-w das bolhas/composer (nunca
            encostado à borda da janela em ecrãs grandes). */}
        <div
          className={cn(
            columnClass,
            "pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-end",
          )}
        >
        <AnimatePresence>
          {scrolledAway && (
            <motion.button
              key="jump-to-bottom"
              type="button"
              aria-label={
                unreadBelow > 0
                  ? t("chat.jumpUnread", { n: unreadBelow })
                  : t("chat.jumpLatest")
              }
              onClick={jumpToBottom}
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
              whileTap={reduceMotion ? undefined : { scale: 0.94 }}
              className="glass focus-aura jump-to-bottom pointer-events-auto relative flex size-10 items-center justify-center rounded-full text-ink shadow-float"
            >
              <ArrowDown className="size-[18px]" aria-hidden />
              {unreadBelow > 0 && (
                <span
                  aria-hidden
                  className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white"
                  style={{
                    backgroundColor: "var(--accent-berry)",
                    boxShadow:
                      "0 0 0 1px var(--glass-edge), 0 2px 6px color-mix(in srgb, var(--accent-berry) 35%, transparent)",
                  }}
                >
                  {unreadBelow > 99 ? "99+" : unreadBelow}
                </span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0">
        <div className={cn(columnClass, "pb-3")}>
          <AnimatePresence initial={false}>
            {scheduled && (
              <motion.div
                initial={{ opacity: 0, y: 8, height: 0 }}
                animate={{ opacity: 1, y: 0, height: "auto" }}
                exit={{ opacity: 0, y: 8, height: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
                className="overflow-hidden"
              >
                <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[14px] border border-warning/20 bg-warning-bg px-3.5 py-2 text-[11px] text-warning">
                  <Clock className="size-3.5 shrink-0" />
                  <span className="font-semibold">{t("chat.scheduledLabel", { label: scheduled.atLabel })}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-secondary">{scheduled.text}</span>
                  <button
                    type="button"
                    className="focus-aura rounded-sm px-1 font-medium text-ink hover:underline"
                    onClick={() => {
                      setDraft(conversation.id, scheduled.text);
                      clearScheduled(conversation.id);
                      focusComposer();
                    }}
                  >
                    {t("chat.edit")}
                  </button>
                  <button
                    type="button"
                    className="focus-aura rounded-sm px-1 font-semibold text-berry hover:underline"
                    onClick={() => void sendScheduledNow(conversation.id)}
                  >
                    {t("chat.sendNow")}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="focus-gradient relative z-10 rounded-[22px]">
            <FocusVapor />
            <div className="composer-sheet overflow-hidden rounded-[22px] border border-line-soft bg-panel shadow-card">
              <AnimatePresence initial={false}>
                {(replyTarget || editingTarget) && (
                  <motion.div
                    key="composer-context"
                    initial={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0, y: 10 }}
                    animate={reduceMotion ? { opacity: 1 } : { height: 80, opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0, y: 8 }}
                    transition={
                      reduceMotion
                        ? { duration: 0.12 }
                        : {
                            height: { duration: 0.26, ease: [0.22, 1, 0.36, 1] },
                            y: { duration: 0.26, ease: [0.22, 1, 0.36, 1] },
                            opacity: { duration: 0.18, ease: "easeOut" },
                          }
                    }
                    className="relative z-0 h-20 overflow-hidden"
                  >
                    <ReplyHeader
                      label={
                        editingTarget
                          ? t("chat.editing")
                          : replyTarget!.side === "in"
                            ? t("chat.replyingTo", { author: replyTarget!.authorName })
                            : t("chat.replyingToYou")
                      }
                      quote={editingTarget ? editingTarget.text : replyTarget!.text}
                      icon={editingTarget ? Pencil : Reply}
                      onDismiss={clearContext}
                      dismissLabel={editingTarget ? t("chat.cancelEditing") : t("chat.cancelReply")}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="relative z-10 bg-panel">
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-4 pt-3">
                    {attachments.map((a, index) => (
                      <span
                        key={a.id}
                        className="inline-flex max-w-[240px] items-center gap-2 rounded-[14px] border border-line-soft bg-inset py-1 pl-1 pr-2 text-[11px] text-ink-secondary"
                      >
                        {a.previewUrl ? (
                          <img src={a.previewUrl} alt="" className="size-14 shrink-0 rounded-[10px] object-cover" />
                        ) : (
                          <span className="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-panel" aria-hidden>
                            <ImageIcon className="size-4 text-ink-muted" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-ink">{a.name}</span>
                          <span className="block opacity-70">{a.meta}</span>
                          {a.error && (
                            <span className="block font-medium text-error" role="alert">
                              {a.error}
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          aria-label={t("chat.removeAttachmentAria", { name: a.name })}
                          className="focus-aura shrink-0 rounded-full p-1 hover:text-ink"
                          onClick={() => removePending(index)}
                        >
                          <X className="size-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <textarea
                  ref={textareaRef}
                  value={draft}
                  onChange={(e) => setDraft(conversation.id, e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={(e) => {
                    const pasted = [...(e.clipboardData.files ?? [])].filter((f) =>
                      f.type.startsWith("image/"),
                    );
                    if (pasted.length) {
                      e.preventDefault();
                      void addFiles(pasted);
                    }
                  }}
                  rows={2}
                  placeholder={
                    editingTarget
                      ? t("chat.updateMessagePlaceholder")
                      : t("chat.messagePlaceholder", { title: conversation.title, platform: conversation.platformName })
                  }
                  aria-label={t("chat.messageAria", { title: conversation.title })}
                  className="block w-full resize-none bg-transparent px-4 pb-1.5 pt-4 text-[14px] leading-[1.45] text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none sm:px-[18px] sm:pt-[18px] sm:text-[14.5px]"
                />
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,audio/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    onFilesSelected(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5">
                  <div className="flex items-center gap-0.5">
                    <Popover.Root
                      open={trayOpen}
                      onOpenChange={(open) => {
                        if (open && !mediaGate()) return; // sem capability media: só o toast
                        setTrayOpen(open);
                      }}
                    >
                      <Tooltip content={t("chat.attachFile")} side="top" align="center">
                        <Popover.Trigger asChild>
                          <IconButton variant="ghost" size="sm" aria-label={t("chat.attachImageAria")} className="[&_svg]:size-[18px]">
                            <Paperclip />
                          </IconButton>
                        </Popover.Trigger>
                      </Tooltip>
                      <Popover.Portal>
                        <Popover.Content
                          side="top"
                          align="start"
                          sideOffset={10}
                          collisionPadding={12}
                          aria-label={t("chat.addToMessageAria")}
                          className="overlay-popover z-[85] w-[264px] rounded-[18px] border border-line bg-panel p-3 shadow-float outline-none"
                        >
                          <p className="font-mono text-[9px] font-medium uppercase leading-none tracking-[0.14em] text-ink-muted">
                            {t("chat.addToMessage")}
                          </p>
                          <p className="mt-1.5 text-[11.5px] leading-snug text-ink-muted">
                            {t("chat.dragHint")}
                          </p>
                          <button
                            type="button"
                            className="focus-aura mt-3 flex w-full items-center gap-2.5 rounded-[12px] border border-line bg-inset px-3 py-2.5 text-left transition-colors hover:border-berry/40 hover:text-ink"
                            onClick={() => {
                              setTrayOpen(false);
                              fileRef.current?.click();
                            }}
                          >
                            <ImageIcon className="size-[18px] shrink-0 text-berry" aria-hidden />
                            <span className="min-w-0">
                              <span className="block text-[12.5px] font-semibold text-ink">{t("chat.photosFiles")}</span>
                              <span className="block text-[11px] text-ink-muted">{t("chat.photosHint")}</span>
                            </span>
                          </button>
                          <div className="mt-2 space-y-0.5" aria-hidden>
                            {[
                              { icon: FileText, label: t("chat.document") },
                              { icon: Mic, label: t("chat.voiceNoteTray") },
                              { icon: User, label: t("chat.contactCard") },
                            ].map(({ icon: Icon, label }) => (
                              <div
                                key={label}
                                className="flex items-center gap-2.5 rounded-[10px] px-3 py-1.5 text-[12px] text-ink-muted opacity-45"
                              >
                                <Icon className="size-4 shrink-0" />
                                <span className="flex-1">{label}</span>
                                <span className="text-[10px]">{t("chat.comingSoon")}</span>
                              </div>
                            ))}
                          </div>
                          <p className="mt-2.5 border-t border-line-soft pt-2 text-[11px] leading-snug text-ink-muted">
                            {t("chat.pasteHint")}
                          </p>
                        </Popover.Content>
                      </Popover.Portal>
                    </Popover.Root>
                    <Popover.Root open={emojiOpen} onOpenChange={setEmojiOpen}>
                      <Tooltip content={t("chat.emoji")} side="top" align="center">
                        <Popover.Trigger asChild>
                          <IconButton
                            variant="ghost"
                            size="sm"
                            aria-label={t("chat.insertEmojiAria")}
                            className="[&_svg]:size-[18px]"
                          >
                            <Smile />
                          </IconButton>
                        </Popover.Trigger>
                      </Tooltip>
                      <Popover.Portal>
                        <Popover.Content
                          side="top"
                          align="start"
                          sideOffset={10}
                          collisionPadding={12}
                          aria-label={t("chat.emojiPickerAria")}
                          className="overlay-popover z-[85] rounded-[16px] border border-line bg-panel p-2 shadow-float outline-none"
                        >
                          <div className="grid w-[252px] grid-cols-7 gap-0.5">
                            {EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                aria-label={t("chat.insertEmoji", { emoji })}
                                onClick={() => insertEmoji(emoji)}
                                className="focus-aura inline-flex size-8 items-center justify-center rounded-[9px] text-[17px] leading-none transition-colors hover:bg-inset active:scale-95"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </Popover.Content>
                      </Popover.Portal>
                    </Popover.Root>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={t("chat.voiceNoteAria")}
                      tooltip={t("chat.voiceNoteSoon")}
                      className="[&_svg]:size-[18px]"
                      onClick={() =>
                        toast(t("chat.voiceNote"), {
                          description: t("chat.voiceNoteDesc"),
                        })
                      }
                    >
                      <Mic />
                    </IconButton>
                  </div>
                  <div className="flex items-center gap-2">
                    {caps.includes("schedule") && (
                      <button
                        type="button"
                        title={t("chat.scheduleForLater")}
                        onClick={handleSchedule}
                        className="focus-aura inline-flex h-[30px] items-center gap-1.5 rounded-[10px] border border-line bg-panel px-2.5 text-[12px] font-semibold text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)] transition-colors hover:bg-inset hover:text-ink active:scale-[0.98]"
                      >
                        <Clock className="size-[15px]" aria-hidden />
                        {t("chat.schedule")}
                      </button>
                    )}
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!canSend}
                      onClick={() => void handleSend()}
                      tooltip={editingTarget ? t("chat.saveChanges") : t("chat.sendMessage")}
                      className="h-[34px] w-[96px] gap-1.5 rounded-[12px] px-0 text-[13px]"
                    >
                      <Send className="size-[15px]" />
                      {editingTarget ? t("chat.save") : t("chat.send")}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 px-1">
            <span className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-ink-muted">
              <Lock className="size-[13px] shrink-0" aria-hidden />
              <span className="truncate">
                {conversation.encryptionNote ?? t("chat.via", { platform: conversation.platformName })}
              </span>
            </span>
            <span className="hidden items-center gap-1.5 whitespace-nowrap text-[10.5px] text-ink-muted lg:flex">
              <Keycap variant="soft" className="h-5 min-w-0 rounded-[6px] px-1.5 text-[9px] font-medium">
                Enter
              </Keycap>
              {t("chat.toSend")}
              <span aria-hidden className="mx-1 h-3 w-px bg-line" />
              <Keycap variant="soft" className="h-5 min-w-0 rounded-[6px] px-1.5 text-[9px] font-medium">
                Shift
              </Keycap>
              <span aria-hidden className="text-ink-muted/70">+</span>
              <Keycap variant="soft" className="h-5 min-w-0 rounded-[6px] px-1.5 text-[9px] font-medium">
                Enter
              </Keycap>
              {t("chat.newLine")}
            </span>
          </div>
        </div>
      </div>

      {/* Contact drawer */}
      <AnimatePresence>
        {contactOpen && (
          <>
            <motion.button
              type="button"
              aria-label={t("chat.closeContactAria")}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-20 bg-black/20"
              onClick={() => setContactOpen(false)}
            />
            <motion.aside
              initial={{ x: 320 }}
              animate={{ x: 0 }}
              exit={{ x: 320 }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className="absolute right-0 top-0 z-30 flex h-full w-[300px] max-w-[85vw] flex-col overflow-y-auto border-l border-line bg-panel p-5 shadow-float"
              aria-label="Contact info"
            >
              <div className="flex items-start justify-between">
                <Avatar
                  initials={conversation.initials}
                  size="xl"
                  tone={conversation.tone}
                  online={conversation.online}
                  platformColor={platformColor}
                  src={conversation.avatarUrl}
                />
                <IconButton variant="ghost" size="sm" aria-label={t("chat.close")} onClick={() => setContactOpen(false)}>
                  <X />
                </IconButton>
              </div>
              <h2 className="mt-4 text-[17px] font-semibold">{conversation.title}</h2>
              <p className="text-[12px] text-ink-muted">{conversation.subtitle ?? conversation.platformName}</p>

              {/* Resumo real da conversa: dá conteúdo útil ao drawer alto (mobile). */}
              <dl className="mt-4 grid grid-cols-3 gap-1.5">
                <div className="rounded-[14px] border border-line-soft bg-inset/60 px-1.5 py-2.5 text-center">
                  <dt className="font-mono text-[8px] font-medium uppercase leading-none tracking-[0.12em] text-ink-muted">
                    {t("chat.statsMessages")}
                  </dt>
                  <dd className="mt-1.5 text-[14px] font-semibold leading-none text-ink">{messages.length}</dd>
                </div>
                <div className="rounded-[14px] border border-line-soft bg-inset/60 px-1.5 py-2.5 text-center">
                  <dt className="font-mono text-[8px] font-medium uppercase leading-none tracking-[0.12em] text-ink-muted">
                    {t("chat.statsFiles")}
                  </dt>
                  <dd className="mt-1.5 text-[14px] font-semibold leading-none text-ink">{sharedFiles.length}</dd>
                </div>
                <div className="rounded-[14px] border border-line-soft bg-inset/60 px-1.5 py-2.5 text-center">
                  <dt className="font-mono text-[8px] font-medium uppercase leading-none tracking-[0.12em] text-ink-muted">
                    {t("chat.statsStatus")}
                  </dt>
                  <dd
                    className={cn(
                      "mt-1.5 text-[12.5px] font-semibold leading-none",
                      conversation.online ? "text-success" : "text-ink-secondary",
                    )}
                  >
                    {conversation.online ? t("chat.onlineCap") : t("chat.offlineCap")}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 space-y-3 text-[13px]">
                <div>
                  <h3 className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">{t("chat.sharedFiles")}</h3>
                  {sharedFiles.length ? (
                    <ul className="mt-2 space-y-1.5">
                      {sharedFiles.map((f) => (
                        <li key={f.key} className="flex items-center gap-2 rounded-lg bg-inset px-2.5 py-2 text-[12px]">
                          <Paperclip className="size-3.5 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{f.name}</span>
                          <span className="text-ink-muted">{f.meta}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[12px] text-ink-muted">{t("chat.noAttachments")}</p>
                  )}
                </div>
                <div className="flex items-center justify-between border-t border-line pt-3">
                  <span>{t("chat.muteNotifications")}</span>
                  <Switch checked={muted} onCheckedChange={setMuted} aria-label={t("chat.muteNotifications")} />
                </div>
                <div className="border-t border-line pt-3">
                  <h3 className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">{t("chat.linkedPlatform")}</h3>
                  <p className="mt-1.5 flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: platformColor }} />
                    {conversation.platformName}
                  </p>
                </div>
              </div>
              <div className="mt-5 space-y-2">
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() =>
                    toast(t("chat.openFullProfile"), {
                      description: t("chat.openFullProfileDesc"),
                    })
                  }
                >
                  {t("chat.openFullProfile")}
                </Button>
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={() =>
                    toast(t("chat.blockOrReport"), {
                      description: t("chat.blockOrReportDesc"),
                    })
                  }
                >
                  {t("chat.blockOrReport")}
                </Button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Lightbox: imagem em ecrã cheio sobre véu smoked */}
      <Dialog.Root open={lightbox !== null} onOpenChange={(open) => !open && setLightbox(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-[3px]" />
          <Dialog.Content
            aria-describedby="lightbox-caption"
            className="glass-smoked fixed left-1/2 top-1/2 z-[91] flex max-h-[92vh] w-auto max-w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 rounded-[20px] border border-line bg-panel/80 p-4 shadow-float outline-none"
          >
            {lightbox && (
              <>
                <img
                  src={lightbox.url}
                  alt={lightbox.name}
                  className="max-h-[74vh] w-auto max-w-full rounded-[14px] object-contain"
                />
                <div className="flex w-full items-start justify-between gap-3 px-1">
                  <div className="min-w-0">
                    <Dialog.Title className="truncate text-[13px] font-semibold text-ink">
                      {lightbox.name}
                    </Dialog.Title>
                    <Dialog.Description
                      id="lightbox-caption"
                      className="mt-0.5 text-[11.5px] leading-snug text-ink-secondary"
                    >
                      {lightbox.caption ? `${lightbox.caption} · ${lightbox.meta}` : lightbox.meta}
                    </Dialog.Description>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={t("chat.downloadAria", { name: lightbox.name })}
                      className="focus-aura inline-flex size-8 items-center justify-center rounded-[10px] border border-line bg-panel text-ink-secondary transition-colors hover:text-ink"
                      onClick={async () => {
                        // `download` cross-origin é ignorado pelo browser:
                        // descarrega para blob e dispara o download local.
                        try {
                          const res = await fetch(lightbox.url);
                          if (!res.ok) throw new Error(`HTTP ${res.status}`);
                          const blob = await res.blob();
                          const objectUrl = URL.createObjectURL(blob);
                          const link = document.createElement("a");
                          link.href = objectUrl;
                          link.download = lightbox.name;
                          link.click();
                          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
                        } catch {
                          toast(t("chat.download"), { description: t("chat.downloadErrorDesc") });
                        }
                      }}
                    >
                      <Download className="size-4" />
                    </button>
                    <Dialog.Close asChild>
                      <IconButton variant="panel" size="sm" aria-label={t("chat.closeImageAria")}>
                        <X className="size-4" />
                      </IconButton>
                    </Dialog.Close>
                  </div>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
