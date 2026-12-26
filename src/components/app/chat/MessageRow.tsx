import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls, useIsPresent } from "motion/react";
import { Copy, Info, MoveRight, Pencil, Pin, PinOff, Reply, SmilePlus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import type { TextFormatting } from "../../../lib/formatting";
import { messageGapMs, messagesGrouped } from "../../../lib/messageGrouping";
import { useI18n } from "../../../lib/i18n";
import type { Capability, Message } from "../../../lib/providers/types";
import {
  MOTION,
  SPRINGS,
  messageMotionKey,
  reducedTransition,
  type MessageLiveEvent,
} from "../../../lib/messageMotion";
import { MessageToolbar, type ToolbarAction } from "../../ui/MessageToolbar";
import type { LightboxImage } from "./BubbleImage";
import { MessageBubble } from "./MessageBubble";
import { MessageMeta } from "./MessageMeta";

function isDeletedMessage(message: Message) {
  return message.deleted || message.text === "[mensagem apagada]";
}

function TombstonePill({
  message,
  animate,
  reduceMotion,
  enableLayout,
  onRemove,
  onEnter,
}: {
  message: Message;
  animate: boolean;
  reduceMotion: boolean;
  enableLayout: boolean;
  onRemove: (message: Message) => void;
  onEnter?: (node: HTMLDivElement | null) => void;
}) {
  const { t } = useI18n();
  const pillRef = useRef<HTMLDivElement>(null);
  const enteredRef = useRef(false);
  const [showRim, setShowRim] = useState(animate && !reduceMotion);
  useLayoutEffect(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    onEnter?.(pillRef.current);
  }, [onEnter]);
  useEffect(() => {
    if (!showRim) return;
    const timer = window.setTimeout(
      () => setShowRim(false),
      Math.round(MOTION.tombstoneRim * 1000) + 20,
    );
    return () => window.clearTimeout(timer);
  }, [showRim]);
  return (
    <motion.div
      ref={pillRef}
      layout={enableLayout}
      initial={
        animate
          ? reduceMotion
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.92, y: 4 }
          : false
      }
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={
        reduceMotion
          ? { opacity: 0, transition: reducedTransition() }
          : {
              opacity: 0,
              scale: 0.94,
              filter: "blur(2px)",
              transition: { duration: 0.14, ease: "easeOut" },
            }
      }
      transition={
        animate
          ? reduceMotion
            ? reducedTransition()
            : {
                opacity: { duration: 0.28, ease: "easeOut" },
                scale: SPRINGS.collapse,
                y: SPRINGS.collapse,
              }
          : undefined
      }
      className="tombstone-pill relative flex items-center gap-1.5 rounded-full border border-line bg-inset px-3 py-1.5 text-[12px] text-ink-secondary"
    >
      {showRim && (
        <motion.span
          aria-hidden="true"
          className="tombstone-rim pointer-events-none absolute inset-0 rounded-full"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: MOTION.tombstoneRim, ease: "easeOut" }}
        />
      )}
      <Trash2 className="size-3.5 shrink-0" aria-hidden />
      <span>{t("chat.deletedPill")}</span>
      <button
        type="button"
        className="focus-aura -mr-1 inline-flex size-6 items-center justify-center rounded-full text-inherit transition-colors hover:text-error"
        title={t("chat.removeDeletedTitle")}
        aria-label={t("chat.removeDeletedAria")}
        onClick={() => onRemove(message)}
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </motion.div>
  );
}

export interface MessageRowProps {
  message: Message;
  prev?: Message;
  next?: Message;
  index: number;
  caps: Capability[];
  formatting?: TextFormatting;
  platformName: string;
  selfLabel: string;
  isLastOutgoing: boolean;
  mountSeq: number;
  editing: boolean;
  replyActive: boolean;
  highlighted: boolean;
  pinned: boolean;
  hits?: Array<[number, number]>;
  activeOrdinal?: number;
  reduceMotion: boolean;
  /** Evento live da row, subscrito uma única vez na ConversationPane. */
  liveEvent?: MessageLiveEvent;
  /** Row antiga fora da janela recente: sem projeção de layout e com
   *  content-visibility para saltar layout/paint enquanto está fora do ecrã. */
  historical: boolean;
  onReact: (message: Message) => void;
  onReply: (message: Message) => void;
  onTogglePin: (message: Message) => void;
  onEdit: (message: Message) => void;
  onDeleteLocal: (message: Message) => void;
  onDeleteRemote: (message: Message) => void;
  onRetrySend: (message: Message) => void;
  onRetryEdit: (message: Message, attemptedText: string) => void;
  onOpenImage: (image: LightboxImage) => void;
  onOpenDetails: (message: Message) => void;
  onOpenEditHistory: (message: Message) => void;
}

export const MessageRow = memo(function MessageRow({
  message,
  prev,
  next,
  index,
  caps,
  formatting,
  platformName,
  selfLabel,
  isLastOutgoing,
  mountSeq,
  editing,
  replyActive,
  highlighted,
  pinned,
  hits,
  activeOrdinal,
  reduceMotion,
  liveEvent,
  historical,
  onReact,
  onReply,
  onTogglePin,
  onEdit,
  onDeleteLocal,
  onDeleteRemote,
  onRetrySend,
  onRetryEdit,
  onOpenImage,
  onOpenDetails,
  onOpenEditHistory,
}: MessageRowProps) {
  const { t } = useI18n();
  const motionKey = messageMotionKey(message);
  const isPresent = useIsPresent();

  const isDeleted = isDeletedMessage(message);
  const groupedWithPrev = messagesGrouped(prev, message);
  const isLastOfGroup = !next || !messagesGrouped(message, next);
  const gapAfterPrev = messageGapMs(prev, message);
  const isOutgoing = message.side === "out";
  const align = isOutgoing ? "items-end" : "items-start";

  // Colapso suave da row na transição bubble → tombstone: a altura do
  // conteúdo é fixada na medida antiga antes do paint (callback do pill) e
  // animada em px com spring — sem FLIP-scale; as rows vizinhas acompanham
  // o fluxo quadro a quadro, sem saltos.
  const contentRef = useRef<HTMLDivElement>(null);
  const contentControls = useAnimationControls();
  const reduceMotionRef = useRef(reduceMotion);
  const prevDeletedRef = useRef(isDeleted);
  const heightModeRef = useRef<"collapse" | "expand" | null>(null);
  const lastAliveHeightRef = useRef(0);
  reduceMotionRef.current = reduceMotion;
  if (prevDeletedRef.current !== isDeleted) {
    prevDeletedRef.current = isDeleted;
    heightModeRef.current = isDeleted ? "collapse" : "expand";
  }

  useLayoutEffect(() => {
    if (isDeleted) return;
    const el = contentRef.current;
    if (el) lastAliveHeightRef.current = el.getBoundingClientRect().height;
  });

  useEffect(
    () => () => {
      contentControls.stop();
      const el = contentRef.current;
      if (el) {
        el.style.overflow = "";
        el.style.height = "";
      }
    },
    [contentControls],
  );

  function handleTombstoneEnter(_node: HTMLDivElement | null) {
    const mode = heightModeRef.current;
    const contentEl = contentRef.current;
    if (mode !== "collapse" || !contentEl) {
      if (mode === "collapse") heightModeRef.current = null;
      return;
    }
    const from = lastAliveHeightRef.current;
    if (reduceMotionRef.current || from <= 0) {
      heightModeRef.current = null;
      return;
    }
    const to = contentEl.getBoundingClientRect().height;
    if (Math.abs(to - from) <= 0.5) {
      heightModeRef.current = null;
      return;
    }
    heightModeRef.current = null;
    contentEl.style.overflow = "hidden";
    contentEl.style.height = `${from}px`;
    contentControls.set({ height: from });
    void contentControls
      .start({ height: to, transition: SPRINGS.collapse })
      .then(() => {
        if (!contentEl.isConnected) return;
        contentControls.set({ height: "auto" });
        contentEl.style.overflow = "";
        contentEl.style.height = "";
      });
  }

  const animateDelete = Boolean(
    liveEvent &&
      liveEvent.seq > mountSeq &&
      liveEvent.kind === "remote-delete",
  );

  const actions = useMemo<ToolbarAction[]>(() => {
    if (isDeleted) return [];
    return [
      ...(caps.includes("reactions")
        ? [
            {
              id: "react",
              label: t("chat.addReaction"),
              icon: SmilePlus,
              onSelect: () => onReact(message),
            } satisfies ToolbarAction,
          ]
        : []),
      ...(caps.includes("reply")
        ? [
            {
              id: "reply",
              label: t("chat.reply"),
              icon: Reply,
              active: replyActive,
              onSelect: () => onReply(message),
            } satisfies ToolbarAction,
          ]
        : []),
      {
        id: "pin",
        label: pinned ? t("chat.unpinMessage") : t("chat.pinMessage"),
        icon: pinned ? PinOff : Pin,
        active: pinned,
        keepOpen: true,
        onSelect: () => onTogglePin(message),
      },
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
      {
        id: "forward",
        label: t("chat.forward"),
        icon: MoveRight,
        onSelect: () => toast(t("chat.forward"), { description: t("chat.forwardDesc") }),
      },
      {
        id: "details",
        label: t("chat.messageDetails"),
        icon: Info,
        onSelect: () => onOpenDetails(message),
      },
      ...(message.side === "out" && caps.includes("edit")
        ? [
            {
              id: "edit",
              label: t("chat.editMessage"),
              icon: Pencil,
              disabled: message.status === "sending",
              onSelect: () => onEdit(message),
            } satisfies ToolbarAction,
          ]
        : []),
      ...(message.status === "failed"
        ? [
            {
              id: "remove-failed",
              label: t("chat.removeMessage"),
              icon: Trash2,
              tone: "danger" as const,
              onSelect: () => onDeleteLocal(message),
            } satisfies ToolbarAction,
          ]
        : message.side === "out" && caps.includes("delete")
          ? [
              {
                id: "delete",
                label: t("chat.deleteForEveryone"),
                icon: Trash2,
                tone: "danger" as const,
                confirm: {
                  label: t("chat.confirmDeleteForEveryone"),
                  durationMs: 3000,
                },
                onSelect: () => onDeleteRemote(message),
              } satisfies ToolbarAction,
            ]
          : []),
    ];
  }, [
    caps,
    isDeleted,
    message,
    onDeleteLocal,
    onDeleteRemote,
    onEdit,
    onOpenDetails,
    onReact,
    onReply,
    onTogglePin,
    pinned,
    replyActive,
    t,
  ]);

  // Saída do tombstone (a row fica; o conteúdo alive dissolve-se na pill).
  // A remoção local é feita pela row (fade/deflate + colapso de altura),
  // porque o AnimatePresence interno não propaga exit quando a row sai.
  // O frame recebe a saída diretamente (blur/scale/opacity) para o bubble
  // antigo não desaparecer num frame; o wrapper faz o mesmo fade para o meta.
  const aliveTombstoneFrameExit = reduceMotion
    ? { opacity: 0, transition: reducedTransition() }
    : {
        opacity: 0,
        filter: "blur(4px)",
        scale: 0.97,
        transition: { duration: MOTION.tombstoneExit, ease: "easeOut" as const },
      };
  const aliveTombstoneWrapperExit = reduceMotion
    ? { opacity: 0, transition: reducedTransition() }
    : {
        opacity: 0,
        transition: { duration: MOTION.tombstoneExit, ease: "easeOut" as const },
      };

  return (
    <motion.div
      layout={historical ? false : "position"}
      data-message-id={message.id}
      data-motion-key={motionKey}
      style={{
        transformOrigin: isOutgoing ? "100% 100%" : "0% 100%",
        ...(historical
          ? {
              contentVisibility: "auto" as const,
              containIntrinsicSize: "auto 96px",
            }
          : null),
      }}
      transition={{ layout: reduceMotion ? { duration: 0 } : SPRINGS.layout }}
      exit={
        reduceMotion
          ? {
              opacity: 0,
              height: 0,
              paddingTop: 0,
              transition: {
                opacity: reducedTransition(),
                height: { duration: 0 },
                paddingTop: { duration: 0 },
              },
            }
          : {
              opacity: 0,
              scale: 0.96,
              height: 0,
              paddingTop: 0,
              transition: {
                opacity: { duration: MOTION.deleteBubble, ease: "easeOut" },
                scale: { duration: MOTION.deleteBubble, ease: [0.22, 1, 0.36, 1] },
                height: { duration: MOTION.deleteCollapse, ease: [0.4, 0, 0.2, 1] },
                paddingTop: {
                  duration: MOTION.deleteCollapse,
                  ease: [0.4, 0, 0.2, 1],
                },
              },
            }
      }
      className={cn(
        "flex w-full flex-col",
        isDeleted ? "items-center" : align,
        index === 0
          ? "pt-0"
          : groupedWithPrev
            ? "pt-1"
            : gapAfterPrev !== undefined
              ? "pt-7"
              : "pt-3.5",
        highlighted && "search-hit-active",
        !isPresent && "overflow-hidden",
      )}
    >
      <motion.div
        ref={contentRef}
        animate={contentControls}
        className={cn(
          "flex w-full flex-col",
          isDeleted ? "items-center" : align,
        )}
      >
        <AnimatePresence mode="wait">
          {isDeleted ? (
            <TombstonePill
              key="tombstone"
              message={message}
              animate={animateDelete}
              reduceMotion={reduceMotion}
              enableLayout={!historical}
              onRemove={onDeleteLocal}
              onEnter={handleTombstoneEnter}
            />
          ) : (
            <motion.div
              key="alive"
              exit={aliveTombstoneWrapperExit}
              style={{ transformOrigin: isOutgoing ? "100% 100%" : "0% 100%" }}
              className={cn("flex w-full flex-col", align)}
            >
              <MessageToolbar
                actions={actions}
                label={t("chat.actionsFor", { author: message.authorName })}
                align={isOutgoing ? "end" : "start"}
                side="top"
                sideOffset={8}
              >
                <MessageBubble
                  message={message}
                  groupedWithPrev={groupedWithPrev}
                  selfLabel={selfLabel}
                  editing={editing}
                  pinned={pinned}
                  hits={hits}
                  activeOrdinal={activeOrdinal}
                  formatting={formatting}
                  liveEvent={liveEvent}
                  mountSeq={mountSeq}
                  reduceMotion={reduceMotion}
                  onOpenImage={onOpenImage}
                  exitMotion={aliveTombstoneFrameExit}
                />
              </MessageToolbar>
              <MessageMeta
                message={message}
                platformName={platformName}
                isLastOfGroup={isLastOfGroup}
                isLastOutgoing={isLastOutgoing}
                liveEvent={liveEvent}
                mountSeq={mountSeq}
                reduceMotion={reduceMotion}
                onRetrySend={onRetrySend}
                onDeleteLocal={onDeleteLocal}
                onRetryEdit={onRetryEdit}
                onOpenEditHistory={onOpenEditHistory}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
});
