import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { Popover } from "radix-ui";
import {
  Camera,
  ChartNoAxesColumn,
  Clock,
  Combine,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Lock,
  MapPin,
  Mic,
  Pause,
  Paperclip,
  Pencil,
  Play,
  Reply,
  Send,
  Smile,
  Timer,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import {
  applyTextFormat,
  getActiveTextFormats,
  hasTextFormatting,
  type TextFormat,
  type TextFormatting,
} from "../../../lib/formatting";
import { useI18n } from "../../../lib/i18n";
import {
  effectiveImageLimitBytes,
  formatBytes,
  sizeSavingsPercent,
} from "../../../lib/media/imagePolicy";
import { isAbortError } from "../../../lib/media/compressImage";
import { useMediaSettings } from "../../../lib/media/mediaSettings";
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
import { Button, IconButton } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "../../ui/Dropdown";
import { FocusVapor } from "../../ui/FocusVapor";
import { Keycap } from "../../ui/Keycap";
import { ReplyHeader } from "../../ui/ReplyHeader";
import { SelectionFormatToolbar } from "../../ui/SelectionFormatToolbar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/Tabs";
import { Tooltip } from "../../ui/Tooltip";
import { SpellcheckedTextarea } from "../../spellcheck/SpellcheckedTextarea";
import type { LightboxImage } from "../chat/BubbleImage";
import {
  compressPendingAttachment,
  pendingFromAttachmentRef,
  pendingFromFile,
  restorePendingOriginal,
  toAttachmentRef,
  type PendingAttachment,
} from "./attachments";
import { ImageLightbox } from "./ImageLightbox";
import { PendingAttachmentThumbnail } from "./PendingAttachmentThumbnail";
import { SchedulePopover } from "./SchedulePopover";

const EMOJIS = [
  "😀", "😂", "🥰", "😍", "😊", "🙌", "👍",
  "👏", "🙏", "❤️", "🔥", "✨", "🎉", "💯",
  "👀", "😅", "🤝", "✅", "📎", "🍓", "☕",
];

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
  const [sendPulsing, setSendPulsing] = useState(false);
  const sendPulseTimerRef = useRef<number | undefined>(undefined);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [formatMenu, setFormatMenu] = useState<{
    start: number;
    end: number;
    x: number;
    y: number;
    autoFocus?: boolean;
  } | null>(null);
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
  const canSend =
    !hasPendingError && !scheduleExpired && (draft.trim().length > 0 || attachments.length > 0);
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
    const canSendNow =
      !hasPendingError && (draft.trim().length > 0 || attachments.length > 0);
    if ((!canSend && !(forceNow && canSendNow)) || sendInFlightRef.current) return;
    if (editingId) {
      stopLocalTyping(conversation.id);
      await commitEdit(editingId, draft.trim());
      return;
    }
    pulseSendButton();
    const text = draft.trim();
    const attachmentsToSend = attachments;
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
            text: replyTarget.text,
          }
        : undefined;
      // O Send é o único commit: sem hora envia já; com hora agenda para então.
      if (sendAt != null) {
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
      } else if (undoSendSeconds > 0) {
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
        await sendMessage(conversation.id, { text, replyTo, attachments: wireAttachments });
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
  const formattingAvailable = hasTextFormatting(formatting);

  useEffect(() => {
    if (formatReadOnly) setFormatMenu(null);
  }, [formatReadOnly]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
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

  function handleSelectionContextMenu(selection: { start: number; end: number; x: number; y: number }) {
    if (!formattingAvailable || formatReadOnly) return false;
    setFormatMenu(selection);
    return true;
  }

  function handleFormat(format: TextFormat) {
    if (!formattingAvailable || formatReadOnly || !formatMenu) return;
    const current = useAppStore.getState().drafts[conversation.id] ?? "";
    const result = applyTextFormat(current, formatMenu.start, formatMenu.end, format, formatting);
    if (result.text !== current) handleDraftChange(result.text);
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
    if (pendingInFlight) return;
    const line = draft.trim();
    if (!line) return;
    const updated = appendJoinPending(conversation.id, line);
    if (!updated) return;
    setDraft(conversation.id, "");
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  async function handleSendPendingNow() {
    if (pendingInFlight) return;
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
    // Durante um envio pendente não se anexam ficheiros: o snapshot já está fechado.
    if (useAppStore.getState().pendingSends[conversation.id]) return;
    if (!mediaGate()) return;
    const files = [...input];
    // Imagens e áudio são suportados como anexos (Bridge v1.2: kind
    // image/audio); outros tipos continuam fora.
    const accepted = files.filter((f) => f.type.startsWith("image/") || f.type.startsWith("audio/"));
    if (accepted.length < files.length) {
      toast(t("chat.attachments"), { description: t("chat.imagesOnlyDesc") });
    }
    if (!accepted.length) return;
    const added = await Promise.all(
      accepted.map((f) => pendingFromFile(f, t, { imageLimitBytes, imageMode })),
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

  // Grelha 2×3 do tray de anexos (ordem row-major), em itens do `Dropdown` da
  // plataforma: a primeira opção abre o seletor de ficheiros; as restantes
  // ocupam o slot como "em breve" (disabled). Nota de voz fica de fora: o
  // composer já tem o botão dedicado de microfone ao lado do clipe; GIF/Stickers
  // vivem no popover de emojis (tabs).
  const trayOptions = [
    {
      id: "files",
      icon: ImageIcon,
      title: t("chat.photosFiles"),
      meta: t("chat.photosMeta"),
      available: true,
    },
    ...([
      { id: "camera", icon: Camera, title: t("chat.camera") },
      { id: "document", icon: FileText, title: t("chat.document") },
      { id: "location", icon: MapPin, title: t("chat.location") },
      { id: "poll", icon: ChartNoAxesColumn, title: t("chat.poll") },
      { id: "contact", icon: UserRound, title: t("chat.contactCard") },
    ] as const).map((option) => ({
      ...option,
      meta: t("chat.comingSoon"),
      available: false,
    })),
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
    <div ref={rootRef} className="shrink-0">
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

        <div className="focus-gradient relative z-10 rounded-[22px]">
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
                          ? t("chat.replyingTo", { author: replyTarget!.authorName })
                          : t("chat.replyingToYou")
                    }
                    quote={editingTarget ? editingTarget.text : replyTarget!.text}
                    icon={editingTarget ? Pencil : Reply}
                    onDismiss={onClearContext}
                    dismissLabel={editingTarget ? t("chat.cancelEditing") : t("chat.cancelReply")}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <div className="relative z-10 bg-panel">
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 px-4 pt-3">
                  {attachments.map((a) => {
                    const isImage = a.kind === "image";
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
                      <span
                        key={a.id}
                        className={cn(
                          "inline-flex max-w-[260px] items-start gap-2 rounded-[14px] border border-line-soft bg-inset py-1 pl-1 pr-2 text-[11px] text-ink-secondary",
                          isImage && "w-[260px] max-w-full",
                        )}
                      >
                        {isImage ? (
                          <PendingAttachmentThumbnail
                            previewUrl={a.previewUrl}
                            originalPreviewUrl={a.originalPreviewUrl}
                            name={a.name}
                            onOpen={() => setLightboxId(a.id)}
                          />
                        ) : (
                          <span
                            className="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-panel"
                            aria-hidden
                          >
                            <ImageIcon className="size-4 text-ink-muted" />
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
                      </span>
                    );
                  })}
                </div>
              )}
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
                      ) : (
                        <span
                          className="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-panel"
                          aria-hidden
                        >
                          <ImageIcon className="size-4 text-ink-muted" />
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
              <SpellcheckedTextarea
                textareaRef={textareaRef}
                value={draft}
                onValueChange={(next) => {
                  if (formatMenu) setFormatMenu(null);
                  handleDraftChange(next);
                }}
                onSelectionContextMenu={handleSelectionContextMenu}
                onBlur={() => stopLocalTyping(conversation.id)}
                onKeyDown={handleKeyDown}
                readOnly={formatReadOnly}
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
                    : pendingIsJoin && !pendingInFlight
                      ? t("chat.joinNextLinePlaceholder")
                      : t("chat.messagePlaceholder", { title: conversation.title, platform: conversation.platformName })
                }
                aria-label={t("chat.messageAria", { title: conversation.title })}
                className="block w-full resize-none bg-transparent px-4 pb-1.5 pt-4 text-[14px] leading-[1.45] text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none sm:px-[18px] sm:pt-[18px] sm:text-[14.5px]"
              />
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
                  anchorPoint={formatMenu ? { x: formatMenu.x, y: formatMenu.y } : null}
                  formatting={formatting}
                  activeFormats={activeFormats}
                  onFormat={handleFormat}
                  autoFocus={formatMenu?.autoFocus}
                  label={t("chat.formatSelection")}
                  formatLabel={(format) => t(`chat.format.${format}`)}
                />
              )}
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
                <div
                  className={cn(
                    "flex items-center gap-0.5",
                    pending && "pointer-events-none opacity-45",
                  )}
                  inert={pending ? true : undefined}
                >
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
                        {trayOptions.map(({ id, icon: Icon, title, meta, available }, index) => (
                          <div key={id} className="attach-option" style={{ "--i": index } as CSSProperties}>
                            <DropdownItem
                              icon={Icon}
                              description={meta}
                              disabled={!available}
                              onSelect={
                                available
                                  ? () => {
                                      setTrayOpen(false);
                                      fileRef.current?.click();
                                    }
                                  : undefined
                              }
                              className="gap-2 px-2"
                            >
                              {title}
                            </DropdownItem>
                          </div>
                        ))}
                      </div>
                    </DropdownContent>
                  </Dropdown>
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
                        {/* Tipos de conteúdo em `Tabs` da plataforma: Emoji é o separador
                            ativo e mostra a grelha; GIF e Stickers ficam como triggers
                            disabled ("em breve" via aria-label, sem title nativo). */}
                        <Tabs defaultValue="emoji" className="gap-1.5">
                          <TabsList aria-label={t("chat.emojiTabsAria")} className="w-[252px] p-0.5">
                            <TabsTrigger
                              value="emoji"
                              className="h-[26px] flex-1 justify-center px-2 py-0 text-[11px] leading-none"
                            >
                              {t("chat.emojiTabEmoji")}
                            </TabsTrigger>
                            {[
                              { value: "gif", label: t("chat.emojiTabGif") },
                              { value: "stickers", label: t("chat.emojiTabStickers") },
                            ].map(({ value, label }) => (
                              <TabsTrigger
                                key={value}
                                value={value}
                                disabled
                                aria-label={`${label} (${t("chat.comingSoon")})`}
                                className="h-[26px] flex-1 justify-center px-2 py-0 text-[11px] leading-none"
                              >
                                {label}
                              </TabsTrigger>
                            ))}
                          </TabsList>
                          <TabsContent value="emoji">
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
                          </TabsContent>
                        </Tabs>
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
                  {caps.includes("sendText") && !editingId && !editingTarget && !pending && (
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
                  {pending ? (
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
