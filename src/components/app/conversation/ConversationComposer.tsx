import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useId,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { Popover } from "radix-ui";
import {
  Maximize2,
  Minimize2,
  Apple,
  Cat,
  Clock,
  Combine,
  Compass,
  FileText,
  Flag,
  Image as ImageIcon,
  Lightbulb,
  LoaderCircle,
  Lock,
  Mic,
  Music,
  Pause,
  Paperclip,
  Pencil,
  PersonStanding,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  Shapes,
  Smile,
  Square,
  Timer,
  Trash2,
  Trophy,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { displayMessageText } from "../../../lib/attachments";
import { cn } from "../../../lib/cn";
import { visibleMessageText } from "../../../lib/groupChat";
import {
  applyTextFormat,
  escapeFormattingForSend,
  findFormattingSpans,
  getActiveTextFormats,
  getTextFormattingEscapableChars,
  getTextFormattingEscape,
  getTextFormattingRules,
  hasTextFormatting,
  type FormatSpan,
  type TextFormat,
  type TextFormatting,
} from "../../../lib/formatting";
import { useFormattingSettings } from "../../../lib/formattingSettings";
import { useI18n } from "../../../lib/i18n";
import {
  effectiveImageLimitBytes,
  formatBytes,
  sizeSavingsPercent,
} from "../../../lib/media/imagePolicy";
import { isAbortError } from "../../../lib/media/compressImage";
import { useMediaSettings } from "../../../lib/media/mediaSettings";
import { useVoiceRecorder, VoiceRecorderError } from "../../../lib/media/useVoiceRecorder";
import type { AttachmentRef, Capability, Conversation, Message } from "../../../lib/providers/types";
import { formatScheduleLabel, isScheduleOverdue } from "../../../lib/scheduleTime";
import { useAppStore } from "../../../lib/store";
import { useNow } from "../../../lib/useNow";
import { useComposerSettings } from "../../../lib/composerSettings";
import {
  JOIN_SEND_HOLD_MS,
  isJoinShortCandidate,
  isPendingHeld,
  isPendingPaused,
  joinPendingText,
  pendingProgress,
  pendingRemainingSeconds,
} from "../../../lib/pendingSend";
import {
  addRecentEmoji,
  buildEmojiSearchIndex,
  containsSkinToneModifier,
  EMOJI_GRID_COLUMNS,
  EMOJI_GROUP_IDS,
  EMOJI_GROUP_LABEL_KEYS,
  getEmojiGridWindow,
  loadRecentEmojis,
  matchesSearchQuery,
  parseEmojiData,
  searchEmojiIndex,
  type EmojiEntry,
  type EmojiGroupId,
  type EmojiSearchItem,
} from "../../../lib/emojis";
import { Button, IconButton } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Checkbox } from "../../ui/Checkbox";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "../../ui/Dropdown";
import { FocusVapor } from "../../ui/FocusVapor";
import { FormattingSuggestionPopover } from "../../ui/FormattingSuggestionPopover";
import { Keycap } from "../../ui/Keycap";
import { ReplyHeader } from "../../ui/ReplyHeader";
import { PhoneText } from "../../ui/PhoneText";
import { SelectionFormatToolbar } from "../../ui/SelectionFormatToolbar";
import { measureTextareaSelection } from "../../../lib/selectionAnchor";
import { Tooltip } from "../../ui/Tooltip";
import { SpellcheckedTextarea } from "../../spellcheck/SpellcheckedTextarea";
import type { LightboxImage } from "../chat/BubbleImage";
import { stickerErrorDescription } from "../../../lib/stickers/saveAsStickerToast";
import { useStickerLibrary } from "../../../lib/stickers/stickerLibrary";
import type { StoredStickerMeta } from "../../../lib/stickers/stickerPolicy";
import {
  compressPendingAttachment,
  pendingFromAttachmentRef,
  pendingFromFile,
  pendingFromSticker,
  pendingFromVoice,
  restorePendingOriginal,
  toAttachmentRef,
  type PendingAttachment,
} from "./attachments";
import { ImageLightbox } from "./ImageLightbox";
import { PendingAttachmentThumbnail } from "./PendingAttachmentThumbnail";
import { StickerTile } from "./StickerTile";
import { SchedulePopover } from "./SchedulePopover";
import { VoiceWave } from "./VoiceWave";

/** Mantém o texto traduzido e aplica a bandeira apenas no nome do autor. */
function replyLabel(template: string, author: string) {
  const marker = "{author}";
  const at = template.indexOf(marker);
  if (at < 0) return template;
  return (
    <>
      {template.slice(0, at)}
      <PhoneText value={author} />
      {template.slice(at + marker.length)}
    </>
  );
}

/** Ícone de cada categoria na rail do picker (ordem = EMOJI_GROUP_IDS). */
const EMOJI_CATEGORY_ICONS: Record<EmojiGroupId, typeof Smile> = {
  smileys: Smile,
  people: PersonStanding,
  animals: Cat,
  food: Apple,
  travel: Compass,
  activities: Trophy,
  objects: Lightbulb,
  symbols: Shapes,
  flags: Flag,
};

/** Skeleton da grelha enquanto o catálogo lazy carrega: só células vazias,
 * sem botões — a shell (tabs/pesquisa/categorias) fica interativa à volta. */
function EmojiGridSkeleton() {
  return (
    <div className="grid grid-cols-8 gap-0.5" aria-hidden="true">
      {Array.from({ length: EMOJI_GRID_COLUMNS * 7 }, (_, index) => (
        <div
          key={index}
          className="h-[34px] rounded-[9px] bg-inset animate-pulse motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

/**
 * Grelha virtualizada do picker (APP2): monta só as linhas visíveis +
 * overscan a partir do scrollTop do contentor (ver getEmojiGridWindow em
 * lib/emojis); um espaçador com a altura total mantém a barra de scroll
 * real. Sem stagger por item (--i global fora): remontar linhas no scroll
 * não pode re-disparar cascatas. `contentOffset` é a altura do conteúdo
 * não-grelha acima dela dentro do mesmo scroll (recentes + rótulo).
 */
function VirtualEmojiGrid({
  entries,
  scrollTop,
  viewportHeight,
  contentOffset = 0,
  onSelect,
  getAriaLabel,
}: {
  entries: readonly EmojiEntry[];
  scrollTop: number;
  viewportHeight: number;
  contentOffset?: number;
  onSelect: (emoji: string) => void;
  getAriaLabel: (emoji: string) => string;
}) {
  const gridWindow = getEmojiGridWindow({
    count: entries.length,
    scrollTop: Math.max(0, scrollTop - contentOffset),
    viewportHeight,
  });
  const visible = entries.slice(gridWindow.startIndex, gridWindow.endIndex);
  return (
    <div className="relative" style={{ height: gridWindow.totalHeight }}>
      <div
        className="absolute inset-x-0 grid grid-cols-8 gap-0.5"
        style={{ top: gridWindow.offsetTop }}
      >
        {visible.map((entry) => (
          <button
            key={entry.emoji}
            type="button"
            aria-label={getAriaLabel(entry.emoji)}
            onClick={() => onSelect(entry.emoji)}
            className="emoji-glyph focus-aura inline-flex h-[34px] w-full items-center justify-center rounded-[9px] text-[18px] leading-none transition-colors hover:bg-inset active:scale-95"
          >
            {entry.emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Transição Emoji<->Stickers igual à do Schedule (sugestões<->calendário):
 * mesma curva expo-out de 280ms também na altura do painel. */
const EMOJI_PANEL_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
/** Folga invisível para o anel de foco não ser cortado pelo overflow-hidden. */
const EMOJI_PANEL_CLIP_PAD = 3;

type EmojiTab = "emoji" | "stickers";

/** Voice-note limits (locked): auto-stop at 5 min, discard under 1 s. */
const VOICE_MAX_MS = 300_000;
const VOICE_MIN_MS = 1000;

/** Recording clock `m:ss` from the recorder's elapsed milliseconds. */
function formatVoiceElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export interface ConversationComposerHandle {
  focus: () => void;
  addFiles: (input: Iterable<File>) => Promise<void>;
  commitEdit: (messageId: string, text: string) => Promise<void>;
}

/** Imagem à espera de compressão (em fila ou a correr): não deixar enviar. */
function isCompressionBusy(a: PendingAttachment): boolean {
  return (
    a.kind === "image" &&
    (a.compression === "running" || (a.compress === true && a.compression === "idle"))
  );
}

interface ConversationComposerProps {
  conversation: Conversation;
  caps: Capability[];
  /** Sintaxe de formatação declarada pela extensão (ausente = sem ações). */
  formatting?: TextFormatting;
  columnClass: string;
  selfLabel: string;
  replyTarget: Message | null;
  editingId: string | null;
  editingTarget: Message | null;
  reduceMotion: boolean;
  onClearContext: () => void;
  onReplyConsumed: () => void;
  /** Repõe a resposta ao anular um envio pendente (se a mensagem ainda existir). */
  onRestoreReply?: (messageId: string) => void;
  onEditSaved: (messageId: string) => void;
  ref?: Ref<ConversationComposerHandle>;
}

export function ConversationComposer({
  conversation,
  caps,
  formatting,
  columnClass,
  selfLabel,
  replyTarget,
  editingId,
  editingTarget,
  reduceMotion,
  onClearContext,
  onReplyConsumed,
  onRestoreReply,
  onEditSaved,
  ref,
}: ConversationComposerProps) {
  const { t, language } = useI18n();
  const draft = useAppStore((s) => s.drafts[conversation.id] ?? "");
  const pending = useAppStore((s) => s.pendingSends[conversation.id] ?? null);
  const pendingInFlight = useAppStore((s) => {
    const entry = s.pendingSends[conversation.id];
    return entry ? Boolean(s.pendingSendInFlight[entry.id]) : false;
  });
  const now = useNow(pending ? 100 : 30_000);
  const allScheduled = useAppStore((s) => s.scheduledMessages);
  const scheduledInFlight = useAppStore((s) => s.scheduledInFlight);
  const setDraft = useAppStore((s) => s.setDraft);
  const draftSendAt = useAppStore((s) => s.draftSendAt[conversation.id] ?? null);
  const setDraftSendAt = useAppStore((s) => s.setDraftSendAt);
  const stopLocalTyping = useAppStore((s) => s.stopLocalTyping);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const editMessage = useAppStore((s) => s.editMessage);
  const scheduleMessage = useAppStore((s) => s.scheduleMessage);
  const rescheduleMessage = useAppStore((s) => s.rescheduleMessage);
  const cancelScheduled = useAppStore((s) => s.cancelScheduled);
  const sendScheduledNow = useAppStore((s) => s.sendScheduledNow);
  const queuePendingSend = useAppStore((s) => s.queuePendingSend);
  const cancelPendingSend = useAppStore((s) => s.cancelPendingSend);
  const sendPendingNow = useAppStore((s) => s.sendPendingNow);
  const pausePendingSend = useAppStore((s) => s.pausePendingSend);
  const resumePendingSend = useAppStore((s) => s.resumePendingSend);
  const appendJoinPending = useAppStore((s) => s.appendJoinPending);
  const syncJoinPendingHold = useAppStore((s) => s.syncJoinPendingHold);
  const undoSendSeconds = useComposerSettings((s) => s.undoSendSeconds);
  const joinShortMessages = useComposerSettings((s) => s.joinShortMessages);
  const scheduled = useMemo(
    () =>
      allScheduled
        .filter((entry) => entry.conversationId === conversation.id)
        .sort((a, b) => a.sendAt - b.sendAt),
    [allScheduled, conversation.id],
  );
  // Limite da extensão da conversa (fallback 10 MiB; teto de segurança da app).
  const imageLimitBytes = useAppStore((s) =>
    effectiveImageLimitBytes(
      s.extensions.find((e) => e.manifest.id === conversation.providerId)?.manifest.limits
        ?.imageBytes,
    ),
  );
  const imageMode = useMediaSettings((s) => s.imageMode);

  const rootRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const documentRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const stickerFileRef = useRef<HTMLInputElement>(null);
  const [sendPulsing, setSendPulsing] = useState(false);
  const sendPulseTimerRef = useRef<number | undefined>(undefined);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiTab, setEmojiTab] = useState<EmojiTab>("emoji");
  const emojiPickerBaseId = useId();
  const emojiTabId = `${emojiPickerBaseId}-tab-emoji`;
  const stickersTabId = `${emojiPickerBaseId}-tab-stickers`;
  const emojiPanelId = `${emojiPickerBaseId}-panel`;
  const emojiTabRefs = useRef<Record<EmojiTab, HTMLButtonElement | null>>({
    emoji: null,
    stickers: null,
  });
  /** Altura natural do painel ativo, para o popover esticar/encolher entre abas. */
  const [emojiPanelHeight, setEmojiPanelHeight] = useState<number | null>(null);
  const [emojiQuery, setEmojiQuery] = useState("");
  const [stickerQuery, setStickerQuery] = useState("");
  const [emojiCategory, setEmojiCategory] = useState<EmojiGroupId>("smileys");
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => loadRecentEmojis());
  // Catálogo completo (~4k emojis) só entra no bundle ao abrir o picker.
  const [emojiEntries, setEmojiEntries] = useState<EmojiEntry[] | null>(null);
  const emojiDataRequestedRef = useRef(false);
  // Virtualização da grelha (APP2): scrollTop/viewport do contentor e altura
  // do cabeçalho (recentes+rótulo) dentro do mesmo scroll.
  const emojiScrollRef = useRef<HTMLDivElement>(null);
  const emojiHeaderRef = useRef<HTMLDivElement>(null);
  const [emojiScrollTop, setEmojiScrollTop] = useState(0);
  const [emojiViewportHeight, setEmojiViewportHeight] = useState(248);
  const [emojiHeaderHeight, setEmojiHeaderHeight] = useState(0);
  /**
   * Carrega o catálogo uma única vez: no hover/foco do botão Smile (preload)
   * ou ao abrir o popover. O chunk exporta só a string crua; o JSON.parse
   * (parseEmojiData) corre DEPOIS do import resolver, adiado um frame para
   * a shell/skeleton pintar primeiro — nunca no module-eval.
   */
  const loadEmojiEntries = useCallback(() => {
    if (emojiDataRequestedRef.current) return;
    emojiDataRequestedRef.current = true;
    void import("../../../lib/emojiData.generated")
      .then((mod) => {
        const applyEntries = () => setEmojiEntries(parseEmojiData(mod.EMOJI_JSON));
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(applyEntries);
        } else {
          applyEntries();
        }
      })
      .catch(() => {
        emojiDataRequestedRef.current = false;
      });
  }, []);
  const stickers = useStickerLibrary((s) => s.stickers);
  const [stickerSaving, setStickerSaving] = useState(false);

  // Biblioteca local carregada sob demanda: só faz falta com o seletor aberto.
  useEffect(() => {
    if (!emojiOpen) return;
    void useStickerLibrary.getState().load();
    setEmojiQuery("");
    setStickerQuery("");
    setEmojiPanelHeight(null);
  }, [emojiOpen]);

  useEffect(() => {
    if (emojiOpen) loadEmojiEntries();
  }, [emojiOpen, loadEmojiEntries]);

  // Nova categoria/pesquisa/abertura: grelha volta ao topo.
  useEffect(() => {
    setEmojiScrollTop(0);
    const scroller = emojiScrollRef.current;
    if (scroller) {
      scroller.scrollTop = 0;
      if (scroller.clientHeight > 0) {
        setEmojiViewportHeight((prev) =>
          prev === scroller.clientHeight ? prev : scroller.clientHeight,
        );
      }
    }
  }, [emojiCategory, emojiQuery, emojiOpen]);

  // Altura real do cabeçalho dentro do scroll (recentes ≤16 + rótulo da
  // categoria), para descontar ao scrollTop na janela da grelha.
  useLayoutEffect(() => {
    const height = emojiHeaderRef.current?.offsetHeight ?? 0;
    setEmojiHeaderHeight((prev) => (prev === height ? prev : height));
  }, [emojiOpen, emojiCategory, emojiQuery, emojiEntries, recentEmojis]);

  // Índice de pesquisa só é construído na primeira pesquisa (não ao abrir).
  const emojiSearchIndexRef = useRef<EmojiSearchItem[] | null>(null);
  const emojiSearchResults = useMemo(() => {
    if (!emojiQuery.trim() || !emojiEntries) return [];
    emojiSearchIndexRef.current ??= buildEmojiSearchIndex(emojiEntries);
    return searchEmojiIndex(emojiSearchIndexRef.current, emojiQuery);
  }, [emojiEntries, emojiQuery]);
  const categoryEmojis = useMemo(
    () =>
      emojiEntries
        ? emojiEntries.filter(
            (entry) =>
              entry.group === emojiCategory &&
              !containsSkinToneModifier(entry.emoji),
          )
        : [],
    [emojiEntries, emojiCategory],
  );
  // Stickers recentes derivam do touch() já existente (lastUsedAt/useCount).
  const recentStickers = useMemo(
    () => stickers.filter((sticker) => sticker.useCount > 0).slice(0, 16),
    [stickers],
  );
  const filteredStickers = useMemo(
    () =>
      stickerQuery.trim()
        ? stickers.filter((sticker) => matchesSearchQuery(sticker.name, stickerQuery))
        : stickers,
    [stickers, stickerQuery],
  );
  // Painel ativo medido sem transforms (offsetHeight), como no Schedule: só o
  // painel da aba atualizada atualiza a altura alvo do contentor animado.
  const activeEmojiTabRef = useRef(emojiTab);
  activeEmojiTabRef.current = emojiTab;
  const observeEmojiPanel = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const measure = () => {
      if (activeEmojiTabRef.current === node.dataset.tab) {
        setEmojiPanelHeight(node.offsetHeight);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  function handleEmojiTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const next: EmojiTab =
      event.key === "ArrowLeft" || event.key === "Home" ? "emoji" : "stickers";
    setEmojiTab(next);
    emojiTabRefs.current[next]?.focus();
  }

  const [trayOpen, setTrayOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [formatMenu, setFormatMenu] = useState<{
    start: number;
    end: number;
    x: number;
    y: number;
    width?: number;
    height?: number;
    autoFocus?: boolean;
  } | null>(null);
  const [formatPrompt, setFormatPrompt] = useState<{
    span: FormatSpan;
    anchor: { x: number; y: number };
  } | null>(null);
  const formatPromptTimerRef = useRef<number | undefined>(undefined);
  const formatKnownSpansRef = useRef<Set<string>>(new Set());
  const formatKnownSpansListRef = useRef<FormatSpan[]>([]);
  const formatLastDraftRef = useRef(draft);
  const formatPromptButtonRef = useRef<HTMLButtonElement | null>(null);
  const handleSpellOpenChange = useCallback((isOpen: boolean) => {
    if (!isOpen) return;
    window.clearTimeout(formatPromptTimerRef.current);
    setFormatPrompt(null);
  }, []);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const mountedRef = useRef(true);
  const compressionControllersRef = useRef<Map<string, AbortController>>(new Map());
  const compressionTokensRef = useRef<Map<string, number>>(new Map());
  const compressionQueueRef = useRef<Promise<void>>(Promise.resolve());
  const sendInFlightRef = useRef(false);
  const cancelledPendingRef = useRef(false);
  const hadPendingRef = useRef(false);
  const pendingId = pending?.id ?? null;
  const pendingJoinId = pending?.source === "join" ? pending.id : null;

  // --- Voice recording -----------------------------------------------------
  // Click-to-toggle (not hold-to-talk): start() asks for the microphone
  // (state stays "idle" while permission is pending, hence the local
  // `voiceStarting` busy flag that swaps the textarea for the recording
  // bar immediately). Stop never sends directly — the recording becomes a
  // pending attachment chip and goes out with the normal Send.
  const {
    state: voiceState,
    elapsedMs: voiceElapsedMs,
    levelRef: voiceLevelRef,
    paused: voicePaused,
    canPause: voiceCanPause,
    pause: pauseVoiceRecording,
    resume: resumeVoiceRecording,
    start: startVoiceRecording,
    stop: stopVoiceRecording,
    cancel: cancelVoiceRecording,
  } = useVoiceRecorder();
  const [voiceStarting, setVoiceStarting] = useState(false);
  const voiceHostRef = useRef<HTMLDivElement>(null);
  const voiceFinalizingRef = useRef(false);
  const voiceConversationRef = useRef(conversation.id);
  const voiceSupported = caps.includes("voiceNotes");
  const mediaSupported = caps.includes("media");
  const canSendTextCapability =
    caps.includes("sendText") && !conversation.blocked && !conversation.sendRestriction;
  // Sem `media` a aba Stickers nem existe (são anexos): volta a Emoji.
  useEffect(() => {
    if (!mediaSupported && emojiTab === "stickers") setEmojiTab("emoji");
  }, [mediaSupported, emojiTab]);
  const showVoiceUI = voiceStarting || voiceState !== "idle";
  const editorHostRef = useRef<HTMLDivElement>(null);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [editorOverflowing, setEditorOverflowing] = useState(false);
  const editorVoiceRef = useRef(showVoiceUI);
  editorVoiceRef.current = showVoiceUI;

  // A mesma textarea permanece montada: preserva seleção, corretor e scroll.
  // Durante a gravação, a altura atual é congelada, incluindo modo expandido.
  useLayoutEffect(() => {
    const node = textareaRef.current;
    const host = editorHostRef.current;
    if (!node || !host) return;
    let frame = 0;
    const resize = () => {
      if (editorVoiceRef.current) return;
      const css = getComputedStyle(node);
      const line = parseFloat(css.lineHeight) || 21;
      const padding = (parseFloat(css.paddingTop) || 0) + (parseFloat(css.paddingBottom) || 0);
      const minimum = Math.ceil(line * 2 + padding);
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const maximum = Math.max(minimum, Math.min(editorExpanded ? 440 : 192, viewport * (editorExpanded ? 0.55 : 0.30)));
      const previousScroll = node.scrollTop;
      node.style.height = '0px';
      const natural = node.scrollHeight;
      const height = Math.max(minimum, Math.min(natural, maximum));
      node.style.boxSizing = 'border-box';
      node.style.height = `${height}px`;
      node.style.overflowY = natural > height + 1 ? 'auto' : 'hidden';
      node.scrollTop = previousScroll;
      host.style.height = `${height}px`;
      setEditorOverflowing(natural > Math.min(192, viewport * 0.30) + 1);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    };
    resize();
    let lastWidth = host.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const width = host.getBoundingClientRect().width;
      if (Math.abs(width - lastWidth) > 0.5) {
        lastWidth = width;
        schedule();
      }
    });
    observer.observe(host);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, [draft, editorExpanded, showVoiceUI, conversation.id]);

  useEffect(() => {
    setEditorExpanded(false);
  }, [conversation.id]);

  function toastVoiceRecorderError(error: unknown) {
    if (error instanceof VoiceRecorderError) {
      toast(
        t(
          error.code === "denied"
            ? "chat.voiceMicDenied"
            : error.code === "unsupported"
              ? "chat.voiceNoteUnsupported"
              : "chat.voiceMicUnavailable",
        ),
      );
      return;
    }
    toast(t("chat.voiceMicUnavailable"));
  }

  const discardVoiceRecording = useCallback(() => {
    cancelVoiceRecording();
    setVoiceStarting(false);
    voiceFinalizingRef.current = false;
  }, [cancelVoiceRecording]);

  /** Stop -> pending chip (never an immediate send). Too-short recordings
   *  are discarded before any object URL exists; the draft is untouched. */
  const finalizeVoiceRecording = useCallback(
    async (maxReached = false) => {
      if (voiceFinalizingRef.current) return;
      voiceFinalizingRef.current = true;
      let processed = false;
      try {
        const result = await stopVoiceRecording();
        if (!result) return;
        processed = true;
        if (result.durationMs < VOICE_MIN_MS) {
          toast(t("chat.voiceTooShort"));
          return;
        }
        setAttachments((prev) => [...prev, pendingFromVoice(result)]);
        if (maxReached) toast(t("chat.voiceMaxReached"));
      } catch (error) {
        toastVoiceRecorderError(error);
      } finally {
        voiceFinalizingRef.current = false;
        if (processed) focusComposer();
      }
    },
    // toastVoiceRecorderError/focusComposer are component-scope declarations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stopVoiceRecording, t],
  );

  async function handleStartVoiceRecording() {
    // Only reachable when the capability is present: without `voiceNotes`
    // the mic button is not rendered at all (see the left cluster below).
    // During a pending (undo/join) send the composer snapshot is closed,
    // like addFiles; the recording bar itself takes over while recording.
    if (!voiceSupported || pending || voiceStarting || voiceState !== "idle") return;
    setTrayOpen(false);
    setEmojiOpen(false);
    setFormatMenu(null);
    setFormatPrompt(null);
    clearFormatPromptTimer();
    stopLocalTyping(conversation.id);
    setVoiceStarting(true);
    try {
      await startVoiceRecording();
    } catch (error) {
      toastVoiceRecorderError(error);
    } finally {
      setVoiceStarting(false);
    }
  }

  // Voice vapor: while recording, mark the composer host and write the
  // live level into --voice-level every frame via rAF (no setState — the
  // CSS calc() reads animate the glow). Cleaned up on stop/cancel, on
  // conversation switch (below) and on unmount.
  useEffect(() => {
    const host = voiceHostRef.current;
    if (!host) return;
    if (voiceState === "idle") {
      delete host.dataset.recording;
      delete host.dataset.paused;
      host.style.removeProperty("--voice-level");
      return;
    }
    host.dataset.recording = "true";
    if (voicePaused) host.dataset.paused = "true";
    else delete host.dataset.paused;
    host.style.setProperty("--voice-level", "0");
    let rafId = 0;
    const tick = () => {
      const level = Math.min(1, Math.max(0, voiceLevelRef.current || 0));
      host.style.setProperty("--voice-level", level.toFixed(3));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      delete host.dataset.recording;
      delete host.dataset.paused;
      host.style.removeProperty("--voice-level");
    };
  }, [voiceState, voiceLevelRef, voicePaused]);

  // Auto-stop at the 5-minute cap, finalizing exactly like the terminate
  // button on the recording bar (plus the max-reached toast).
  useEffect(() => {
    if (voiceState !== "recording" || voiceElapsedMs < VOICE_MAX_MS) return;
    void finalizeVoiceRecording(true);
  }, [voiceElapsedMs, voiceState, finalizeVoiceRecording]);

  // Switching conversation or unmounting cancels any live recording
  // silently — no chip, no toast; the draft of the other conversation is
  // untouched. (The recorder hook also cancels on unmount.)
  useEffect(() => {
    if (voiceConversationRef.current === conversation.id) return;
    voiceConversationRef.current = conversation.id;
    discardVoiceRecording();
    const host = voiceHostRef.current;
    if (host) {
      delete host.dataset.recording;
      delete host.dataset.paused;
      host.style.removeProperty("--voice-level");
    }
  }, [conversation.id, discardVoiceRecording]);
  useEffect(() => () => cancelVoiceRecording(), [cancelVoiceRecording]);

  // Ao voltar a uma conversa com "Juntar envio" ativo e uma linha já escrita
  // no rascunho, a contagem fica à espera dessa linha (não dispara a meio).
  useEffect(() => {
    if (!pendingJoinId) return;
    syncJoinPendingHold(conversation.id, draft.trim().length > 0);
    // Só na entrada/remontagem: as alterações seguintes passam por handleDraftChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingJoinId, conversation.id, syncJoinPendingHold]);

  useEffect(
    () => () => {
      window.clearTimeout(sendPulseTimerRef.current);
      window.clearTimeout(formatPromptTimerRef.current);
    },
    [],
  );

  // Ao entrar um pendente, fecha menus abertos: as ações do composer passam a
  // ser as da pill (editar, pausar, enviar já, anular).
  useEffect(() => {
    if (!pendingId) return;
    setTrayOpen(false);
    setEmojiOpen(false);
    setScheduleOpen(false);
    setRescheduleId(null);
  }, [pendingId]);

  // Quando um pendente desaparece sem ter sido anulado (envio automático,
  // "Enviar já" ou tick), a resposta pendente considera-se consumida.
  useEffect(() => {
    const hasPending = Boolean(pending);
    if (hadPendingRef.current && !hasPending) {
      const wasCancelled = cancelledPendingRef.current;
      cancelledPendingRef.current = false;
      if (!wasCancelled) onReplyConsumed();
    }
    hadPendingRef.current = hasPending;
  }, [pending, onReplyConsumed]);

  // Object URLs de preview só vivem enquanto o composer as referencia; ao
  // desmontar também cancela compressões pendentes/em curso.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const controller of compressionControllersRef.current.values()) controller.abort();
      compressionControllersRef.current.clear();
      for (const a of attachmentsRef.current) {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
        if (a.originalPreviewUrl && a.originalPreviewUrl !== a.previewUrl) {
          URL.revokeObjectURL(a.originalPreviewUrl);
        }
      }
    };
  }, []);

  function focusComposer() {
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function pulseSendButton() {
    window.clearTimeout(sendPulseTimerRef.current);
    setSendPulsing(true);
    sendPulseTimerRef.current = window.setTimeout(() => setSendPulsing(false), 190);
  }

  async function commitEdit(messageId: string, text: string) {
    pulseSendButton();
    const result = await editMessage(conversation.id, messageId, text);
    if (result.ok) onEditSaved(messageId);
    // Falha: mantém o editor e o draft; a bolha mostra o erro + Retry e o
    // texto antigo volta com um rewind curto.
  }

  const hasPendingError = attachments.some(
    (a) => Boolean(a.error) || (a.kind === "image" && (isCompressionBusy(a) || (a.sizeBytes ?? 0) > imageLimitBytes)),
  );
  const scheduleExpired = draftSendAt != null && draftSendAt <= now;
  // Bridge v1.8: defesa para além da pane (que já troca o composer pela barra
  // de só-leitura) — sem `sendText` nada sai, e cada anexo pendente pede a sua
  // capacidade (`media`, ou `voiceNotes` para notas de voz).
  const attachmentsAllowed = attachments.every((a) =>
    a.kind === "voice" ? caps.includes("voiceNotes") : caps.includes("media"),
  );
  const canSend =
    canSendTextCapability &&
    attachmentsAllowed &&
    !hasPendingError &&
    !scheduleExpired &&
    (draft.trim().length > 0 || attachments.length > 0);
  // O lightbox deriva do anexo atual: se a compressão terminar com o preview
  // aberto, mostra logo o resultado que vai ser enviado; se o anexo sair, fecha.
  const lightboxItem = lightboxId ? attachments.find((a) => a.id === lightboxId) : undefined;
  const lightboxImage: LightboxImage | null = lightboxItem?.previewUrl
    ? { url: lightboxItem.previewUrl, name: lightboxItem.name, meta: lightboxItem.meta }
    : null;

  function nextCompressionToken(id: string): number {
    const token = (compressionTokensRef.current.get(id) ?? 0) + 1;
    compressionTokensRef.current.set(id, token);
    return token;
  }

  function cancelCompression(id: string) {
    nextCompressionToken(id);
    compressionControllersRef.current.get(id)?.abort();
    compressionControllersRef.current.delete(id);
  }

  /** O preview atual só é revogável se for o comprimido (diferente do original). */
  function revokeCompressedPreview(item: PendingAttachment) {
    if (
      item.previewUrl &&
      item.originalPreviewUrl &&
      item.previewUrl !== item.originalPreviewUrl
    ) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }

  function revokePendingUrls(item: PendingAttachment) {
    const urls = new Set<string>();
    if (item.previewUrl) urls.add(item.previewUrl);
    if (item.originalPreviewUrl) urls.add(item.originalPreviewUrl);
    for (const url of urls) URL.revokeObjectURL(url);
  }

  /** Fila sequencial (uma compressão de cada vez); token + AbortController por
   *  imagem garantem que só a última intenção (marcar/desmarcar/remover) vence. */
  function startCompression(item: PendingAttachment, limitBytes: number) {
    if (!item.sourceFile) return;
    const id = item.id;
    compressionControllersRef.current.get(id)?.abort();
    const controller = new AbortController();
    compressionControllersRef.current.set(id, controller);
    const token = nextCompressionToken(id);
    setAttachments((prev) =>
      prev.map((a) =>
        a.id === id
          ? { ...a, compress: true, compression: "running", compressionError: undefined }
          : a,
      ),
    );
    const preset = useMediaSettings.getState().imagePreset;
    const task = async () => {
      if (controller.signal.aborted || compressionTokensRef.current.get(id) !== token) return;
      try {
        // `item` é o snapshot capturado ao iniciar: não depender do ref antes
        // do próximo render (itens acabados de anexar ainda não estão lá).
        const outcome = await compressPendingAttachment(item, {
          limitBytes,
          preset,
          signal: controller.signal,
          translate: t,
        });
        if (controller.signal.aborted || compressionTokensRef.current.get(id) !== token) {
          if (outcome.createdPreviewUrl) URL.revokeObjectURL(outcome.createdPreviewUrl);
          return;
        }
        // Substituiu o preview (comprimido ou restaurado): liberta o comprimido anterior.
        revokeCompressedPreview(item);
        setAttachments((prev) => prev.map((a) => (a.id === id ? outcome.attachment : a)));
      } catch (error) {
        if (
          isAbortError(error) ||
          controller.signal.aborted ||
          compressionTokensRef.current.get(id) !== token
        ) {
          return;
        }
        revokeCompressedPreview(item);
        const failed: PendingAttachment = {
          ...restorePendingOriginal(item),
          compress: true,
          compression: "failed",
          compressionError: t("chat.compressFailed"),
        };
        setAttachments((prev) => prev.map((a) => (a.id === id ? failed : a)));
      } finally {
        if (compressionControllersRef.current.get(id) === controller) {
          compressionControllersRef.current.delete(id);
        }
      }
    };
    compressionQueueRef.current = compressionQueueRef.current.then(task, task);
  }

  function handleToggleCompress(id: string, checked: boolean) {
    const latest = attachmentsRef.current.find((a) => a.id === id);
    if (
      !latest ||
      latest.kind !== "image" ||
      latest.error ||
      !latest.compression ||
      latest.compression === "skipped"
    ) {
      return;
    }
    if (checked) {
      startCompression(latest, imageLimitBytes);
      return;
    }
    cancelCompression(id);
    revokeCompressedPreview(latest);
    const restored: PendingAttachment = {
      ...restorePendingOriginal(latest),
      compress: false,
      compression: "idle",
      compressionError: undefined,
    };
    setAttachments((prev) => prev.map((a) => (a.id === id ? restored : a)));
  }

  async function handleSend(forceNow = false) {
    if (!canSendTextCapability) return;
    const canSendNow =
      attachmentsAllowed &&
      !hasPendingError &&
      (draft.trim().length > 0 || attachments.length > 0);
    if ((!canSend && !(forceNow && canSendNow)) || sendInFlightRef.current) return;
    clearFormatPromptTimer();
    setFormatPrompt(null);
    if (editingId) {
      stopLocalTyping(conversation.id);
      await commitEdit(editingId, textForSend(draft.trim()));
      return;
    }
    pulseSendButton();
    const text = textForSend(draft.trim());
    const attachmentsToSend = attachments;
    const hasVoiceAttachment = attachmentsToSend.some((a) => a.kind === "voice");
    // WhatsApp-style push-to-talk audio cannot carry a caption: a voice
    // note is sent alone (empty text) and the draft text stays in the
    // composer for the next message instead of being sent as its caption
    // or cleared. The schedule/join/undo branches below are skipped for
    // voice (they clear or restore the draft), so it goes out directly
    // with preserveDraft — sent pendings are still cleared/revoked below.
    const textToSend = hasVoiceAttachment ? "" : text;
    // Enter envia sempre já; só o botão Enviar honra a hora escolhida.
    const sendAt = forceNow ? null : draftSendAt;
    sendInFlightRef.current = true;
    try {
      let wireAttachments: AttachmentRef[] | undefined;
      try {
        wireAttachments = attachmentsToSend.length
          ? await Promise.all(attachmentsToSend.map((item) => toAttachmentRef(item)))
          : undefined;
      } catch {
        toast(t("chat.fileUnreadable"));
        return;
      }
      // Se o utilizador removeu/anexou/toggle durante a leitura dos bytes,
      // não envies nada com o snapshot antigo: deixa-o premir Enviar outra vez.
      if (attachmentsRef.current !== attachmentsToSend) return;
      const replyTo = replyTarget
        ? {
            id: replyTarget.id,
            author: replyTarget.side === "in" ? replyTarget.authorName : selfLabel,
            text: visibleMessageText(replyTarget) ?? "",
          }
        : undefined;
      // O Send é o único commit: sem hora envia já; com hora agenda para então.
      if (sendAt != null && !hasVoiceAttachment) {
        if (sendAt <= Date.now()) {
          toast(t("schedule.errorPast"));
          return;
        }
        const entry = scheduleMessage(conversation.id, {
          text,
          sendAt,
          replyTo,
          attachments: wireAttachments,
        });
        if (!entry) return;
        setDraft(conversation.id, "");
        onReplyConsumed();
        toast(t("chat.messageScheduled"), {
          description: `${conversation.title} · ${formatScheduleLabel(sendAt, Date.now(), language)}`,
        });
      } else if (
        !hasVoiceAttachment &&
        draftSendAt == null &&
        caps.includes("sendText") &&
        joinShortMessages &&
        isJoinShortCandidate({
          text,
          attachmentCount: wireAttachments?.length ?? 0,
          hasReply: Boolean(replyTo),
          hasSchedule: draftSendAt != null,
          editing: Boolean(editingId),
        })
      ) {
        // Juntar envio: a linha curta fica em buffer (pill) e o composer fica
        // livre para a próxima; Enter volta a juntar ou envia já se estiver vazio.
        const entry = queuePendingSend(conversation.id, {
          text,
          delayMs: JOIN_SEND_HOLD_MS,
          source: "join",
        });
        if (!entry) return;
        cancelledPendingRef.current = false;
        setDraft(conversation.id, "");
        setLightboxId(null);
        return;
      } else if (!hasVoiceAttachment && undoSendSeconds > 0) {
        // Anular envio: o rascunho fica intacto (só sai no envio real) e os
        // previews passam a ser propriedade do pendente — não são revogados.
        const entry = queuePendingSend(conversation.id, {
          text,
          replyTo,
          attachments: wireAttachments,
          delayMs: undoSendSeconds * 1000,
          source: "undo",
        });
        if (!entry) return;
        cancelledPendingRef.current = false;
        attachmentsRef.current = [];
        setAttachments([]);
        setLightboxId(null);
        return;
      } else {
        await sendMessage(
          conversation.id,
          { text: textToSend, replyTo, attachments: wireAttachments },
          // Voice-only send: keep the untouched draft (and its schedule)
          // in the composer; sent pendings clear/revoke just below.
          hasVoiceAttachment ? { preserveDraft: true } : undefined,
        );
        onReplyConsumed();
      }
      // Revoga previews que já não estão referenciados por nenhuma mensagem
      // (a bridge devolveu url própria, ou o envio falhou sem bolha otimista);
      // os que a bolha ainda usa ficam vivos para o Retry.
      const liveUrls = new Set(
        (useAppStore.getState().messages[conversation.id] ?? []).flatMap((m) =>
          (m.attachments ?? []).map((a) => a.url).filter((url): url is string => Boolean(url)),
        ),
      );
      for (const a of attachmentsToSend) {
        const urls = new Set<string>();
        if (a.previewUrl) urls.add(a.previewUrl);
        if (a.originalPreviewUrl) urls.add(a.originalPreviewUrl);
        for (const url of urls) {
          if (!liveUrls.has(url)) URL.revokeObjectURL(url);
        }
      }
      setAttachments([]);
    } finally {
      sendInFlightRef.current = false;
    }
  }

  const formatReadOnly = pending?.source === "undo" || pendingInFlight;
  const formattingCheckEnabled = useFormattingSettings((state) => state.formattingCheck);
  const formattingAvailable = hasTextFormatting(formatting);
  const formattingCheckActive = formattingAvailable && formattingCheckEnabled;
  const formattingHasEscape =
    formattingCheckActive && getTextFormattingEscape(formatting) !== null;

  useEffect(() => {
    if (formatReadOnly) setFormatMenu(null);
  }, [formatReadOnly]);

  // Ao trocar de conversa/mensagem em edição, os spans já existentes não devem
  // disparar o popover de sugestão (só o que o utilizador acaba de escrever).
  useEffect(() => {
    window.clearTimeout(formatPromptTimerRef.current);
    setFormatPrompt(null);
    setFormatMenu(null);
    formatLastDraftRef.current = draft;
    const initialSpans = formattingCheckActive ? findFormattingSpans(draft, formatting) : [];
    formatKnownSpansRef.current = new Set(initialSpans.map((span) => span.key));
    formatKnownSpansListRef.current = initialSpans;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id, editingId, formattingCheckActive, formatting]);

  useEffect(() => {
    if (!formatPrompt) return;
    if (formatReadOnly || pending) {
      setFormatPrompt(null);
      window.clearTimeout(formatPromptTimerRef.current);
    }
  }, [formatPrompt, formatReadOnly, pending]);

  useEffect(() => {
    if (draft) return;
    window.clearTimeout(formatPromptTimerRef.current);
    setFormatPrompt(null);
    formatKnownSpansRef.current = new Set();
    formatKnownSpansListRef.current = [];
    formatLastDraftRef.current = "";
  }, [draft]);

  /** Atalhos de teclado (Ctrl/Cmd+B, I, E, Shift+X, Shift+9) no composer. */
  function applyFormatShortcut(format: TextFormat): boolean {
    if (!formattingAvailable || formatReadOnly || !formatting) return false;
    const rule = getTextFormattingRules(formatting)[format];
    if (!rule) return false;
    const current = useAppStore.getState().drafts[conversation.id] ?? "";
    const node = textareaRef.current;
    let start = node?.selectionStart ?? current.length;
    let end = node?.selectionEnd ?? current.length;
    if (end <= start) {
      const wordRe = /[\p{L}\p{N}_'-]+/gu;
      let word: { start: number; end: number } | null = null;
      let match: RegExpExecArray | null;
      while ((match = wordRe.exec(current))) {
        const wordStart = match.index;
        const wordEnd = wordStart + match[0].length;
        if (start >= wordStart && start <= wordEnd) {
          word = { start: wordStart, end: wordEnd };
          break;
        }
        if (wordStart > start) break;
      }
      if (word) {
        start = word.start;
        end = word.end;
      } else if (rule.type === "wrap") {
        const next = current.slice(0, start) + rule.start + rule.end + current.slice(start);
        const caret = start + rule.start.length;
        handleDraftChange(next);
        setFormatMenu(null);
        clearFormatPromptTimer();
        setFormatPrompt(null);
        formatLastDraftRef.current = next;
        const nextSpans = findFormattingSpans(next, formatting);
        formatKnownSpansRef.current = new Set(nextSpans.map((span) => span.key));
        formatKnownSpansListRef.current = nextSpans;
        window.requestAnimationFrame(() => {
          const target = textareaRef.current;
          if (!target) return;
          target.focus({ preventScroll: true });
          target.setSelectionRange(caret, caret);
        });
        return true;
      } else {
        return false;
      }
    }
    const result = applyTextFormat(current, start, end, format, formatting);
    if (result.text !== current) {
      handleDraftChange(result.text);
      clearFormatPromptTimer();
      setFormatPrompt(null);
      formatLastDraftRef.current = result.text;
      const resultSpans = findFormattingSpans(result.text, formatting);
      formatKnownSpansRef.current = new Set(resultSpans.map((span) => span.key));
      formatKnownSpansListRef.current = resultSpans;
    }
    setFormatMenu(null);
    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus({ preventScroll: true });
      target.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
    return true;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (formattingAvailable && !formatReadOnly && (event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      const rules = getTextFormattingRules(formatting);
      let shortcut: TextFormat | null = null;
      if (event.shiftKey) {
        if (key === "x" || key === "s") shortcut = "strikethrough";
        else if (event.code === "Digit9" || key === "(") shortcut = "quote";
        else if (key === "e" || key === "c") shortcut = "code";
      } else if (key === "b") {
        shortcut = "bold";
      } else if (key === "i") {
        shortcut = "italic";
      } else if (key === "e") {
        shortcut = "code";
      }
      if (shortcut && rules[shortcut]) {
        event.preventDefault();
        event.stopPropagation();
        applyFormatShortcut(shortcut);
        return;
      }
    }
    if (event.key === "Tab" && !event.shiftKey && formatPrompt) {
      event.preventDefault();
      event.stopPropagation();
      handleRemoveFormatting();
      return;
    }
    if (
      formattingAvailable &&
      !formatReadOnly &&
      (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      const el = event.currentTarget;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      if (end > start && draft.slice(start, end).trim()) {
        event.preventDefault();
        const rect = el.getBoundingClientRect();
        setFormatMenu({ start, end, x: rect.left + 24, y: rect.top + 20, autoFocus: true });
        return;
      }
    }
    if (pending) {
      // Undo-send: o texto está em leitura; Enter envia já. Juntar envio:
      // Enter com linha escrita junta-a como parágrafo; vazio envia o combinado.
      if (pending.source === "undo" && event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void handleSendPendingNow();
      } else if (pending.source === "join" && event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (pendingInFlight) return;
        if (draft.trim()) handleAppendJoinDraft();
        else void handleSendPendingNow();
      }
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend(true);
    }
  }

  // Esc anula enquanto houver um pendente, mesmo quando o foco está no X da
  // pill (o Tooltip Radix consome o Esc) ou fora do composer. É capturado na
  // janela para chegar antes do Tooltip; diálogos/menus e outros campos
  // editáveis ficam com o Esc para si.
  useEffect(() => {
    if (!pending || pendingInFlight) return;
    function onEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"]',
        )
      ) {
        return;
      }
      const editable = target?.closest('input, textarea, select, [contenteditable="true"]');
      if (editable && editable !== textareaRef.current) return;
      event.preventDefault();
      event.stopPropagation();
      handleCancelPending("restore");
    }
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [pending, pendingInFlight]);

  function handleDraftChange(next: string) {
    if (!pending) {
      setDraft(conversation.id, next);
      return;
    }
    if (pending.source === "join") {
      // A linha seguinte fica no textarea (por confirmar): enquanto existir,
      // o buffer espera; ao juntar com Enter ou apagar, a contagem corre.
      if (pendingInFlight) return;
      setDraft(conversation.id, next);
      syncJoinPendingHold(conversation.id, next.trim().length > 0);
    }
    // Undo-send: o texto está bloqueado até editar/anular.
  }

  /** Escapa no envio marcadores soltos ou manuais que não formam formatação. */
  function textForSend(raw: string): string {
    if (!formattingCheckActive) return raw;
    return escapeFormattingForSend(raw, formatting);
  }

  function clearFormatPromptTimer() {
    window.clearTimeout(formatPromptTimerRef.current);
  }

  /** Âncora do hint: por cima da parte visível do texto formatado. */
  function formatPromptAnchor(span: FormatSpan): { x: number; y: number } {
    const bounds = textareaRef.current?.getBoundingClientRect();
    const clampX = (value: number) => {
      if (!bounds) return value;
      const inset = Math.min(88, bounds.width / 2);
      return Math.min(Math.max(value, bounds.left + inset), bounds.right - inset);
    };
    const root = rootRef.current;
    if (root) {
      const visible: Array<{ left: number; right: number; top: number; bottom: number }> = [];
      root.querySelectorAll<HTMLElement>("[data-rich-from][data-rich-to]").forEach((node) => {
        const from = Number(node.dataset.richFrom);
        const to = Number(node.dataset.richTo);
        if (!Number.isFinite(from) || !Number.isFinite(to)) return;
        if (from >= span.contentEnd || to <= span.contentStart) return;
        const rect = node.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) return;
        const left = bounds ? Math.max(rect.left, bounds.left + 8) : rect.left;
        const right = bounds ? Math.min(rect.right, bounds.right - 8) : rect.right;
        const top = bounds ? Math.max(rect.top, bounds.top + 4) : rect.top;
        const bottom = bounds ? Math.min(rect.bottom, bounds.bottom - 4) : rect.bottom;
        if (right > left && bottom > top) visible.push({ left, right, top, bottom });
      });
      if (visible.length > 0) {
        visible.sort((a, b) => a.top - b.top || a.left - b.left);
        const firstTop = visible[0]!.top;
        const line = visible.filter((rect) => rect.top - firstTop < 4);
        const left = Math.min(...line.map((rect) => rect.left));
        const right = Math.max(...line.map((rect) => rect.right));
        return { x: clampX((left + right) / 2), y: firstTop };
      }
    }
    if (bounds) {
      return { x: clampX(bounds.left + bounds.width / 2), y: bounds.top };
    }
    return { x: 0, y: 0 };
  }

  // Mantém o hint preso ao texto visível quando o composer faz scroll ou resize.
  useEffect(() => {
    if (!formatPrompt) return;
    const update = () => {
      setFormatPrompt((prev) =>
        prev ? { ...prev, anchor: formatPromptAnchor(prev.span) } : prev,
      );
    };
    window.addEventListener("resize", update);
    const media = textareaRef.current;
    media?.addEventListener("scroll", update, { passive: true });
    return () => {
      window.removeEventListener("resize", update);
      media?.removeEventListener("scroll", update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formatPrompt?.span.key]);

  // `Tab` aceita/remove a formatação rapidamente, mesmo que o foco tenha
  // saído do textarea (por exemplo, após clicar no próprio hint).
  useEffect(() => {
    if (!formatPrompt) return;
    const onKeyDownCapture = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== "Tab" ||
        event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      handleRemoveFormatting();
    };
    window.addEventListener("keydown", onKeyDownCapture, true);
    return () => window.removeEventListener("keydown", onKeyDownCapture, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formatPrompt]);

  /**
   * Ao concluir uma formatação escrita à mão, o preview rico já a mostra e,
   * após uma pausa curta, surge o hint para a remover. Aplicações feitas pela
   * toolbar de seleção não passam por aqui (não mostram hint).
   */
  function noteFormattingInput(next: string) {
    if (!formattingCheckActive || !formattingHasEscape || formatReadOnly || pending) return;
    const previous = formatLastDraftRef.current;
    formatLastDraftRef.current = next;
    clearFormatPromptTimer();
    setFormatPrompt(null);
    if (!next.trim()) {
      formatKnownSpansRef.current = new Set();
      formatKnownSpansListRef.current = [];
      return;
    }
    if (next.length <= previous.length) {
      const nextSpans = findFormattingSpans(next, formatting);
      formatKnownSpansRef.current = new Set(nextSpans.map((span) => span.key));
      formatKnownSpansListRef.current = nextSpans;
      return;
    }
    const snapshot = next;
    formatPromptTimerRef.current = window.setTimeout(() => {
      if (useAppStore.getState().drafts[conversation.id] !== snapshot) return;
      const spans = findFormattingSpans(snapshot, formatting);
      const settled = spans.filter(
        (span) =>
          !(
            span.formats.length === 1 &&
            span.formats[0] === "quote" &&
            snapshot.slice(span.contentStart, span.contentEnd).trim().length < 2
          ),
      );
      const fresh = settled.filter((span) => !formatKnownSpansRef.current.has(span.key));
      const previousSpans = formatKnownSpansListRef.current;
      formatKnownSpansRef.current = new Set(settled.map((span) => span.key));
      formatKnownSpansListRef.current = settled;
      if (fresh.length === 0) return;
      fresh.sort((a, b) => b.end - a.end || a.start - b.start);
      const target = fresh.find((span) => {
        const signature = span.formats.join("+");
        return !previousSpans.some(
          (old) =>
            old.formats.join("+") === signature &&
            old.contentStart < span.contentEnd &&
            old.contentEnd > span.contentStart,
        );
      });
      if (!target) return;
      setFormatPrompt({ span: target, anchor: formatPromptAnchor(target) });
    }, 550);
  }

  /** Remove a formatação escapando os marcadores (ex.: `**olá**` -> `\*\*olá\*\*`). */
  function handleRemoveFormatting() {
    if (!formatPrompt) return;
    const escapeChar = getTextFormattingEscape(formatting);
    if (!escapeChar) return;
    const current = useAppStore.getState().drafts[conversation.id] ?? draft;
    const { span } = formatPrompt;
    const spans = findFormattingSpans(current, formatting);
    const escapable = getTextFormattingEscapableChars(formatting);
    const blockSpans = spans.filter(
      (candidate) => candidate.start >= span.start && candidate.end <= span.end,
    );
    const rawRanges = (blockSpans.length > 0 ? blockSpans : [span]).flatMap(
      (candidate) => candidate.markerRanges,
    );
    const insertions: number[] = [];
    const seen = new Set<number>();
    for (const range of rawRanges) {
      const start = Math.max(0, range.start);
      const end = Math.min(current.length, range.end);
      for (let i = start; i < end; i++) {
        if (escapable.has(current[i]!) && !seen.has(i)) {
          seen.add(i);
          insertions.push(i);
        }
      }
    }
    insertions.sort((a, b) => a - b);
    let next = "";
    let cursor = 0;
    for (const position of insertions) {
      next += current.slice(cursor, position) + escapeChar;
      cursor = position;
    }
    next += current.slice(cursor);
    const mapOffset = (offset: number) => {
      let added = 0;
      for (const position of insertions) {
        if (position < offset) added += 1;
        else break;
      }
      return offset + added;
    };
    const node = textareaRef.current;
    const mappedStart = mapOffset(node?.selectionStart ?? current.length);
    const mappedEnd = mapOffset(node?.selectionEnd ?? current.length);
    handleDraftChange(next);
    clearFormatPromptTimer();
    setFormatPrompt(null);
    formatLastDraftRef.current = next;
    const nextSpans = findFormattingSpans(next, formatting);
    formatKnownSpansRef.current = new Set(nextSpans.map((item) => item.key));
    formatKnownSpansListRef.current = nextSpans;
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus({ preventScroll: true });
      const start = Math.min(mappedStart, next.length);
      const end = Math.min(mappedEnd, next.length);
      target.setSelectionRange(start, end);
    });
  }

  function handleSelectionContextMenu(selection: { start: number; end: number; x: number; y: number }) {
    if (!formattingAvailable || formatReadOnly) return false;
    const node = textareaRef.current;
    const measured = node ? measureTextareaSelection(node, selection.start, selection.end) : null;
    setFormatMenu({
      ...selection,
      x: measured?.left ?? selection.x,
      y: measured?.top ?? selection.y,
      width: measured?.width,
      height: measured?.height,
    });
    return true;
  }

  /** Seleção terminada (arrasto do rato ou Shift+setas): abre a toolbar de
   *  formatação por cima da seleção; seleção vazia fecha-a. */
  function handleSelectionSettled(selection: { start: number; end: number; x?: number; y?: number }) {
    if (!formattingAvailable || formatReadOnly) return false;
    const { start, end } = selection;
    const node = textareaRef.current;
    const text = node?.value ?? draft;
    if (end <= start || !text.slice(start, end).trim()) {
      setFormatMenu(null);
      return false;
    }
    const measured = node ? measureTextareaSelection(node, start, end) : null;
    const rect = node?.getBoundingClientRect();
    const sameRange = formatMenu?.start === start && formatMenu?.end === end;
    const x = measured?.left ?? selection.x ?? (sameRange ? formatMenu.x : rect ? rect.left + 24 : 0);
    const y = measured?.top ?? selection.y ?? (sameRange ? formatMenu.y : rect ? rect.top + 20 : 0);
    setFormatMenu({
      start,
      end,
      x,
      y,
      width: measured?.width ?? (sameRange ? formatMenu.width : undefined),
      height: measured?.height ?? (sameRange ? formatMenu.height : undefined),
    });
    return true;
  }

  function handleFormat(format: TextFormat) {
    if (!formattingAvailable || formatReadOnly || !formatMenu) return;
    const current = useAppStore.getState().drafts[conversation.id] ?? "";
    const result = applyTextFormat(current, formatMenu.start, formatMenu.end, format, formatting);
    if (result.text !== current) {
      handleDraftChange(result.text);
      clearFormatPromptTimer();
      setFormatPrompt(null);
      formatLastDraftRef.current = result.text;
      const resultSpans = findFormattingSpans(result.text, formatting);
      formatKnownSpansRef.current = new Set(resultSpans.map((span) => span.key));
      formatKnownSpansListRef.current = resultSpans;
    }
    setFormatMenu((menu) =>
      menu ? { ...menu, start: result.selectionStart, end: result.selectionEnd } : menu,
    );
    window.requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (!node) return;
      node.focus({ preventScroll: true });
      node.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  const activeFormats = useMemo(
    () =>
      formatMenu && formatting
        ? getActiveTextFormats(draft, formatMenu.start, formatMenu.end, formatting)
        : [],
    [draft, formatMenu, formatting],
  );

  function handleAppendJoinDraft() {
    if (!canSendTextCapability || pendingInFlight) return;
    const line = textForSend(draft.trim());
    if (!line) return;
    const updated = appendJoinPending(conversation.id, line);
    if (!updated) return;
    setDraft(conversation.id, "");
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  async function handleSendPendingNow() {
    if (!canSendTextCapability || pendingInFlight) return;
    const ok = await sendPendingNow(conversation.id);
    if (ok) {
      toast(t("chat.pendingSent"), {
        description: conversation.title || undefined,
        position: "top-center",
      });
    }
  }

  /** Anula o envio pendente e devolve texto, anexos e resposta ao composer. */
  function handleCancelPending(mode: "edit" | "restore", restoreFocus = false) {
    const focusWasInsideComposer =
      restoreFocus || Boolean(rootRef.current?.contains(document.activeElement));
    const entry = cancelPendingSend(conversation.id);
    if (!entry) return;
    cancelledPendingRef.current = true;
    // "Juntar envio" pode ter uma linha ainda por confirmar no textarea:
    // anular devolve o combinado + essa linha, sem perder nada. Lê o draft
    // atual da store (o listener global do Esc pode ter um closure antigo).
    const liveDraft = useAppStore.getState().drafts[conversation.id] ?? "";
    const restoreText =
      entry.source === "join" && liveDraft.trim()
        ? joinPendingText(entry.text, liveDraft)
        : entry.text;
    setDraft(conversation.id, restoreText);
    const restored = (entry.attachments ?? []).map((item) => pendingFromAttachmentRef(item));
    attachmentsRef.current = restored;
    setAttachments(restored);
    if (entry.replyTo?.id) onRestoreReply?.(entry.replyTo.id);
    // Top-center + id fixo: anulações em rápida sucessão substituem o toast em
    // vez de o empilharem por cima das ações da pill/composer.
    toast(t("chat.pendingCancelled"), {
      id: "pending-send-cancelled",
      description: t("chat.pendingCancelledDesc"),
      position: "top-center",
    });
    // Editar foca sempre; anular recupera o foco se ele estava no composer/pill
    // (o botão que desapareceu deixá-lo-ia no body), sem o roubar a quem está
    // noutro sítio da app.
    if (mode === "edit" || focusWasInsideComposer) focusComposer();
  }

  function handlePausePending() {
    pausePendingSend(conversation.id);
  }

  function handleResumePending() {
    resumePendingSend(conversation.id);
  }

  /** Guarda só a hora no rascunho: nada é enviado nem agendado até ao Send. */
  function handleDraftScheduleConfirm(sendAt: number) {
    setDraftSendAt(conversation.id, sendAt);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function handleReschedule(id: string, sendAt: number) {
    rescheduleMessage(id, sendAt);
    toast(t("chat.scheduleUpdated"), {
      description: `${conversation.title} · ${formatScheduleLabel(sendAt, Date.now(), language)}`,
    });
  }

  function handleEditScheduled(entryId: string, text: string, sendAt: number) {
    setDraft(conversation.id, text);
    setDraftSendAt(conversation.id, sendAt);
    cancelScheduled(entryId);
    focusComposer();
  }

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    const value = draft;
    const focused = !!el && document.activeElement === el;
    const start = focused ? (el!.selectionStart ?? value.length) : value.length;
    const end = focused ? (el!.selectionEnd ?? value.length) : value.length;
    const next = value.slice(0, start) + emoji + value.slice(end);
    setDraft(conversation.id, next);
    setRecentEmojis((prev) => addRecentEmoji(prev, emoji));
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
    if (!canSendTextCapability) return;
    // Durante um envio pendente não se anexam ficheiros: o snapshot já está fechado.
    if (useAppStore.getState().pendingSends[conversation.id]) return;
    if (!mediaGate()) return;
    const files = [...input];
    if (!files.length) return;
    // Picker (filtrado por `accept` no input), arrastar-e-largar e colar
    // convergem sem filtro de tipo: `pendingFromFile` classifica cada
    // ficheiro (image/audio/video/file) e aplica os tetos de tamanho — um
    // ficheiro acima do teto vira chip com erro, nunca é enviado em
    // silêncio. Um tipo que o provider rejeitar falha no envio (Retry),
    // como qualquer outro anexo.
    const added = await Promise.all(
      files.map((f) => pendingFromFile(f, t, { imageLimitBytes, imageMode })),
    );
    if (!mountedRef.current) {
      for (const item of added) revokePendingUrls(item);
      return;
    }
    setAttachments((prev) => [...prev, ...added]);
    for (const item of added) {
      if (item.kind === "image" && item.compress === true && item.compression === "idle") {
        startCompression(item, imageLimitBytes);
      }
    }
  }

  function onFilesSelected(files: FileList | null) {
    if (files) void addFiles(files);
  }

  /**
   * Toque num sticker da biblioteca: vira chip pendente (como qualquer
   * anexo) — nada é enviado até premir Send, para respeitar undo-send/
   * agendamento. O popover fica aberto para poder juntar mais stickers.
   */
  async function insertSticker(sticker: StoredStickerMeta) {
    if (!canSendTextCapability) return;
    if (useAppStore.getState().pendingSends[conversation.id]) return;
    if (!mediaGate()) return;
    const blob = await useStickerLibrary.getState().getBlob(sticker.id);
    if (!blob || !mountedRef.current) return;
    useStickerLibrary.getState().touch(sticker.id);
    const pending = pendingFromSticker({
      blob,
      name: sticker.name,
      mimeType: sticker.mimeType,
      width: sticker.width,
      height: sticker.height,
    });
    const extension = (sticker.mimeType.split("/").pop() || "webp").toUpperCase();
    setAttachments((prev) => [
      ...prev,
      { ...pending, meta: `${t("chat.stickerKindLabel")} · ${extension}` },
    ]);
  }

  /** Tile '+': normaliza cada ficheiro uma vez para a biblioteca local. Guardar
   *  é local, por isso não pede a capability `media` (só o envio a pede). */
  async function onStickerFilesSelected(files: FileList | null) {
    if (!files?.length) return;
    if (useAppStore.getState().pendingSends[conversation.id]) return;
    setStickerSaving(true);
    try {
      for (const file of [...files]) {
        try {
          const { created } = await useStickerLibrary.getState().saveFromBlob(file, {
            name: file.name,
            mimeType: file.type || undefined,
          });
          if (!created) toast(t("chat.stickerAlreadySaved"));
        } catch (error) {
          toast(t("chat.stickerSaveError"), {
            description: stickerErrorDescription(error, t),
          });
        }
      }
    } finally {
      setStickerSaving(false);
    }
  }

  function removePending(id: string) {
    cancelCompression(id);
    compressionTokensRef.current.delete(id);
    const target = attachmentsRef.current.find((a) => a.id === id);
    if (target) revokePendingUrls(target);
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    setLightboxId((current) => (current === id ? null : current));
  }

  // Exposto ao ConversationPane: foco a partir das bolhas, drop de ficheiros
  // à escala da conversa e commit de edição disparado pelo Retry da bolha.
  useImperativeHandle(ref, () => ({ focus: focusComposer, addFiles, commitEdit }));

  // Grelha 2×2 do tray de anexos (ordem row-major), em itens do `Dropdown` da
  // plataforma: cada opção abre o seu próprio input escondido (accept/capture
  // diferentes) e tudo converge em `addFiles` → chips pendentes → Send.
  // Nota de voz fica de fora: o composer já tem o botão dedicado de
  // microfone ao lado do clipe; Stickers vivem no popover de emojis (tab).
  const trayOptions = [
    {
      id: "files",
      icon: ImageIcon,
      title: t("chat.photosFiles"),
      meta: t("chat.photosMeta"),
      inputRef: fileRef,
    },
    { id: "video", icon: Video, title: t("chat.video"), meta: t("chat.videoMeta"), inputRef: videoRef },
    {
      id: "document",
      icon: FileText,
      title: t("chat.document"),
      meta: t("chat.documentMeta"),
      inputRef: documentRef,
    },
    { id: "audio", icon: Music, title: t("chat.audio"), meta: t("chat.audioMeta"), inputRef: audioRef },
  ];

  const pendingPaused = pending ? isPendingPaused(pending) : false;
  const pendingIsJoin = pending?.source === "join";
  const pendingHeld = pending ? isPendingHeld(pending) && !pendingPaused : false;
  const joinDraftPresent = Boolean(pendingIsJoin && draft.trim());
  const joinDraftReady = joinDraftPresent;
  const pendingSeconds = pending
    ? Math.min(
        pendingRemainingSeconds(pending, now),
        Math.max(1, Math.ceil(pending.delayMs / 1000)),
      )
    : 0;
  const pendingAttachments = pending?.attachments ?? [];
  // "Juntar envio": parágrafos aparecem separados por "·" na pré-visualização.
  const pendingPreview = pending
    ? pending.text.replace(/\s*\n+\s*/g, " · ") ||
      (pending.attachments?.length ? `📎 ${pending.attachments[0].name}` : "")
    : "";
  const pendingCancelPreview =
    pendingPreview.length > 60 ? `${pendingPreview.slice(0, 59)}…` : pendingPreview;
  // Texto estável (sem os segundos) para o leitor de ecrã: a contagem visível
  // muda a cada 100 ms e não deve ser anunciada continuamente.
  const pendingAnnouncement = pending
    ? pendingInFlight
      ? t("chat.scheduledSending")
      : pendingPaused
        ? t("chat.pendingPausedAnnounce")
        : pendingIsJoin
          ? t("chat.pendingJoinAnnounce", { seconds: Math.round(pending.delayMs / 1000) })
          : t("chat.pendingUndoAnnounce", { seconds: Math.round(pending.delayMs / 1000) })
    : "";

  return (
    <div ref={rootRef} className="shrink-0 pb-[env(safe-area-inset-bottom)]">
      <div className={cn(columnClass, "pb-3")}>
        <AnimatePresence initial={false}>
          {scheduled.map((entry) => {
            const inFlight = Boolean(scheduledInFlight[entry.id]);
            const overdue = isScheduleOverdue(entry.sendAt, now);
            const label = formatScheduleLabel(entry.sendAt, now, language);
            return (
              <motion.div
                key={entry.id}
                initial={{ opacity: 0, y: 8, height: 0 }}
                animate={{ opacity: 1, y: 0, height: "auto" }}
                exit={{ opacity: 0, y: 8, height: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
                className="overflow-hidden"
              >
                <div
                  className={cn(
                    "mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[14px] border bg-warning-bg px-3.5 py-2 text-[11px] text-warning",
                    overdue ? "border-warning/30" : "border-warning/20",
                  )}
                >
                  {inFlight ? (
                    <LoaderCircle
                      className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                  ) : (
                    <Clock className="size-3.5 shrink-0" aria-hidden />
                  )}
                  <span className="font-semibold">
                    {inFlight
                      ? t("chat.scheduledSending")
                      : t(
                          overdue ? "chat.scheduledOverdueLabel" : "chat.scheduledLabel",
                          { label },
                        )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink-secondary">
                    {entry.text || (entry.attachments?.length ? `📎 ${entry.attachments[0].name}` : "")}
                  </span>
                  {!inFlight && (
                    <>
                      <SchedulePopover
                        open={rescheduleId === entry.id}
                        onOpenChange={(open) =>
                          setRescheduleId((current) =>
                            open ? entry.id : current === entry.id ? null : current,
                          )
                        }
                        initialAt={entry.sendAt}
                        onConfirm={(sendAt) => handleReschedule(entry.id, sendAt)}
                        onClear={() => cancelScheduled(entry.id)}
                        trigger={
                          <button
                            type="button"
                            className="focus-aura rounded-sm px-1 font-medium text-ink hover:underline"
                          >
                            {t("chat.editTime")}
                          </button>
                        }
                      />
                      <button
                        type="button"
                        className="focus-aura rounded-sm px-1 font-medium text-ink hover:underline"
                        onClick={() => handleEditScheduled(entry.id, entry.text, entry.sendAt)}
                      >
                        {t("chat.edit")}
                      </button>
                      <button
                        type="button"
                        className="focus-aura rounded-sm px-1 font-semibold text-berry hover:underline"
                        onClick={() => void sendScheduledNow(entry.id)}
                      >
                        {t("chat.sendNow")}
                      </button>
                      <Tooltip content={t("chat.cancelScheduled")} side="top">
                        <button
                          type="button"
                          aria-label={t("chat.cancelScheduledAria", { label })}
                          className="focus-aura inline-flex size-6 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-warning/10 hover:text-ink"
                          onClick={() => cancelScheduled(entry.id)}
                        >
                          <X className="size-3" aria-hidden />
                        </button>
                      </Tooltip>
                    </>
                  )}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {pending && (
            <motion.div
              key={pending.id}
              initial={{ opacity: 0, y: 8, height: 0 }}
              animate={{ opacity: 1, y: 0, height: "auto" }}
              exit={{ opacity: 0, y: 8, height: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
              className="overflow-hidden"
            >
              <div
                className={cn(
                  "mb-2 rounded-[16px] border px-3.5 py-2.5 text-[11px]",
                  pendingPaused && !pendingInFlight
                    ? "border-line bg-inset/70"
                    : "border-berry/30 bg-berry/[0.05]",
                )}
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  {pendingInFlight ? (
                    <LoaderCircle
                      className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none text-berry"
                      aria-hidden
                    />
                  ) : pendingPaused ? (
                    <Pause className="size-3.5 shrink-0 text-ink-secondary" aria-hidden />
                  ) : pendingIsJoin ? (
                    <Combine className="size-3.5 shrink-0 text-berry" aria-hidden />
                  ) : (
                    <Timer className="size-3.5 shrink-0 text-berry" aria-hidden />
                  )}
                  <span className="font-semibold text-ink">
                    {pendingInFlight
                      ? t("chat.scheduledSending")
                      : pendingPaused
                        ? t("chat.pendingPausedTitle", { seconds: pendingSeconds })
                        : pendingIsJoin
                          ? pendingHeld
                            ? t("chat.pendingJoinWaitingTitle")
                            : t("chat.pendingJoinTitle", { seconds: pendingSeconds })
                          : t("chat.pendingUndoTitle", { seconds: pendingSeconds })}
                  </span>
                  <span className="order-last w-full basis-full truncate text-ink-secondary sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:basis-0">
                    {pendingPreview}
                  </span>
                  {!pendingInFlight && (
                    <span className="ml-auto flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <button
                        type="button"
                        aria-label={
                          pendingPaused ? t("chat.pendingResumeAria") : t("chat.pendingPauseAria")
                        }
                        className="focus-aura inline-flex min-h-6 items-center gap-1 rounded-sm px-1 font-medium text-ink-secondary transition-colors hover:text-ink"
                        onClick={pendingPaused ? handleResumePending : handlePausePending}
                      >
                        {pendingPaused ? (
                          <Play className="size-3" aria-hidden />
                        ) : (
                          <Pause className="size-3" aria-hidden />
                        )}
                        {pendingPaused ? t("chat.pendingResume") : t("chat.pendingPause")}
                      </button>
                      <button
                        type="button"
                        className="focus-aura inline-flex min-h-6 items-center rounded-sm px-1 font-medium text-ink hover:underline"
                        onClick={() => handleCancelPending("edit")}
                      >
                        {t("chat.edit")}
                      </button>
                      <button
                        type="button"
                        className="focus-aura inline-flex min-h-6 items-center rounded-sm px-1 font-semibold text-berry hover:underline"
                        onClick={() => void handleSendPendingNow()}
                      >
                        {t("chat.sendNow")}
                      </button>
                      <Tooltip content={t("chat.pendingCancel")} side="top">
                        <button
                          type="button"
                          aria-label={t("chat.pendingCancelAria", { preview: pendingCancelPreview })}
                          className="focus-aura inline-flex size-6 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-berry/10 hover:text-ink"
                          onClick={() => handleCancelPending("restore", true)}
                        >
                          <X className="size-3" aria-hidden />
                        </button>
                      </Tooltip>
                    </span>
                  )}
                </div>
                {pendingIsJoin && !pendingPaused && !pendingInFlight && (
                  <p className="mt-1 text-[10.5px] leading-snug text-ink-secondary">
                    {joinDraftPresent
                      ? t("chat.pendingJoinHintDraft")
                      : t("chat.pendingJoinHint")}
                  </p>
                )}
                <div
                  className="mt-2 h-1 overflow-hidden rounded-full bg-berry/15"
                  aria-hidden="true"
                >
                  <div
                    className="h-full origin-left rounded-full bg-berry"
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(1, pendingProgress(pending, now)))})`,
                      transition: reduceMotion ? "none" : "transform 150ms linear",
                    }}
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <span className="sr-only" role="status" aria-live="polite">
          {pendingAnnouncement}
        </span>

        <div ref={voiceHostRef} className="focus-gradient relative z-10 rounded-[22px]">
          <style>{`
            [data-composer-editor] textarea { scrollbar-width: thin; scrollbar-gutter: stable; overscroll-behavior: contain; }
            .composer-attachments { max-height: 180px; overflow-y: auto; overscroll-behavior: contain; padding-bottom: 4px; }
            .composer-attachments > span { transition: border-color 160ms ease, background-color 160ms ease; }
            .composer-sheet { transition: border-color 160ms ease, box-shadow 160ms ease; }
            .composer-sheet:focus-within { border-color: var(--color-berry, #a65379); }
            @media (prefers-reduced-motion: reduce) {
              .composer-sheet, .composer-attachments > span { transition: none; }
            }
          `}</style>
          <FocusVapor />
          <div className="composer-sheet overflow-hidden rounded-[22px] border border-line-soft bg-panel shadow-card">
            <AnimatePresence initial={false}>
              {!pending && (replyTarget || editingTarget) && (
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
                          ? replyLabel(t("chat.replyingTo"), replyTarget!.authorName)
                          : t("chat.replyingToYou")
                    }
                    quote={
                      editingTarget
                        ? (displayMessageText(editingTarget) ?? "")
                        : (visibleMessageText(replyTarget!) ?? "")
                    }
                    icon={editingTarget ? Pencil : Reply}
                    onDismiss={onClearContext}
                    dismissLabel={editingTarget ? t("chat.cancelEditing") : t("chat.cancelReply")}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <div className="relative z-10 bg-panel">
              <AnimatePresence initial={false}>
              {attachments.length > 0 && (
                <motion.div
                  key="attachment-tray"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                <div className="composer-attachments flex flex-wrap gap-2 px-4 pt-3" aria-label={t("chat.attachments")}>
                  <AnimatePresence initial={false} mode="popLayout">
                  {attachments.map((a) => {
                    const isImage = a.kind === "image";
                    const isSticker = a.kind === "sticker";
                    const isVoice = a.kind === "voice";
                    const compressible =
                      isImage && a.compression !== undefined && a.compression !== "skipped";
                    const busy = isCompressionBusy(a);
                    const overLimit = isImage && (a.sizeBytes ?? 0) > imageLimitBytes;
                    const limitLabel = formatBytes(imageLimitBytes);
                    const originalBytes = a.originalSizeBytes ?? 0;
                    const savings =
                      a.compressedBytes !== undefined && originalBytes > 0
                        ? sizeSavingsPercent(originalBytes, a.compressedBytes)
                        : 0;
                    const checkboxId = `compress-${a.id}`;
                    const showFailureInline = a.compression === "failed" && !overLimit;
                    const statusBlock = busy ? (
                      <span
                        className="inline-flex min-w-0 flex-1 items-center gap-1 text-ink-secondary"
                        role="status"
                        aria-live="polite"
                      >
                        <LoaderCircle
                          className="size-3 shrink-0 animate-spin motion-reduce:animate-none"
                          aria-hidden
                        />
                        <span className="truncate">{t("chat.compressBusy")}</span>
                      </span>
                    ) : a.compression === "done" && a.compressedBytes !== undefined ? (
                      <span
                        className="min-w-0 flex-1 truncate font-medium text-ink-secondary"
                        role="status"
                        aria-live="polite"
                        title={
                          originalBytes > 0
                            ? `${formatBytes(originalBytes)} → ${formatBytes(a.compressedBytes)}`
                            : undefined
                        }
                      >
                        {t("chat.compressDone", {
                          size: formatBytes(a.compressedBytes),
                          percent: savings,
                        })}
                      </span>
                    ) : a.compression === "done" ? (
                      <span
                        className="min-w-0 flex-1 truncate text-ink-muted"
                        role="status"
                        aria-live="polite"
                        title={t("chat.compressNoGainTitle")}
                      >
                        {t("chat.compressNoGain")}
                      </span>
                    ) : null;
                    const errorMessage = a.error
                      ? a.error
                      : isImage && overLimit
                        ? busy
                          ? null
                          : a.compression === "failed"
                            ? t("chat.compressFailedTooLarge", { limit: limitLabel })
                            : a.compression === "skipped"
                              ? t("chat.imageAboveLimitSkipped", { limit: limitLabel })
                              : t("chat.imageAboveLimit", { limit: limitLabel })
                        : showFailureInline
                          ? (a.compressionError ?? t("chat.compressFailed"))
                          : null;
                    return (
                      <motion.span
                        key={a.id}
                        layout={reduceMotion ? false : 'position'}
                        initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
                        transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className={cn(
                          "inline-flex max-w-[260px] items-start gap-2 rounded-[14px] border border-line-soft bg-inset py-1 pl-1 pr-2 text-[11px] text-ink-secondary",
                          (isImage || isSticker) && "w-[260px] max-w-full",
                          isVoice && "w-[300px] max-w-full",
                        )}
                      >
                        {isImage || isSticker || isVoice ? (
                          <PendingAttachmentThumbnail
                            previewUrl={a.previewUrl}
                            originalPreviewUrl={a.originalPreviewUrl}
                            name={a.name}
                            kind={a.kind}
                            waveform={a.waveform}
                            durationMs={a.durationMs}
                            mimeType={a.mimeType}
                            onOpen={() => setLightboxId(a.id)}
                          />
                        ) : (
                          <span
                            className="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-panel"
                            aria-hidden
                          >
                            {a.kind === "file" ? (
                              <FileText className="size-4 text-ink-muted" />
                            ) : a.kind === "video" ? (
                              <Video className="size-4 text-ink-muted" />
                            ) : a.kind === "audio" ? (
                              <Music className="size-4 text-ink-muted" />
                            ) : (
                              <ImageIcon className="size-4 text-ink-muted" />
                            )}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 py-0.5">
                          <span className="block truncate font-medium text-ink">{a.name}</span>
                          <span className="block opacity-70">{a.meta}</span>
                          {compressible && (
                            <span className="mt-1 flex min-w-0 items-center gap-x-1.5 whitespace-nowrap">
                              <span className="inline-flex shrink-0 items-center gap-1.5">
                                <Checkbox
                                  id={checkboxId}
                                  checked={a.compress === true}
                                  onCheckedChange={(checked) =>
                                    handleToggleCompress(a.id, checked === true)
                                  }
                                  aria-label={t("chat.compressAria", { name: a.name })}
                                />
                                <label
                                  htmlFor={checkboxId}
                                  className="cursor-pointer select-none font-medium text-ink"
                                >
                                  {t("chat.compress")}
                                </label>
                              </span>
                              {statusBlock}
                            </span>
                          )}
                          <AnimatePresence initial={false}>
                            {errorMessage && (
                              <motion.span
                                key="chip-error"
                                initial={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                                animate={
                                  reduceMotion ? { opacity: 1 } : { height: "auto", opacity: 1 }
                                }
                                exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                                transition={{
                                  duration: reduceMotion ? 0.1 : 0.2,
                                  ease: "easeOut",
                                }}
                                className="block overflow-hidden"
                                role="alert"
                              >
                                <span className="block pt-1 font-medium text-error">
                                  {errorMessage}
                                </span>
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </span>
                        <button
                          type="button"
                          aria-label={t("chat.removeAttachmentAria", { name: a.name })}
                          className="focus-aura mt-0.5 shrink-0 rounded-full p-1 hover:text-ink"
                          onClick={() => removePending(a.id)}
                        >
                          <X className="size-3.5" />
                        </button>
                      </motion.span>
                    );
                  })}
                  </AnimatePresence>
                </div>
                </motion.div>
              )}
              </AnimatePresence>
              {pendingAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2 px-4 pt-3" aria-label={t("chat.attachments")}>
                  {pendingAttachments.map((a, index) => (
                    <span
                      key={`${a.name}-${index}`}
                      className="inline-flex max-w-[260px] items-start gap-2 rounded-[14px] border border-line-soft bg-inset py-1 pl-1 pr-2 text-[11px] text-ink-secondary opacity-70"
                    >
                      {a.kind === "image" && a.url ? (
                        <img
                          src={a.url}
                          alt=""
                          className="size-14 shrink-0 rounded-[10px] object-cover"
                        />
                      ) : a.kind === "sticker" && a.url ? (
                        a.mimeType?.startsWith("video/") ? (
                          <video
                            src={a.url}
                            aria-hidden
                            muted
                            loop
                            playsInline
                            autoPlay={!reduceMotion}
                            preload={reduceMotion ? "metadata" : "auto"}
                            className="size-14 shrink-0 rounded-[10px] object-contain p-1"
                          />
                        ) : (
                          <img
                            src={a.url}
                            alt=""
                            className="size-14 shrink-0 rounded-[10px] object-contain p-1"
                          />
                        )
                      ) : (
                        <span
                          className="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-panel"
                          aria-hidden
                        >
                          {a.kind === "file" ? (
                            <FileText className="size-4 text-ink-muted" />
                          ) : a.kind === "video" ? (
                            <Video className="size-4 text-ink-muted" />
                          ) : a.kind === "audio" ? (
                            <Music className="size-4 text-ink-muted" />
                          ) : (
                            <ImageIcon className="size-4 text-ink-muted" />
                          )}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 py-0.5">
                        <span className="block truncate font-medium text-ink">{a.name}</span>
                        <span className="block opacity-70">{a.meta}</span>
                      </span>
                    </span>
                  ))}
                </div>
              )}
              <div ref={editorHostRef} data-composer-editor className="relative">
              {showVoiceUI && (
                // Recording bar overlays the mounted editor without changing its size
                // (height matched to the two-row textarea, so no layout
                // jump); the draft behind it stays untouched throughout.
                <div
                  role="group"
                  aria-label={t("chat.voiceRecording")}
                  data-paused={voicePaused ? "true" : undefined}
                  className="voice-recording-bar absolute inset-0 z-20 flex items-center gap-3 overflow-hidden bg-panel px-4 sm:px-[18px]"
                >
                  <VoiceWave levelRef={voiceLevelRef} paused={voicePaused} active={showVoiceUI} />
                  <div className="relative z-10 flex w-full items-center gap-3">
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={t("chat.voiceCancel")}
                      tooltip={t("chat.voiceCancel")}
                      disabled={voiceState === "stopping"}
                      onClick={discardVoiceRecording}
                      className="shrink-0 text-error hover:text-error [&_svg]:size-[18px]"
                    >
                      <Trash2 />
                    </IconButton>
                    {voiceCanPause && (
                      <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label={voicePaused ? t("chat.voiceResume") : t("chat.voicePause")}
                        tooltip={voicePaused ? t("chat.voiceResume") : t("chat.voicePause")}
                        disabled={voiceStarting || voiceState === "stopping"}
                        onClick={() => (voicePaused ? resumeVoiceRecording() : pauseVoiceRecording())}
                        className="shrink-0 [&_svg]:size-[18px]"
                      >
                        {voicePaused ? <Play /> : <Pause />}
                      </IconButton>
                    )}
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span
                        aria-hidden
                        className={cn(
                          "size-2.5 rounded-full",
                          voicePaused ? "bg-ink-muted" : "bg-error",
                          !voicePaused && !reduceMotion && "animate-pulse motion-reduce:animate-none",
                        )}
                      />
                      <span
                        aria-hidden
                        className="font-mono text-[13px] tabular-nums text-ink"
                      >
                        {formatVoiceElapsed(voiceElapsedMs)}
                      </span>
                      <span className="sr-only">{t("chat.voiceRecording")}</span>
                    </span>
                    <span className="min-w-0 flex-1" aria-hidden="true" />
                    <Button
                      variant="primary"
                      size="sm"
                      aria-label={t("chat.voiceFinish")}
                      tooltip={t("chat.voiceFinish")}
                      disabled={voiceState === "stopping" || voiceStarting}
                      onClick={() => void finalizeVoiceRecording()}
                      className="relative z-10 size-9 shrink-0 rounded-full px-0"
                    >
                      <Square className="size-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              )}
              <div
                className={showVoiceUI ? "invisible pointer-events-none" : ""}
                inert={showVoiceUI ? true : undefined}
                aria-hidden={showVoiceUI ? true : undefined}
              >
              <SpellcheckedTextarea
                textareaRef={textareaRef}
                value={draft}
                formatting={formattingCheckActive ? formatting : undefined}
                onValueChange={(next) => {
                  if (formatMenu) setFormatMenu(null);
                  handleDraftChange(next);
                  noteFormattingInput(next);
                }}
                onSelectionContextMenu={handleSelectionContextMenu}
                onSelectionSettled={handleSelectionSettled}
                onSpellOpenChange={handleSpellOpenChange}
                onBlur={() => stopLocalTyping(conversation.id)}
                onKeyDown={handleKeyDown}
                readOnly={formatReadOnly}
                onPaste={(e) => {
                  const pasted = [...(e.clipboardData.files ?? [])];
                  if (pasted.length) {
                    e.preventDefault();
                    void addFiles(pasted);
                  }
                }}
                rows={2}
                placeholder={
                  editingTarget
                    ? t("chat.updateMessagePlaceholder")
                    : pendingIsJoin && !pendingInFlight
                      ? t("chat.joinNextLinePlaceholder")
                      : t("chat.messagePlaceholder", { title: conversation.title, platform: conversation.platformName })
                }
                aria-label={t("chat.messageAria", { title: conversation.title })}
                className="block w-full resize-none bg-transparent px-4 pb-1.5 pt-4 text-[14px] leading-[1.45] text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none sm:px-[18px] sm:pt-[18px] sm:text-[14.5px]"
              />
              </div>
              </div>
              {(editorOverflowing || editorExpanded) && !showVoiceUI && (
                <div className="flex justify-end px-4 pb-1">
                  <button
                    type="button"
                    aria-expanded={editorExpanded}
                    className="focus-aura inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
                    onClick={() => {
                      const node = textareaRef.current;
                      const selection = node ? [node.selectionStart, node.selectionEnd] : null;
                      setEditorExpanded(value => !value);
                      requestAnimationFrame(() => {
                        node?.focus({ preventScroll: true });
                        if (node && selection) node.setSelectionRange(selection[0], selection[1]);
                      });
                    }}
                  >
                    {editorExpanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                    {editorExpanded ? "Recolher escrita" : "Expandir escrita"}
                  </button>
                </div>
              )}
              {formattingAvailable && (
                <SelectionFormatToolbar
                  open={formatMenu !== null}
                  onOpenChange={(open) => {
                    if (open) return;
                    const menu = formatMenu;
                    setFormatMenu(null);
                    if (!menu?.autoFocus) return;
                    window.requestAnimationFrame(() => {
                      const active = document.activeElement;
                      if (active && active !== document.body && active !== document.documentElement) return;
                      const node = textareaRef.current;
                      if (!node) return;
                      node.focus({ preventScroll: true });
                      node.setSelectionRange(menu.start, menu.end);
                    });
                  }}
                  anchorRect={
                    formatMenu
                      ? {
                          x: formatMenu.x,
                          y: formatMenu.y,
                          width: formatMenu.width,
                          height: formatMenu.height,
                        }
                      : null
                  }
                  formatting={formatting}
                  activeFormats={activeFormats}
                  onFormat={handleFormat}
                  autoFocus={formatMenu?.autoFocus}
                  label={t("chat.formatSelection")}
                  formatLabel={(format) => t(`chat.format.${format}`)}
                />
              )}
              {formattingCheckActive && formattingHasEscape && formatPrompt && (
                <FormattingSuggestionPopover
                  open
                  onOpenChange={(open) => {
                    if (!open) setFormatPrompt(null);
                  }}
                  anchorPoint={formatPrompt.anchor}
                  getAnchorPoint={() => formatPromptAnchor(formatPrompt.span)}
                  primaryButtonRef={formatPromptButtonRef}
                  restoreFocus={() => {
                    window.requestAnimationFrame(() => {
                      textareaRef.current?.focus({ preventScroll: true });
                    });
                  }}
                  label={t("chat.formatPromptAria")}
                  primaryLabel={t("chat.formatRemove")}
                  onPrimary={handleRemoveFormatting}
                />
              )}
              <span role="status" aria-live="polite" className="sr-only">
                {formatPrompt ? `${t("chat.formatRemove")} (Tab)` : ""}
              </span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  onFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              {/* Vídeo: picker de vídeo que entra como kind "video"
                  (player otimista na bolha; WhatsApp envia como vídeo pelo
                  mime, Signal como data-URI). Teto de não-imagens (10 MiB)
                  em `pendingFromFile` — acima disso, chip com erro. */}
              <input
                ref={videoRef}
                type="file"
                accept="video/*,.mp4,.mov,.webm,.m4v,.mkv"
                multiple
                className="hidden"
                onChange={(e) => {
                  onFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              {/* Documentos: pdf/office/texto/zip guiam o seletor; o envio
                  segue como kind "file" (documento no WhatsApp, anexo
                  data-URI no Signal). */}
              <input
                ref={documentRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv,.rtf,.zip,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.text,application/vnd.oasis.opendocument.spreadsheet,application/vnd.oasis.opendocument.presentation,text/plain,text/csv,application/rtf,text/rtf,application/zip"
                multiple
                className="hidden"
                onChange={(e) => {
                  onFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              <input
                ref={audioRef}
                type="file"
                accept="audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  onFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              {/* Stickers: normaliza para a biblioteca local (sem capability
                  media); só ao tocar num tile é que entra como anexo pendente. */}
              <input
                ref={stickerFileRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void onStickerFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              <div
                className={cn(
                  "flex min-h-[46px] flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5",
                  // Recording takes over the sheet: the normal actions
                  // (attach/emoji/mic/schedule/send) are inert until the
                  // recording bar's discard/terminate resolves it. The
                  // standard Send is not rendered at all while recording
                  // (below), so capture has zero send affordances.
                  showVoiceUI && "pointer-events-none opacity-45",
                )}
                inert={showVoiceUI ? true : undefined}
              >
                <div
                  className={cn(
                    "flex items-center gap-0.5",
                    pending && "pointer-events-none opacity-45",
                  )}
                  inert={pending ? true : undefined}
                >
                  {mediaSupported && (
                  <Dropdown
                    open={trayOpen}
                    // Não-modal como o popover de emojis: um clique fora (ex.: Emoji,
                    // microfone, Enviar) fecha o menu e executa a ação na mesma interação.
                    modal={false}
                    onOpenChange={(open) => {
                      if (open && !mediaGate()) return; // sem capability media: só o toast
                      setTrayOpen(open);
                    }}
                  >
                    <Tooltip content={t("chat.attachFile")} side="top" align="center">
                      <DropdownTrigger asChild>
                        <IconButton variant="ghost" size="sm" aria-label={t("chat.attachImageAria")} className="[&_svg]:size-[18px]">
                          <Paperclip />
                        </IconButton>
                      </DropdownTrigger>
                    </Tooltip>
                    <DropdownContent
                      side="top"
                      align="start"
                      sideOffset={10}
                      collisionPadding={12}
                      aria-label={t("chat.addToMessageAria")}
                      className="attach-tray w-[340px] max-w-[calc(100vw-24px)] rounded-[20px]"
                    >
                      <div className="grid grid-cols-2 gap-1.5">
                        {trayOptions.map(({ id, icon: Icon, title, meta, inputRef }, index) => (
                          <div key={id} className="attach-option" style={{ "--i": index } as CSSProperties}>
                            <DropdownItem
                              icon={Icon}
                              description={meta}
                              onSelect={() => {
                                setTrayOpen(false);
                                inputRef.current?.click();
                              }}
                              className="gap-2 px-2"
                            >
                              {title}
                            </DropdownItem>
                          </div>
                        ))}
                      </div>
                    </DropdownContent>
                  </Dropdown>
                  )}
                  <Popover.Root open={emojiOpen} onOpenChange={setEmojiOpen}>
                    <Tooltip content={t("chat.emoji")} side="top" align="center">
                      <Popover.Trigger asChild>
                        <IconButton
                          variant="ghost"
                          size="sm"
                          aria-label={t("chat.insertEmojiAria")}
                          className="[&_svg]:size-[18px]"
                          onMouseEnter={loadEmojiEntries}
                          onFocus={loadEmojiEntries}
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
                        className="emoji-popover z-[85] w-[340px] max-w-[calc(100vw-24px)] rounded-[16px] border border-line bg-panel p-2 outline-none"
                      >
                        {/* Picker com tablist manual e transição de painel igual
                            à do Schedule (sugestões<->calendário): altura medida
                            e animada + crossfade com scale/blur entre abas.
                            Emoji = catálogo Unicode completo (pesquisa bilingue
                            PT/EN, categorias e recentes); Stickers = biblioteca
                            local (pesquisa + recentes via lastUsedAt; toque =
                            chip pendente, popover aberto). Largura fixa 324px. */}
                        <div className="flex flex-col">
                          <div
                            role="tablist"
                            aria-label={t("chat.emojiTabsAria")}
                            className={cn(
                              "grid w-[324px] max-w-full gap-0.5 rounded-[11px] border border-line-soft bg-inset p-0.5",
                              mediaSupported ? "grid-cols-2" : "grid-cols-1",
                            )}
                          >
                            <button
                              ref={(node) => {
                                emojiTabRefs.current.emoji = node;
                              }}
                              type="button"
                              role="tab"
                              id={emojiTabId}
                              aria-selected={emojiTab === "emoji"}
                              aria-controls={emojiPanelId}
                              tabIndex={emojiTab === "emoji" ? 0 : -1}
                              onClick={() => setEmojiTab("emoji")}
                              onKeyDown={handleEmojiTabKeyDown}
                              className={cn(
                                "focus-aura h-7 min-w-0 truncate rounded-[8px] px-2 text-[11.5px] font-medium transition-colors",
                                emojiTab === "emoji"
                                  ? "bg-panel text-ink shadow-[0_1px_0_var(--glass-highlight)]"
                                  : "text-ink-secondary hover:text-ink",
                              )}
                            >
                              {t("chat.emojiTabEmoji")}
                            </button>
                            {mediaSupported && (
                            <button
                              ref={(node) => {
                                emojiTabRefs.current.stickers = node;
                              }}
                              type="button"
                              role="tab"
                              id={stickersTabId}
                              aria-selected={emojiTab === "stickers"}
                              aria-controls={emojiPanelId}
                              tabIndex={emojiTab === "stickers" ? 0 : -1}
                              onClick={() => setEmojiTab("stickers")}
                              onKeyDown={handleEmojiTabKeyDown}
                              className={cn(
                                "focus-aura h-7 min-w-0 truncate rounded-[8px] px-2 text-[11.5px] font-medium transition-colors",
                                emojiTab === "stickers"
                                  ? "bg-panel text-ink shadow-[0_1px_0_var(--glass-highlight)]"
                                  : "text-ink-secondary hover:text-ink",
                              )}
                            >
                              {t("chat.emojiTabStickers")}
                            </button>
                            )}
                          </div>
                          <motion.div
                            initial={false}
                            animate={{
                              height:
                                emojiPanelHeight != null
                                  ? emojiPanelHeight + EMOJI_PANEL_CLIP_PAD * 2
                                  : "auto",
                            }}
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : { duration: 0.28, ease: EMOJI_PANEL_EASE }
                            }
                            className="relative -mx-[3px] -mb-[3px] mt-[5px] min-w-0 overflow-hidden px-[3px] pb-[3px] pt-[3px]"
                          >
                            <AnimatePresence initial={false} mode="popLayout">
                              <motion.div
                                key={emojiTab}
                                ref={observeEmojiPanel}
                                data-tab={emojiTab}
                                id={emojiPanelId}
                                role="tabpanel"
                                aria-labelledby={
                                  emojiTab === "emoji" ? emojiTabId : stickersTabId
                                }
                                initial={
                                  reduceMotion
                                    ? false
                                    : { opacity: 0, filter: "blur(4px)", y: 6, scale: 0.97 }
                                }
                                animate={{ opacity: 1, filter: "blur(0px)", y: 0, scale: 1 }}
                                exit={
                                  reduceMotion
                                    ? { opacity: 0, transition: { duration: 0.01 } }
                                    : {
                                        opacity: 0,
                                        filter: "blur(3px)",
                                        transition: { duration: 0.1, ease: [0.4, 0, 1, 1] },
                                      }
                                }
                                transition={
                                  reduceMotion
                                    ? { duration: 0.01 }
                                    : { duration: 0.28, ease: EMOJI_PANEL_EASE }
                                }
                                style={{ transformOrigin: "top center" }}
                                className="min-w-0"
                              >
                                {emojiTab === "emoji" ? (
                            <div className="flex w-[324px] max-w-full flex-col gap-1.5">
                              <Input
                                leading={<Search aria-hidden />}
                                inputSize="sm"
                                value={emojiQuery}
                                onChange={(event) => setEmojiQuery(event.target.value)}
                                placeholder={t("chat.emojiSearch")}
                                aria-label={t("chat.emojiSearch")}
                              />
                              <div
                                className="flex gap-0.5 overflow-x-auto"
                                role="group"
                                aria-label={t("chat.emojiCategoriesAria")}
                              >
                                {EMOJI_GROUP_IDS.map((groupId) => {
                                  const Icon = EMOJI_CATEGORY_ICONS[groupId];
                                  const active =
                                    emojiCategory === groupId && !emojiQuery;
                                  return (
                                    <button
                                      key={groupId}
                                      type="button"
                                      aria-label={t(EMOJI_GROUP_LABEL_KEYS[groupId])}
                                      aria-pressed={active}
                                      onClick={() => {
                                        setEmojiCategory(groupId);
                                        setEmojiQuery("");
                                      }}
                                      className={cn(
                                        "focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] transition-colors active:scale-95 [&_svg]:size-4",
                                        active
                                          ? "bg-inset text-ink"
                                          : "text-ink-secondary hover:bg-inset hover:text-ink",
                                      )}
                                    >
                                      <Icon aria-hidden />
                                    </button>
                                  );
                                })}
                              </div>
                              <div
                                ref={emojiScrollRef}
                                onScroll={(event) => {
                                  const scroller = event.currentTarget;
                                  setEmojiScrollTop(scroller.scrollTop);
                                  if (scroller.clientHeight > 0) {
                                    setEmojiViewportHeight((prev) =>
                                      prev === scroller.clientHeight
                                        ? prev
                                        : scroller.clientHeight,
                                    );
                                  }
                                }}
                                aria-busy={emojiEntries === null}
                                className="max-h-[248px] overflow-x-hidden overflow-y-auto overscroll-contain"
                              >
                                {emojiQuery.trim() ? (
                                  emojiEntries === null ? (
                                    <EmojiGridSkeleton />
                                  ) : emojiSearchResults.length ? (
                                    <>
                                      <VirtualEmojiGrid
                                        entries={emojiSearchResults}
                                        scrollTop={emojiScrollTop}
                                        viewportHeight={emojiViewportHeight}
                                        onSelect={insertEmoji}
                                        getAriaLabel={(emoji) =>
                                          t("chat.insertEmoji", { emoji })
                                        }
                                      />
                                      {emojiSearchResults.length >= 240 && (
                                        <p className="px-1 pb-1 pt-1.5 text-[11px] text-ink-secondary">
                                          {t("chat.emojiSearchHint")}
                                        </p>
                                      )}
                                    </>
                                  ) : (
                                    <p className="px-2 py-3 text-center text-[12px] text-ink-secondary">
                                      {t("chat.emojiNoResults")}
                                    </p>
                                  )
                                ) : (
                                  <>
                                    <div ref={emojiHeaderRef}>
                                    {recentEmojis.length > 0 && (
                                      <>
                                        <p className="px-1 pb-1 pt-0.5 text-[11px] font-medium text-ink-secondary">
                                          {t("chat.recent")}
                                        </p>
                                        <div className="grid grid-cols-8 gap-0.5">
                                          {recentEmojis.slice(0, 16).map((emoji) => (
                                            <button
                                              key={emoji}
                                              type="button"
                                              aria-label={t("chat.insertEmoji", { emoji })}
                                              onClick={() => insertEmoji(emoji)}
                                              className="emoji-glyph focus-aura inline-flex h-[34px] w-full items-center justify-center rounded-[9px] text-[18px] leading-none transition-colors hover:bg-inset active:scale-95"
                                            >
                                              {emoji}
                                            </button>
                                          ))}
                                        </div>
                                      </>
                                    )}
                                    <p
                                      className={cn(
                                        "px-1 pb-1 text-[11px] font-medium text-ink-secondary",
                                        recentEmojis.length > 0 ? "pt-2" : "pt-0.5",
                                      )}
                                    >
                                      {t(EMOJI_GROUP_LABEL_KEYS[emojiCategory])}
                                    </p>
                                    </div>
                                    {emojiEntries === null ? (
                                      <EmojiGridSkeleton />
                                    ) : (
                                      <VirtualEmojiGrid
                                        entries={categoryEmojis}
                                        scrollTop={emojiScrollTop}
                                        viewportHeight={emojiViewportHeight}
                                        contentOffset={emojiHeaderHeight}
                                        onSelect={insertEmoji}
                                        getAriaLabel={(emoji) =>
                                          t("chat.insertEmoji", { emoji })
                                        }
                                      />
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                                ) : (
                            <div className="flex w-[324px] max-w-full flex-col gap-1.5">
                              <Input
                                leading={<Search aria-hidden />}
                                inputSize="sm"
                                value={stickerQuery}
                                onChange={(event) => setStickerQuery(event.target.value)}
                                placeholder={t("chat.stickerSearch")}
                                aria-label={t("chat.stickerSearch")}
                              />
                              <div className="max-h-[min(240px,var(--radix-popover-content-available-height))] overflow-x-hidden overflow-y-auto overscroll-contain">
                                {stickers.length === 0 ? (
                                  <>
                                    <div className="grid grid-cols-4 gap-1.5">
                                      <div
                                        className="snap-option"
                                        style={{ "--i": 0 } as CSSProperties}
                                      >
                                        <button
                                          type="button"
                                          aria-label={t("chat.addStickerAria")}
                                          disabled={stickerSaving}
                                          onClick={() => stickerFileRef.current?.click()}
                                          className="focus-aura inline-flex size-[76px] flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-line-soft text-ink-secondary outline-none transition-colors hover:bg-inset hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-60"
                                        >
                                          {stickerSaving ? (
                                            <LoaderCircle
                                              className="size-4 animate-spin motion-reduce:animate-none"
                                              aria-hidden
                                            />
                                          ) : (
                                            <Plus className="size-4" aria-hidden />
                                          )}
                                          <span className="text-[11px] leading-none">
                                            {t("chat.addSticker")}
                                          </span>
                                        </button>
                                      </div>
                                    </div>
                                    <div
                                      className="snap-option px-2 pb-1 pt-3 text-center"
                                      style={{ "--i": 1 } as CSSProperties}
                                    >
                                      <p className="text-[13px] font-medium text-ink">
                                        {t("chat.stickersEmptyTitle")}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                                        {t("chat.stickersEmptyHint")}
                                      </p>
                                    </div>
                                  </>
                                ) : stickerQuery.trim() ? (
                                  filteredStickers.length ? (
                                    <div className="grid grid-cols-4 gap-1.5">
                                      {filteredStickers.map((sticker, index) => (
                                        <div
                                          key={sticker.id}
                                          className="snap-option"
                                          style={{ "--i": index } as CSSProperties}
                                        >
                                          <StickerTile
                                            sticker={sticker}
                                            reduceMotion={reduceMotion}
                                            onSelect={(s) => void insertSticker(s)}
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="px-2 py-3 text-center text-[12px] text-ink-secondary">
                                      {t("chat.stickersNoResults")}
                                    </p>
                                  )
                                ) : (
                                  <>
                                    {recentStickers.length > 0 && (
                                      <>
                                        <p className="px-1 pb-1 pt-0.5 text-[11px] font-medium text-ink-secondary">
                                          {t("chat.recent")}
                                        </p>
                                        <div className="grid grid-cols-4 gap-1.5">
                                          {recentStickers.map((sticker, index) => (
                                            <div
                                              key={sticker.id}
                                              className="snap-option"
                                              style={{ "--i": index } as CSSProperties}
                                            >
                                              <StickerTile
                                                sticker={sticker}
                                                reduceMotion={reduceMotion}
                                                onSelect={(s) => void insertSticker(s)}
                                              />
                                            </div>
                                          ))}
                                        </div>
                                      </>
                                    )}
                                    <div
                                      className={cn(
                                        "grid grid-cols-4 gap-1.5",
                                        recentStickers.length > 0 && "pt-1.5",
                                      )}
                                    >
                                      <div
                                        className="snap-option"
                                        style={{ "--i": 0 } as CSSProperties}
                                      >
                                        <button
                                          type="button"
                                          aria-label={t("chat.addStickerAria")}
                                          disabled={stickerSaving}
                                          onClick={() => stickerFileRef.current?.click()}
                                          className="focus-aura inline-flex size-[76px] flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-line-soft text-ink-secondary outline-none transition-colors hover:bg-inset hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-60"
                                        >
                                          {stickerSaving ? (
                                            <LoaderCircle
                                              className="size-4 animate-spin motion-reduce:animate-none"
                                              aria-hidden
                                            />
                                          ) : (
                                            <Plus className="size-4" aria-hidden />
                                          )}
                                          <span className="text-[11px] leading-none">
                                            {t("chat.addSticker")}
                                          </span>
                                        </button>
                                      </div>
                                      {stickers
                                        .filter(
                                          (sticker) =>
                                                !recentStickers.some(
                                                  (recent) => recent.id === sticker.id,
                                                ),
                                        )
                                        .map((sticker, index) => (
                                          <div
                                            key={sticker.id}
                                            className="snap-option"
                                            style={{ "--i": index + 1 } as CSSProperties}
                                          >
                                            <StickerTile
                                              sticker={sticker}
                                              reduceMotion={reduceMotion}
                                              onSelect={(s) => void insertSticker(s)}
                                            />
                                          </div>
                                        ))}
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>
                                )}
                              </motion.div>
                            </AnimatePresence>
                          </motion.div>
                        </div>
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                  {voiceSupported && (
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={t("chat.voiceNoteAria")}
                      tooltip={t("chat.voiceNote")}
                      className="[&_svg]:size-[18px]"
                      onClick={() => void handleStartVoiceRecording()}
                    >
                      <Mic />
                    </IconButton>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {canSendTextCapability && !editingId && !editingTarget && !pending && (
                    <>
                      {draftSendAt != null && (
                        <div
                          className={cn(
                            "flex h-8 min-w-0 items-center gap-1.5 rounded-[10px] border px-2 text-[11px]",
                            scheduleExpired
                              ? "border-error/30 bg-error-bg text-error"
                              : "border-warning/25 bg-warning-bg text-warning",
                          )}
                        >
                          <Clock className="size-3.5 shrink-0" aria-hidden />
                          <span className="max-w-[120px] truncate font-medium">
                            {scheduleExpired
                              ? t("chat.scheduleTimePast")
                              : formatScheduleLabel(draftSendAt, now, language)}
                          </span>
                          <Tooltip content={t("chat.clearScheduleTime")} side="top">
                            <button
                              type="button"
                              aria-label={t("chat.clearScheduleTime")}
                              className="focus-aura inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-warning/15"
                              onClick={() => setDraftSendAt(conversation.id, null)}
                            >
                              <X className="size-3" aria-hidden />
                            </button>
                          </Tooltip>
                        </div>
                      )}
                      <SchedulePopover
                        open={scheduleOpen}
                        onOpenChange={setScheduleOpen}
                        initialAt={draftSendAt ?? undefined}
                        onConfirm={handleDraftScheduleConfirm}
                        onClear={() => setDraftSendAt(conversation.id, null)}
                        triggerTooltip={
                          draftSendAt != null && !scheduleExpired
                            ? t("chat.sendScheduledAt", {
                                label: formatScheduleLabel(draftSendAt, now, language),
                              })
                            : t("chat.scheduleForLater")
                        }
                        trigger={
                          <button
                            type="button"
                            aria-label={
                              draftSendAt != null && !scheduleExpired
                                ? t("chat.sendScheduledAt", {
                                    label: formatScheduleLabel(draftSendAt, now, language),
                                  })
                                : undefined
                            }
                            className={cn(
                              "focus-aura inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] font-semibold shadow-[0_1px_0_var(--glass-highlight)] transition-colors active:scale-[0.98]",
                              scheduleExpired
                                ? "border-error/30 bg-error-bg text-error"
                                : draftSendAt != null
                                  ? "border-berry/45 bg-berry/[0.06] text-berry"
                                  : "border-line bg-panel text-ink-secondary hover:bg-inset hover:text-ink",
                            )}
                          >
                            <Clock className="size-[15px]" aria-hidden />
                            {t("chat.schedule")}
                          </button>
                        }
                      />
                    </>
                  )}
                  {showVoiceUI ? null : pending ? (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={pendingInFlight}
                      onClick={() => {
                        if (joinDraftReady) handleAppendJoinDraft();
                        else void handleSendPendingNow();
                      }}
                      tooltip={
                        pendingInFlight
                          ? t("chat.scheduledSending")
                          : joinDraftReady
                            ? t("chat.joinActionTooltip")
                            : t("chat.sendNow")
                      }
                      className="send-button h-[34px] w-[96px] gap-1.5 rounded-[12px] px-0 text-[13px]"
                    >
                      {pendingInFlight ? (
                        <LoaderCircle
                          className="size-[15px] animate-spin motion-reduce:animate-none"
                          aria-hidden
                        />
                      ) : (
                        <Send className="size-[15px]" aria-hidden />
                      )}
                      {pendingInFlight
                        ? t("chat.scheduledSending")
                        : joinDraftReady
                          ? t("chat.joinAction")
                          : t("chat.sendNow")}
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!canSend}
                      onClick={() => void handleSend()}
                      tooltip={
                        editingTarget
                          ? t("chat.saveChanges")
                          : draftSendAt != null && !scheduleExpired
                            ? t("chat.sendScheduledAt", {
                                label: formatScheduleLabel(draftSendAt, now, language),
                              })
                            : t("chat.sendMessage")
                      }
                      data-pulsing={sendPulsing ? "true" : undefined}
                      className="send-button h-[34px] w-[96px] gap-1.5 rounded-[12px] px-0 text-[13px]"
                    >
                      <Send className="size-[15px]" />
                      {editingTarget ? t("chat.save") : t("chat.send")}
                    </Button>
                  )}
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
            {pending ? (
              <>
                <Keycap variant="soft" className="h-5 min-w-0 rounded-[6px] px-1.5 text-[9px] font-medium">
                  Esc
                </Keycap>
                {t("chat.cancelPendingKey")}
                {(pending.source === "undo" || pending.source === "join") && (
                  <>
                    <span aria-hidden className="mx-1 h-3 w-px bg-line" />
                    <Keycap variant="soft" className="h-5 min-w-0 rounded-[6px] px-1.5 text-[9px] font-medium">
                      Enter
                    </Keycap>
                    {pending.source === "join" && joinDraftPresent
                      ? t("chat.joinKey")
                      : t("chat.sendNowKey")}
                  </>
                )}
              </>
            ) : (
              <>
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
              </>
            )}
          </span>
        </div>
      </div>

      <ImageLightbox image={lightboxImage} onClose={() => setLightboxId(null)} />
    </div>
  );
}
