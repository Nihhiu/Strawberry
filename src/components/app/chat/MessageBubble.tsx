import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEventHandler,
  type MouseEvent as ReactMouseEvent,
  type MouseEventHandler,
  type PointerEventHandler,
  type Ref,
} from "react";
import { motion, useAnimationControls, type TargetAndTransition } from "motion/react";
import {
  CircleAlert,
  CircleCheck,
  Download,
  FileArchive,
  FileAudio,
  FileCode,
  FileSpreadsheet,
  FileText,
  FileVideo,
  LoaderCircle,
  Paperclip,
  Pin,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  attachmentCategory,
  attachmentFriendlyMeta,
  attachmentTypeLabel,
  displayMessageText,
  isAttachmentPlaceholderText,
} from "../../../lib/attachments";
import { cn } from "../../../lib/cn";
import { stripFormatting, type TextFormatting } from "../../../lib/formatting";
import type { GroupMember } from "../../../lib/groupChat";
import { useI18n } from "../../../lib/i18n";
import { useInView } from "../../../lib/media/useInView";
import { useResolvedMediaUrl } from "../../../lib/media/useResolvedMediaUrl";
import type { AttachmentRef, Message } from "../../../lib/providers/types";
import { saveAttachmentFromUrl } from "../../../lib/saveAttachment";
import { PhoneText } from "../../ui/PhoneText";
import { Tooltip } from "../../ui/Tooltip";
import {
  MOTION,
  SPRINGS,
  fadeTransition,
  messageMotionKey,
  reducedTransition,
  type MessageLiveEvent,
} from "../../../lib/messageMotion";
import {
  releaseAuroraBloom,
  requestAuroraBloom,
  useActiveAuroraBloom,
} from "../../../lib/auroraBloom";
import { usePlaybackSpeedSettings } from "../../../lib/playbackSpeedSettings";
import { PlaybackSpeedDropdown, VoiceNotePlayer } from "../conversation/VoiceNotePlayer";
import { AuroraBurst } from "./AuroraLens";
import { BubbleImage, BubbleSticker, type LightboxImage } from "./BubbleImage";
import { HighlightedMessageText } from "./HighlightedMessageText";

const RECEIVED_BUBBLE_SHADOW =
  "0 1px 0 var(--glass-highlight),0 6px 18px color-mix(in srgb,#4a1f2a 5%,transparent)";

export function isImageAttachment(a: AttachmentRef) {
  return a.kind === "image" || !!a.mimeType?.startsWith("image/");
}

export function isAudioAttachment(a: AttachmentRef) {
  return a.kind === "audio" || a.kind === "voice" || !!a.mimeType?.startsWith("audio/");
}

export function isVideoAttachment(a: AttachmentRef) {
  return a.kind === "video" || !!a.mimeType?.startsWith("video/");
}

export function isStickerAttachment(a: AttachmentRef) {
  return a.kind === "sticker";
}

function fileIconForAttachment(attachment: AttachmentRef): LucideIcon {
  switch (attachmentCategory(attachment)) {
    case "archive":
      return FileArchive;
    case "audio":
      return FileAudio;
    case "video":
      return FileVideo;
    case "spreadsheet":
      return FileSpreadsheet;
    case "code":
      return FileCode;
    default:
      return FileText;
  }
}

type DownloadState = "idle" | "loading" | "success" | "error";

/** Botão de download do cartão de ficheiro: loading/sucesso/erro/indisponível
 *  sem nunca rebentar nem propapar o clique para a bolha (toolbar). */
function FileDownloadButton({
  attachment,
  onAccent,
}: {
  attachment: AttachmentRef;
  onAccent: boolean;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<DownloadState>("idle");
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const url = attachment.url?.trim() ?? "";
  const available = url.length > 0;

  async function handleDownload(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!available || state === "loading") return;
    setState("loading");
    try {
      const savedPath = await saveAttachmentFromUrl(url, attachment.name);
      if (!aliveRef.current) return;
      setState("success");
      if (savedPath) {
        toast(t("chat.download"), {
          description: t("chat.downloadSavedDesc", { path: savedPath }),
        });
      }
    } catch {
      if (!aliveRef.current) return;
      setState("error");
      toast(t("chat.download"), { description: t("chat.fileDownloadErrorDesc") });
    }
  }

  const ariaLabel = !available
    ? t("chat.downloadUnavailable")
    : state === "loading"
      ? t("chat.downloadingAria", { name: attachment.name })
      : state === "success"
        ? t("chat.downloadedAria", { name: attachment.name })
        : state === "error"
          ? t("chat.downloadRetryAria", { name: attachment.name })
          : t("chat.downloadAria", { name: attachment.name });
  const tooltip = !available
    ? t("chat.downloadUnavailable")
    : state === "loading"
      ? t("chat.downloading")
      : state === "success"
        ? t("chat.downloaded")
        : state === "error"
          ? t("chat.downloadRetry")
          : t("chat.download");
  const Icon =
    state === "loading"
      ? LoaderCircle
      : state === "success"
        ? CircleCheck
        : state === "error"
          ? CircleAlert
          : Download;

  return (
    <Tooltip content={tooltip}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-disabled={!available || undefined}
        aria-busy={state === "loading" || undefined}
        onClick={(event) => void handleDownload(event)}
        className={cn(
          "focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-full outline-none transition-colors",
          onAccent
            ? "bg-white/[0.14] text-inherit hover:bg-white/[0.22]"
            : "bg-panel text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)] hover:text-ink",
          !available && "cursor-not-allowed opacity-45 hover:text-ink-secondary",
        )}
      >
        <Icon
          className={cn(
            "size-4",
            state === "loading" && "animate-spin",
            !onAccent && state === "success" && "text-success",
            !onAccent && state === "error" && "text-error",
          )}
          aria-hidden
        />
      </button>
    </Tooltip>
  );
}

/** Cartão de ficheiro na bolha (substitui o chip minúsculo): tipo/tamanho
 *  calculados no frontend a partir de name/mimeType/sizeBytes. */
function AttachmentFileCard({
  attachment,
  onAccent,
  className,
}: {
  attachment: AttachmentRef;
  onAccent: boolean;
  className?: string;
}) {
  const typeLabel = attachmentTypeLabel(attachment);
  const metaLabel = attachmentFriendlyMeta(attachment);
  const Icon = fileIconForAttachment(attachment);
  return (
    <span
      className={cn(
        "flex w-[min(288px,72vw)] max-w-full items-center gap-2.5 rounded-[13px] p-2.5 text-left",
        onAccent ? "bg-white/[0.12] text-inherit" : "bg-inset text-ink",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[10px]",
          onAccent
            ? "bg-white/[0.14] text-inherit"
            : "bg-panel text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)]",
        )}
      >
        <Icon className="size-[17px]" strokeWidth={1.9} />
        <span className="max-w-[34px] truncate text-[7.5px] font-bold uppercase leading-none tracking-[0.03em]">
          {typeLabel}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span
          className="line-clamp-2 block break-words text-[12.5px] font-semibold leading-snug"
          title={attachment.name}
        >
          {attachment.name}
        </span>
        <span
          className={cn(
            "mt-1 block truncate text-[10.5px] font-medium leading-none",
            onAccent ? "text-inherit opacity-75" : "text-ink-muted",
          )}
        >
          {metaLabel}
        </span>
      </span>
      <FileDownloadButton attachment={attachment} onAccent={onAccent} />
    </span>
  );
}

/** Áudio genérico (kind !== "voice"): player nativo + seletor de velocidade
 *  partilhado, que persiste como padrão para os restantes áudios. */
function AudioAttachmentPlayer({
  url,
  name,
  durationMs,
  sizeBytes,
  outgoing = false,
}: {
  url: string;
  name: string;
  durationMs?: number;
  sizeBytes?: number;
  outgoing?: boolean;
}) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackSpeed = usePlaybackSpeedSettings((s) => s.playbackSpeed);
  const { ref: viewRef, inView } = useInView<HTMLSpanElement>();
  const media = useResolvedMediaUrl(url, { sizeBytes, enabled: inView });
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const resolvedUrl = media.status === "ready" && !failed ? media.src : undefined;

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackSpeed;
  }, [playbackSpeed]);

  if (!resolvedUrl) {
    const waiting = !failed && (media.status === "loading" || media.status === "idle");
    const canRetry = failed || media.status === "failed";
    return (
      <span ref={viewRef} className="mt-2 block w-[min(320px,62vw)] max-w-full">
        <span
          className={cn(
            "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]",
            outgoing
              ? "bg-white/[0.12] text-inherit"
              : "bg-inset text-ink-secondary",
            waiting && "animate-pulse",
          )}
        >
          <Paperclip className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-medium">
            {name}
            {durationMs != null ? ` · ${Math.round(durationMs / 1000)}s` : ""}
          </span>
          {canRetry ? (
            <button
              type="button"
              className="focus-aura shrink-0 text-[11px] font-semibold underline"
              onClick={() => {
                setFailed(false);
                setRetryNonce((n) => n + 1);
                media.retry();
              }}
            >
              {t("chat.tryAgain")}
            </button>
          ) : media.status === "too-large" ? (
            <span className="shrink-0 text-[10.5px] opacity-70">
              {t("people.filesPreviewUnavailable")}
            </span>
          ) : null}
        </span>
      </span>
    );
  }

  return (
    <span ref={viewRef} className="mt-2 block w-[min(320px,62vw)] max-w-full">
      <audio
        key={retryNonce}
        ref={audioRef}
        controls
        preload="metadata"
        src={resolvedUrl}
        aria-label={name}
        className="w-full"
        onError={() => setFailed(true)}
        onLoadedMetadata={(event) => {
          event.currentTarget.playbackRate = playbackSpeed;
        }}
      />
      <span className="mt-1 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11px] opacity-70">
          {name}
          {durationMs != null ? ` · ${Math.round(durationMs / 1000)}s` : ""}
        </span>
        <PlaybackSpeedDropdown compact />
      </span>
    </span>
  );
}

/** Vídeo de anexo: resolve a URL lazy (sbmedia://) e mostra um chip honesto
 *  enquanto carrega ou se não for possível carregar. */
function VideoAttachmentPlayer({
  url,
  name,
  sizeBytes,
  outgoing = false,
  className,
}: {
  url: string;
  name: string;
  sizeBytes?: number;
  outgoing?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const { ref: viewRef, inView } = useInView<HTMLSpanElement>();
  const media = useResolvedMediaUrl(url, { sizeBytes, enabled: inView });
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const resolvedUrl = media.status === "ready" && !failed ? media.src : undefined;

  if (!resolvedUrl) {
    const waiting = !failed && (media.status === "loading" || media.status === "idle");
    const canRetry = failed || media.status === "failed";
    return (
      <span ref={viewRef} className={cn("block w-[min(320px,62vw)] max-w-full", className)}>
        <span
          className={cn(
            "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]",
            outgoing
              ? "bg-white/[0.12] text-inherit"
              : "bg-inset text-ink-secondary",
            waiting && "animate-pulse",
          )}
        >
          <Paperclip className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
          {canRetry ? (
            <button
              type="button"
              className="focus-aura shrink-0 text-[11px] font-semibold underline"
              onClick={() => {
                setFailed(false);
                setRetryNonce((n) => n + 1);
                media.retry();
              }}
            >
              {t("chat.tryAgain")}
            </button>
          ) : media.status === "too-large" ? (
            <span className="shrink-0 text-[10.5px] opacity-70">
              {t("people.filesPreviewUnavailable")}
            </span>
          ) : null}
        </span>
      </span>
    );
  }

  return (
    <span ref={viewRef} className={cn("block w-[min(320px,62vw)] max-w-full", className)}>
      <video
        key={retryNonce}
        controls
        preload="metadata"
        src={resolvedUrl}
        aria-label={name}
        className="w-full rounded-[10px]"
        onError={() => setFailed(true)}
      />
      <span className="mt-1 block truncate text-[11px] opacity-70">{name}</span>
    </span>
  );
}

type Entrance = "none" | "send" | "receive" | "receive-next" | "restore";

function resolveEntrance(
  liveEvent: MessageLiveEvent | undefined,
  mountSeq: number,
): Entrance {
  if (!liveEvent || liveEvent.seq <= mountSeq) return "none";
  if (liveEvent.kind === "send") return "send";
  if (liveEvent.kind === "receive") {
    return liveEvent.burst && liveEvent.burst > 0 ? "receive-next" : "receive";
  }
  if (liveEvent.kind === "restore") return "restore";
  return "none";
}

/** Props que o MessageToolbar injeta via cloneElement na anchor (bubble). */
type ToolbarAnchorProps = {
  ref?: Ref<HTMLDivElement>;
  tabIndex?: number;
  onPointerEnter?: PointerEventHandler<HTMLDivElement>;
  onPointerLeave?: PointerEventHandler<HTMLDivElement>;
  onPointerDown?: PointerEventHandler<HTMLDivElement>;
  onContextMenu?: MouseEventHandler<HTMLDivElement>;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  onClick?: MouseEventHandler<HTMLDivElement>;
};

export function MessageBubble({
  message,
  groupedWithPrev,
  selfLabel,
  editing,
  pinned = false,
  hits,
  activeOrdinal,
  liveEvent,
  mountSeq,
  reduceMotion,
  onOpenImage,
  exitMotion,
  formatting,
  mentionMembers,
  onMentionClick,
  layout = "bubbles",
  ...anchorProps
}: {
  message: Message;
  groupedWithPrev: boolean;
  selfLabel: string;
  editing: boolean;
  pinned?: boolean;
  /** "discord": sem bolha — texto plano a toda a largura, citação em linha. */
  layout?: "bubbles" | "discord";
  hits?: Array<[number, number]>;
  activeOrdinal?: number;
  liveEvent?: MessageLiveEvent;
  mountSeq: number;
  reduceMotion: boolean;
  onOpenImage: (image: LightboxImage) => void;
  exitMotion?: TargetAndTransition;
  formatting?: TextFormatting;
  /** Diretório de membros/DMs para resolver e renderizar tags `@handle`. */
  mentionMembers?: readonly GroupMember[];
  onMentionClick?: (handle: string, member: GroupMember | undefined, anchor: DOMRect) => void;
} & ToolbarAnchorProps) {
  const { t } = useI18n();
  const { ref: forwardedRef, ...anchorRest } = anchorProps;
  const motionKey = messageMotionKey(message);
  const [entrance] = useState<Entrance>(() => resolveEntrance(liveEvent, mountSeq));

  const shellControls = useAnimationControls();
  const textControls = useAnimationControls();
  const frameRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const setFrameRef = useCallback(
    (node: HTMLDivElement | null) => {
      frameRef.current = node;
      if (typeof forwardedRef === "function") {
        forwardedRef(node);
      } else if (forwardedRef && typeof forwardedRef === "object") {
        (forwardedRef as { current: HTMLDivElement | null }).current = node;
      }
    },
    [forwardedRef],
  );
  const preEditRef = useRef<{ width: number; height: number } | null>(null);
  const wasEditingRef = useRef(false);
  const editPhaseSeqRef = useRef(0);
  const seenLiveSeqRef = useRef(liveEvent?.seq ?? 0);
  const [glassMoment, setGlassMoment] = useState(
    () => entrance === "send" && !reduceMotion,
  );
  const [editGhost, setEditGhost] = useState<{ seq: number; text: string } | null>(null);
  const [editPhase, setEditPhase] = useState<"out" | "in" | null>(null);
  const [sweepSeq, setSweepSeq] = useState(0);
  const [errorRimSeq, setErrorRimSeq] = useState(0);
  const timersRef = useRef<number[]>([]);

  const activeSendBloom = useActiveAuroraBloom(motionKey, "send");
  const activeEditBloom = useActiveAuroraBloom(motionKey, "edit");

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  };

  useEffect(
    () => () => {
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
      editPhaseSeqRef.current += 1;
      const frameEl = frameRef.current;
      if (frameEl) {
        frameEl.style.width = "";
        frameEl.style.height = "";
      }
      const bodyEl = bodyRef.current;
      if (bodyEl) bodyEl.style.height = "";
    },
    [],
  );

  // Medidas do frame no início da edição: o commit faz um hold curto com as
  // dimensões antigas (ghost no layout original) antes de libertar para o
  // layout final auto do texto novo.
  useLayoutEffect(() => {
    if (editing && !wasEditingRef.current) {
      const frameEl = frameRef.current;
      if (frameEl) {
        const rect = frameEl.getBoundingClientRect();
        preEditRef.current = { width: rect.width, height: rect.height };
      }
    }
    wasEditingRef.current = editing;
  }, [editing]);



  // ── Entrada de envio: droplet compacto → tensão horizontal → spring ────
  useEffect(() => {
    if (entrance !== "send") return;
    if (reduceMotion) {
      shellControls.set({ scaleX: 1, scaleY: 1, opacity: 0.55 });
      void shellControls.start({ opacity: 1, transition: reducedTransition() });
      return;
    }
    let cancelled = false;
    shellControls.set({ scaleX: 0.76, scaleY: 0.66, opacity: 0.58 });
    void (async () => {
      await shellControls.start({
        scaleX: 1.02,
        scaleY: 0.98,
        opacity: 0.84,
        transition: SPRINGS.sendOpen,
      });
      if (cancelled) return;
      await shellControls.start({
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        transition: SPRINGS.sendSettle,
      });
    })();
    return () => {
      cancelled = true;
      shellControls.stop();
    };
  }, [entrance, reduceMotion, shellControls]);

  // ── Momento Aurora-glass do envio (~380 ms) + bloom/lens único ──────────
  useEffect(() => {
    if (entrance !== "send") return;
    if (reduceMotion) {
      setGlassMoment(false);
      return;
    }
    requestAuroraBloom({
      key: motionKey,
      kind: "send",
      lens: true,
      durationMs: MOTION.sendGlassMs,
    });
    const timer = window.setTimeout(() => setGlassMoment(false), MOTION.sendGlassMs);
    return () => {
      window.clearTimeout(timer);
      releaseAuroraBloom(motionKey, "send");
    };
  }, [entrance, motionKey, reduceMotion]);

  // Liberta a lens/bloom de edição se a bubble desmontar a meio do gesto.
  useEffect(
    () => () => {
      releaseAuroraBloom(motionKey, "edit");
    },
    [motionKey],
  );

  function clearEditHoldStyles() {
    const frameEl = frameRef.current;
    if (frameEl) {
      frameEl.style.width = "";
      frameEl.style.height = "";
    }
    const bodyEl = bodyRef.current;
    if (bodyEl) bodyEl.style.height = "";
  }

  function startEditReveal(seq: number, delay: number) {
    setEditPhase("in");
    setEditGhost(null);
    shellControls.set({ scaleX: 1.018, scaleY: 0.97, opacity: 1 });
    void shellControls.start({ scaleX: 1, scaleY: 1, transition: SPRINGS.editSquash });
    setSweepSeq(seq);
    schedule(
      () => setSweepSeq(0),
      Math.round((delay + MOTION.editSweep + 0.08) * 1000),
    );
    requestAuroraBloom({
      key: motionKey,
      kind: "edit",
      lens: false,
      durationMs: MOTION.editBloomMs,
    });
    schedule(
      () => releaseAuroraBloom(motionKey, "edit"),
      Math.round((delay + MOTION.editBloomMs) * 1000) + 20,
    );
    textControls.set({ opacity: 0, y: 4, filter: "blur(2px)" });
    void textControls.start({
      opacity: 1,
      y: 0,
      filter: "blur(0px)",
      transition: {
        duration: MOTION.editNewDuration,
        delay,
        ease: "easeOut",
      },
    });
    schedule(
      () => {
        if (editPhaseSeqRef.current === seq) setEditPhase(null);
      },
      Math.round((delay + MOTION.editNewDuration) * 1000) + 120,
    );
  }

  function finishEditHold(seq: number) {
    if (editPhaseSeqRef.current !== seq) return;
    clearEditHoldStyles();
    startEditReveal(seq, 0);
  }

  // ── Eventos live posteriores ao mount (edição, falhas) ──────────────────
  // Layout effect: o hold de dimensões/ghost tem de ficar aplicado antes do
  // primeiro paint do commit (sem frame de texto novo fora do sítio).
  useLayoutEffect(() => {
    if (!liveEvent) return;
    if (liveEvent.seq === seenLiveSeqRef.current) return;
    if (liveEvent.seq <= mountSeq) {
      seenLiveSeqRef.current = liveEvent.seq;
      return;
    }
    seenLiveSeqRef.current = liveEvent.seq;

    if (liveEvent.kind === "edit-commit") {
      editPhaseSeqRef.current = liveEvent.seq;
      const previousText = liveEvent.previousText ?? message.text;
      if (reduceMotion) {
        clearEditHoldStyles();
        setEditPhase(null);
        setEditGhost(null);
        textControls.set({ opacity: 0.35 });
        void textControls.start({ opacity: 1, transition: reducedTransition() });
        return;
      }
      const pre = preEditRef.current;
      const frameEl = frameRef.current;
      const bodyEl = bodyRef.current;
      if (pre && frameEl && bodyEl) {
        // Fase 1 (~170 ms): segura as dimensões antigas; ghost antigo no
        // layout original (mesma largura/padding) esvanece; texto novo fica
        // fora de vista (data-edit-hold). Sem overflow hidden nem reflow.
        frameEl.style.width = `${pre.width}px`;
        frameEl.style.height = `${pre.height}px`;
        bodyEl.style.height = `${pre.height}px`;
        setEditPhase("out");
        setEditGhost({ seq: liveEvent.seq, text: previousText });
        textControls.set({ opacity: 0, y: 0, filter: "blur(0px)" });
        schedule(
          () => finishEditHold(liveEvent.seq),
          Math.round(MOTION.editOldOut * 1000) + 20,
        );
      } else {
        // Fallback (sem medidas): crossfade no sítio, sem hold.
        setEditGhost({ seq: liveEvent.seq, text: previousText });
        startEditReveal(liveEvent.seq, MOTION.editNewDelay);
        schedule(
          () => setEditGhost(null),
          Math.round((MOTION.editOldOut + MOTION.editNewDelay) * 1000) + 80,
        );
      }
    } else if (liveEvent.kind === "edit-failed") {
      // Rewind curto: cancela o momento de celebração (sweep/lens/squash) e
      // devolve o texto antigo com um pequeno assentamento, sem segundo gesto.
      editPhaseSeqRef.current += 1;
      clearEditHoldStyles();
      setEditPhase(null);
      setEditGhost(null);
      setSweepSeq(0);
      releaseAuroraBloom(motionKey, "edit");
      if (reduceMotion) {
        textControls.set({ opacity: 0.4, y: 0, filter: "blur(0px)" });
        void textControls.start({ opacity: 1, transition: reducedTransition() });
        void shellControls.start({
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          transition: reducedTransition(),
        });
      } else {
        textControls.set({ opacity: 0.65, y: -2, filter: "blur(2px)" });
        void textControls.start({
          opacity: 1,
          y: 0,
          filter: "blur(0px)",
          transition: { duration: MOTION.editFailure, ease: "easeOut" },
        });
        void shellControls.start({
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          transition: { duration: MOTION.editFailure, ease: "easeOut" },
        });
        setErrorRimSeq(liveEvent.seq);
      }
    } else if (liveEvent.kind === "send-failed") {
      if (!reduceMotion) setErrorRimSeq(liveEvent.seq);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    liveEvent,
    mountSeq,
    reduceMotion,
    motionKey,
    message.text,
    shellControls,
    textControls,
  ]);

  const isOutgoing = message.side === "out";
  const flat = layout === "discord";
  const onAccent = isOutgoing && !flat;
  const allAttachments = message.attachments ?? [];
  // Texto real: placeholders antigos de anexo (`[CIOP.gp]`/`CIOP.gp`) não
  // contam como texto nem como legenda.
  const displayText = displayMessageText(message);
  const hasDisplayText = Boolean(displayText);
  // Bridges antigas/persistidas podem trazer replyTo sem text/author strings
  // (ex.: id solto); coagir para "" em vez de propagar undefined ao parser/UI.
  const replyTextRaw =
    message.replyTo && typeof message.replyTo.text === "string" ? message.replyTo.text : "";
  const replyText = message.replyTo
    ? isAttachmentPlaceholderText(replyTextRaw)
      ? "📎"
      : replyTextRaw
    : "";
  const replyAuthor = message.replyTo?.authorIsYou
    ? selfLabel
    : typeof message.replyTo?.author === "string"
      ? message.replyTo.author
      : "";
  const stickerAttachments = allAttachments.filter((a) => isStickerAttachment(a));
  // Sticker sozinho (sem texto/resposta): sem chrome de bolha, só a mídia.
  const stickerOnly =
    stickerAttachments.length > 0 &&
    stickerAttachments.length === allAttachments.length &&
    !hasDisplayText &&
    !message.replyTo &&
    !editing;
  const isImage = allAttachments.some((a) => !isStickerAttachment(a) && isImageAttachment(a));
  const receivedShadow = flat || isOutgoing ? undefined : { boxShadow: RECEIVED_BUBBLE_SHADOW };

  // Frame: receção assenta de baixo-esquerda (11px, .935→1, ~440 ms); bursts
  // seguintes deslizam 6px em ~280 ms; restore é um fade calmo de ~260 ms.
  const frameInitial =
    entrance === "receive" && !reduceMotion
      ? { opacity: 0, y: 11, scale: 0.935 }
      : entrance === "receive-next" && !reduceMotion
        ? { opacity: 0, y: 6 }
        : entrance === "receive" || entrance === "receive-next" || entrance === "restore"
          ? { opacity: 0 }
          : false;
  const frameAnimate =
    entrance === "restore"
      ? { opacity: 1 }
      : { opacity: 1, y: 0, scale: 1 };
  const frameTransition =
    entrance === "receive" && !reduceMotion
      ? {
          opacity: { duration: 0.22, ease: "easeOut" as const },
          y: SPRINGS.receive,
          scale: SPRINGS.receive,
        }
      : entrance === "receive-next" && !reduceMotion
        ? {
            opacity: { duration: 0.24, ease: "easeOut" as const },
            y: { duration: MOTION.receiveNext, ease: [0.22, 1, 0.36, 1] as const },
          }
        : entrance === "receive" || entrance === "receive-next" || entrance === "restore"
          ? reduceMotion
            ? reducedTransition()
            : { duration: MOTION.restore, ease: "easeOut" as const }
          : undefined;

  const sendContentTransition = reduceMotion
    ? reducedTransition()
    : fadeTransition(MOTION.sendContentDuration, MOTION.sendContentDelay);

  return (
    <motion.div
      {...anchorRest}
      ref={setFrameRef}
      data-editing={editing && editPhase === null ? "true" : undefined}
      initial={frameInitial}
      animate={frameAnimate}
      exit={exitMotion}
      transition={frameTransition}
      style={{ transformOrigin: flat ? "0% 100%" : isOutgoing ? "100% 100%" : "0% 100%" }}
      className={cn(
        "message-frame relative isolate text-[14px] leading-[1.52] sm:text-[14.5px]",
        flat
          ? "w-full max-w-none text-[15px] leading-[1.45]"
          : cn(
              "max-w-[min(432px,88%)] rounded-[18px]",
              isOutgoing
                ? cn(
                    "message-bubble-out-frame rounded-br-[6px]",
                    groupedWithPrev && "rounded-tr-[6px]",
                  )
                : cn(
                    "rounded-bl-[6px]",
                    groupedWithPrev && "rounded-tl-[6px]",
                  ),
            ),
      )}
    >
      {activeSendBloom && <AuroraBurst kind="send" lens reduceMotion={reduceMotion} />}
      {activeEditBloom && <AuroraBurst kind="edit" lens={false} reduceMotion={reduceMotion} />}

      <div ref={bodyRef} className="message-bubble-body relative z-0 rounded-[inherit]">
      <motion.div
        aria-hidden="true"
        data-glass-moment={glassMoment ? "true" : "false"}
        initial={
          entrance === "send"
            ? reduceMotion
              ? { opacity: 0.55 }
              : { scaleX: 0.76, scaleY: 0.66, opacity: 0.58 }
            : false
        }
        animate={shellControls}
        style={{
          transformOrigin: flat ? "0% 100%" : isOutgoing ? "100% 100%" : "0% 100%",
          ...receivedShadow,
        }}
        className={cn(
          "message-shell pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]",
          flat || stickerOnly
            ? undefined
            : isOutgoing
              ? "message-bubble-out"
              : "border border-line bg-panel",
        )}
      >
        {sweepSeq > 0 && !reduceMotion && (
          <motion.span
            key={sweepSeq}
            aria-hidden="true"
            className="message-sweep"
            initial={{ x: "-120%", opacity: 0 }}
            animate={{ x: "120%", opacity: [0, 1, 0.85, 0] }}
            transition={{
              duration: MOTION.editSweep,
              ease: [0.22, 1, 0.36, 1],
              opacity: { duration: MOTION.editSweep, times: [0, 0.22, 0.62, 1], ease: "easeOut" },
            }}
          />
        )}
      </motion.div>

      {errorRimSeq > 0 && !reduceMotion && (
        <motion.span
          key={errorRimSeq}
          aria-hidden="true"
          className="message-error-rim pointer-events-none absolute inset-0 rounded-[inherit]"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0] }}
          transition={{ duration: 0.34, times: [0, 0.25, 1], ease: "easeOut" }}
        />
      )}

      {entrance === "receive" && (
        <motion.span
          aria-hidden="true"
          className="message-dew pointer-events-none absolute inset-0 rounded-[inherit]"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={
            reduceMotion
              ? reducedTransition()
              : { duration: MOTION.receiveDew, ease: "easeOut" }
          }
        />
      )}

      <motion.div
        initial={entrance === "send" ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={entrance === "send" ? sendContentTransition : undefined}
        data-edit-hold={editPhase === "out" ? "true" : undefined}
        className={cn(
          "message-bubble-content relative z-10",
          flat || stickerOnly
            ? "px-0 py-0 text-ink"
            : cn("px-4 py-3", isOutgoing ? "text-[#fbf7f4]" : "text-ink"),
        )}
      >
        {message.replyTo && flat && (
          <div
            title={replyText}
            className="mb-1 flex max-w-full items-end gap-1.5 text-[12px] leading-tight text-ink-muted"
          >
            <span
              aria-hidden
              className="mb-[1px] h-[13px] w-5 shrink-0 rounded-bl-[7px] border-b-2 border-l-2 border-current opacity-60"
            />
            <span className="min-w-0 truncate">
              <span className="font-semibold text-ink-secondary">
                <PhoneText value={replyAuthor} />
              </span>{" "}
              <span>{formatting ? stripFormatting(replyText, formatting) : replyText}</span>
            </span>
          </div>
        )}
        {message.replyTo && !flat && (
          <div
            title={replyText}
            className={cn(
              "mb-2 flex gap-2 rounded-[10px] px-2.5 py-2",
              isOutgoing ? "bg-white/[0.12]" : "bg-berry/[0.08]",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "w-[3px] shrink-0 rounded-full",
                isOutgoing ? "bg-white/70" : "bg-berry",
              )}
            />
            <span className="min-w-0">
              <span
                className={cn(
                  "block truncate text-[12px] font-semibold leading-tight",
                  isOutgoing ? "text-white" : "text-berry",
                )}
              >
                <PhoneText value={replyAuthor} />
              </span>
              <span
                className={cn(
                  "mt-0.5 block text-[12.5px] leading-snug line-clamp-2",
                  isOutgoing ? "text-white/85" : "text-ink-secondary",
                )}
              >
                {formatting ? stripFormatting(replyText, formatting) : replyText}
              </span>
            </span>
          </div>
        )}
        {stickerAttachments.length > 0 && (
          <div className={cn("flex flex-col gap-1.5", !stickerOnly && "mt-2")}>
            {stickerAttachments.map((a, attachIndex) => (
              <BubbleSticker
                key={`${a.name}-${attachIndex}`}
                attachment={a}
                reduceMotion={reduceMotion}
                inline={!stickerOnly}
              />
            ))}
          </div>
        )}
        {isImage && (
          <div className="mt-2 flex flex-col gap-1.5">
            {(message.attachments ?? [])
              .filter((a) => !isStickerAttachment(a) && isImageAttachment(a))
              .map((a, attachIndex) => (
                <BubbleImage
                  key={`${a.name}-${attachIndex}`}
                  attachment={a}
                  caption={displayText ? (formatting ? stripFormatting(displayText, formatting) : displayText) : undefined}
                  onOpen={onOpenImage}
                />
              ))}
          </div>
        )}
        {displayText && (
          <div
            className={cn(
              "relative",
              (isImage || stickerAttachments.length > 0) && "mt-2",
            )}
          >
            <motion.span
              animate={textControls}
              className="block whitespace-pre-wrap break-words"
            >
              <HighlightedMessageText
                text={displayText}
                ranges={hits}
                activeOrdinal={activeOrdinal}
                clickableLinks
                formatting={formatting}
                mentionMembers={mentionMembers}
                onMentionClick={onMentionClick}
              />
            </motion.span>
          </div>
        )}
        {(message.attachments ?? [])
          .filter((a) => !isStickerAttachment(a) && !isImageAttachment(a))
          .map((a, attachIndex) => {
            if (a.kind === "voice" && a.url) {
              // Nota de voz: player custom com waveform; sem URL cai no chip.
              return (
                <span
                  key={`${a.name}-${attachIndex}`}
                  className={cn(
                    "block w-[min(368px,80vw)] max-w-full",
                    // Sem conteúdo antes do player, o mt-2 só desalinhava o
                    // padding vertical da bolha (player fora do centro).
                    (hasDisplayText || message.replyTo || isImage || stickerAttachments.length > 0 || attachIndex > 0) && "mt-2",
                  )}
                >
                  <VoiceNotePlayer
                    url={a.url}
                    waveform={a.waveform}
                    durationMs={a.durationMs}
                    mimeType={a.mimeType}
                    sizeBytes={a.sizeBytes}
                  />
                </span>
              );
            }
            return isAudioAttachment(a) && a.url ? (
              // Áudio recebido ou otimista: player nativo (kind !== "voice");
              // sem URL (bytes perdidos ao persistir) cai no cartão de ficheiro.
              <AudioAttachmentPlayer
                key={`${a.name}-${attachIndex}`}
                url={a.url}
                name={a.name}
                durationMs={a.durationMs}
                sizeBytes={a.sizeBytes}
                outgoing={onAccent}
              />
            ) : isVideoAttachment(a) && a.url ? (
              // Vídeo recebido ou otimista: player nativo; sem URL (bytes
              // perdidos ao persistir) cai no cartão de ficheiro abaixo.
              <VideoAttachmentPlayer
                key={`${a.name}-${attachIndex}`}
                url={a.url}
                name={a.name}
                sizeBytes={a.sizeBytes}
                outgoing={onAccent}
                className={cn(
                  (hasDisplayText || message.replyTo || isImage || stickerAttachments.length > 0 || attachIndex > 0) && "mt-2",
                )}
              />
            ) : (
              <AttachmentFileCard
                key={`${a.name}-${attachIndex}`}
                attachment={a}
                onAccent={onAccent}
                className={cn(
                  (hasDisplayText || message.replyTo || isImage || stickerAttachments.length > 0 || attachIndex > 0) && "mt-2",
                )}
              />
            );
          })}
      </motion.div>
      {editGhost && editGhost.text !== message.text && (
        <span
          aria-hidden="true"
          className="edit-ghost pointer-events-none absolute inset-0 z-20 block rounded-[inherit]"
        >
          <motion.span
            key={`${editGhost.seq}-${editGhost.text}`}
            className={cn(
              "block whitespace-pre-wrap break-words text-[14px] leading-[1.52] sm:text-[14.5px]",
              flat ? "px-0 py-0 text-ink" : cn("px-4 py-3", isOutgoing ? "text-[#fbf7f4]" : "text-ink"),
            )}
            initial={reduceMotion ? { opacity: 1 } : { opacity: 1, filter: "blur(0px)" }}
            animate={reduceMotion ? { opacity: 0 } : { opacity: 0, filter: "blur(4px)" }}
            transition={
              reduceMotion
                ? reducedTransition()
                : { duration: MOTION.editOldOut, ease: "easeOut" }
            }
          >
            {formatting ? stripFormatting(editGhost.text, formatting) : editGhost.text}
          </motion.span>
        </span>
      )}
      </div>
      {pinned && (
        <span
          title={t("chat.pinnedMessage")}
          className={cn(
            "pointer-events-none absolute -top-1 z-20 inline-flex text-berry drop-shadow-[0_1px_1px_rgba(28,21,24,0.18)]",
            flat ? "right-0" : isOutgoing ? "-right-1" : "-left-1",
          )}
        >
          <Pin className="size-[13px]" strokeWidth={2.3} aria-hidden />
          <span className="sr-only">{t("chat.pinnedMessage")}</span>
        </span>
      )}
    </motion.div>
  );
}
