import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls, useIsPresent } from "motion/react";
import { Copy, Info, MoveRight, Pencil, Pin, PinOff, Reply, SmilePlus, Sticker, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import type { TextFormatting } from "../../../lib/formatting";
import type { ChatLayout } from "../../../lib/chatLayoutSettings";
import {
  formatMessageClock,
  formatMessageDateTime,
  messageGapMs,
  messageTimestamp,
  messagesGrouped,
} from "../../../lib/messageGrouping";
import { useI18n } from "../../../lib/i18n";
import type { GroupMember } from "../../../lib/groupChat";
import type { Capability, Message, MessageStatus } from "../../../lib/providers/types";
import {
  MOTION,
  SPRINGS,
  messageMotionKey,
  reducedTransition,
  type MessageLiveEvent,
} from "../../../lib/messageMotion";
import { Avatar } from "../../ui/Avatar";
import { MessageToolbar, type ToolbarAction } from "../../ui/MessageToolbar";
import { PhoneText } from "../../ui/PhoneText";
import type { LightboxImage } from "./BubbleImage";
import { MAX_LAZY_MEDIA_BYTES } from "../../../lib/media/attachmentMedia";
import { saveAttachmentAsSticker } from "../../../lib/stickers/saveAsStickerToast";
import { MessageBubble, isImageAttachment, isStickerAttachment, isVideoAttachment } from "./MessageBubble";
import { MessageMeta, messageMetaLabel } from "./MessageMeta";
import { ChosenNameIcon } from "./MemberRoleIcon";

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
  /** Grupos: identidade de quem enviou (avatar + nome na 1.ª bolha da série).
   *  Ausente em DMs e nas minhas mensagens. */
  sender?: GroupMember;
  /** Organização visual: "bubbles" (predefinido) ou "discord" (plano). */
  chatLayout?: ChatLayout;
  /** Modo Discord: identidade de quem enviou, nos dois lados (DM e grupo). */
  author?: GroupMember;
  /** Grupos: membros que leram esta mensagem (watermark de leitores). */
  readers?: GroupMember[];
  /** Grupos: estado do recibo sem nunca acender `read` sem leitores confirmados. */
  receiptStatus?: MessageStatus;
  /** Diretório de menções: membros do grupo + DMs visíveis. */
  mentionMembers?: readonly GroupMember[];
  onMentionClick?: (handle: string, member: GroupMember | undefined, anchor: DOMRect) => void;
  onAuthorClick?: (member: GroupMember, anchor: DOMRect) => void;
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
  sender,
  chatLayout = "bubbles",
  author,
  readers,
  receiptStatus,
  mentionMembers,
  onMentionClick,
  onAuthorClick,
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
  const { t, language } = useI18n();
  const motionKey = messageMotionKey(message);
  const isPresent = useIsPresent();

  const isDeleted = isDeletedMessage(message);
  const groupedWithPrev = messagesGrouped(prev, message);
  const isLastOfGroup = !next || !messagesGrouped(message, next);
  const gapAfterPrev = messageGapMs(prev, message);
  const isOutgoing = message.side === "out";
  const align = isOutgoing ? "items-end" : "items-start";
  // Em grupos, mensagens recebidas ganham uma gutter de 24 px com o avatar do
  // autor no início de cada série; o nome fica por cima da primeira bolha.
  const senderIdentity = !isOutgoing && sender ? sender : undefined;
  const showSenderAvatar = Boolean(senderIdentity) && !groupedWithPrev;
  // Modo Discord: sem bolhas, tudo alinhado à esquerda; cada grupo (e cada
  // resposta) abre com avatar + nome + data, e as continuações só mostram a
  // hora pequena no gutter ao passar o rato.
  const discord = chatLayout === "discord";
  const discordAuthor = discord ? author : undefined;
  const discordHeader = Boolean(discordAuthor) && (!groupedWithPrev || Boolean(message.replyTo));
  const discordName = discordAuthor?.isSelf ? selfLabel : discordAuthor?.name;
  const discordDate =
    formatMessageDateTime(messageTimestamp(message), language) ??
    messageMetaLabel(message.atLabel, platformName);
  const discordClock = formatMessageClock(messageTimestamp(message), language);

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
    const stickerSource = (message.attachments ?? []).find(
      (a) =>
        !!a.url &&
        (a.sizeBytes == null || a.sizeBytes <= MAX_LAZY_MEDIA_BYTES) &&
        (isStickerAttachment(a) || isImageAttachment(a) || isVideoAttachment(a)),
    );
    // Ordem: responder/reagir → copiar/editar → fixar/encaminhar/detalhes →
    // eliminar (destrutivo, sempre por último e afastado do Editar).
    return [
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
      {
        id: "pin",
        label: pinned ? t("chat.unpinMessage") : t("chat.pinMessage"),
        icon: pinned ? PinOff : Pin,
        active: pinned,
        keepOpen: true,
        onSelect: () => onTogglePin(message),
      },
      {
        id: "forward",
        label: t("chat.forward"),
        icon: MoveRight,
        onSelect: () => toast(t("chat.forward"), { description: t("chat.forwardDesc") }),
      },
      ...(stickerSource
        ? [
            {
              id: "save-sticker",
              label: t("chat.saveAsSticker"),
              icon: Sticker,
              onSelect: () => void saveAttachmentAsSticker(stickerSource, t),
            } satisfies ToolbarAction,
          ]
        : []),
      {
        id: "details",
        label: t("chat.messageDetails"),
        icon: Info,
        onSelect: () => onOpenDetails(message),
      },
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
        transformOrigin: discord ? "0% 100%" : isOutgoing ? "100% 100%" : "0% 100%",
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
        discord ? "group/msg items-start" : isDeleted ? "items-center" : align,
        index === 0
          ? "pt-0"
          : discord
            ? groupedWithPrev && !message.replyTo
              ? "pt-0.5"
              : gapAfterPrev !== undefined
                ? "pt-7"
                : "pt-5"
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
          discord ? "items-start" : isDeleted ? "items-center" : align,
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
          ) : discord ? (
            <motion.div
              key="alive"
              exit={aliveTombstoneWrapperExit}
              style={{ transformOrigin: "0% 100%" }}
              className="-mx-4 flex w-[calc(100%+2rem)] items-start px-4 transition-colors hover:bg-panel/60 sm:-mx-6 sm:w-[calc(100%+3rem)] sm:px-6"
            >
              <div className="flex w-14 shrink-0 justify-center">
                {discordHeader && discordAuthor ? (
                  onAuthorClick ? (
                    <button
                      type="button"
                      onClick={(event) =>
                        onAuthorClick(discordAuthor, event.currentTarget.getBoundingClientRect())
                      }
                      aria-label={t("chat.openMemberProfileAria", { name: discordAuthor.name })}
                      aria-haspopup="dialog"
                      data-profile-trigger={`member:${discordAuthor.id}`}
                      className="focus-aura rounded-full"
                    >
                      <Avatar
                        initials={discordAuthor.initials}
                        size="lg"
                        tone={discordAuthor.tone}
                        src={discordAuthor.avatarUrl}
                      />
                    </button>
                  ) : (
                    <Avatar
                      initials={discordAuthor.initials}
                      size="lg"
                      tone={discordAuthor.tone}
                      src={discordAuthor.avatarUrl}
                    />
                  )
                ) : (
                  <span
                    aria-hidden="true"
                    className="pt-[5px] text-[10px] leading-none text-ink-muted opacity-0 transition-opacity group-hover/msg:opacity-100"
                  >
                    {discordClock ?? ""}
                  </span>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col items-start">
                {discordHeader && (
                  <div className="mb-0.5 flex max-w-full flex-wrap items-baseline gap-x-2">
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                      {onAuthorClick && discordAuthor ? (
                        <button
                          type="button"
                          onClick={(event) =>
                            onAuthorClick(discordAuthor, event.currentTarget.getBoundingClientRect())
                          }
                          aria-label={t("chat.openMemberProfileAria", { name: discordAuthor.name })}
                          aria-haspopup="dialog"
                          data-profile-trigger={`member:${discordAuthor.id}`}
                          className="focus-aura min-w-0 max-w-full truncate rounded text-left text-[15px] font-semibold leading-snug text-ink"
                        >
                          <PhoneText value={discordName ?? ""} />
                        </button>
                      ) : (
                        <span className="min-w-0 max-w-full truncate text-[15px] font-semibold leading-snug text-ink">
                          <PhoneText value={discordName ?? ""} />
                        </span>
                      )}
                      {discordAuthor &&
                        !discordAuthor.isSelf &&
                        (discordAuthor.nameSource === "profile" ||
                          discordAuthor.nameSource === "fallback") && <ChosenNameIcon />}
                    </span>
                    <span className="whitespace-nowrap text-[11px] leading-none text-ink-muted">
                      {discordDate}
                    </span>
                  </div>
                )}
                <MessageToolbar
                  actions={actions}
                  label={t("chat.actionsFor", { author: message.authorName })}
                  align="start"
                  side="top"
                  sideOffset={8}
                >
                  <MessageBubble
                    message={message}
                    groupedWithPrev={groupedWithPrev && !message.replyTo}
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
                    mentionMembers={mentionMembers}
                    onMentionClick={onMentionClick}
                    layout="discord"
                  />
                </MessageToolbar>
                <MessageMeta
                  message={message}
                  platformName={platformName}
                  isLastOfGroup={isLastOfGroup}
                  isLastOutgoing={isLastOutgoing}
                  hideTime
                  liveEvent={liveEvent}
                  mountSeq={mountSeq}
                  reduceMotion={reduceMotion}
                  readers={readers}
                  receiptStatus={receiptStatus}
                  onRetrySend={onRetrySend}
                  onDeleteLocal={onDeleteLocal}
                  onRetryEdit={onRetryEdit}
                  onOpenEditHistory={onOpenEditHistory}
                />
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="alive"
              exit={aliveTombstoneWrapperExit}
              style={{ transformOrigin: isOutgoing ? "100% 100%" : "0% 100%" }}
              className={cn(
                "flex w-full",
                senderIdentity ? "items-start gap-2" : cn("flex-col", align),
              )}
            >
              {senderIdentity &&
                (showSenderAvatar ? (
                  onAuthorClick ? (
                    <button
                      type="button"
                      onClick={(event) =>
                        onAuthorClick(senderIdentity, event.currentTarget.getBoundingClientRect())
                      }
                      aria-label={t("chat.openMemberProfileAria", { name: senderIdentity.name })}
                      aria-haspopup="dialog"
                      data-profile-trigger={`member:${senderIdentity.id}`}
                      className="focus-aura flex w-6 shrink-0 justify-center rounded-full pt-4"
                    >
                      <Avatar
                        initials={senderIdentity.initials}
                        size="xs"
                        tone={senderIdentity.tone}
                        src={senderIdentity.avatarUrl}
                      />
                    </button>
                  ) : (
                    <span className="flex w-6 shrink-0 justify-center pt-4" aria-hidden="true">
                      <Avatar
                        initials={senderIdentity.initials}
                        size="xs"
                        tone={senderIdentity.tone}
                        src={senderIdentity.avatarUrl}
                      />
                    </span>
                  )
                ) : (
                  // Mantém a gutter nas bolhas seguidas da mesma série.
                  <span className="w-6 shrink-0" aria-hidden="true" />
                ))}
              <div
                className={cn(
                  "flex min-w-0 flex-col",
                  senderIdentity ? "flex-1 items-start" : cn("w-full", align),
                )}
              >
                {senderIdentity && !groupedWithPrev && (
                  <span className="mb-1 flex max-w-full items-center gap-1">
                    {onAuthorClick ? (
                      <button
                        type="button"
                        onClick={(event) =>
                          onAuthorClick(senderIdentity, event.currentTarget.getBoundingClientRect())
                        }
                        aria-label={t("chat.openMemberProfileAria", { name: senderIdentity.name })}
                        aria-haspopup="dialog"
                        data-profile-trigger={`member:${senderIdentity.id}`}
                        className="focus-aura min-w-0 max-w-full truncate rounded px-1 text-left text-[12px] font-semibold leading-none text-ink-secondary transition-colors hover:text-ink"
                      >
                        <PhoneText value={senderIdentity.name} />
                      </button>
                    ) : (
                      <span className="min-w-0 max-w-full truncate px-1 text-[12px] font-semibold leading-none text-ink-secondary">
                        <PhoneText value={senderIdentity.name} />
                      </span>
                    )}
                    {!senderIdentity.isSelf &&
                      (senderIdentity.nameSource === "profile" ||
                        senderIdentity.nameSource === "fallback") && <ChosenNameIcon />}
                  </span>
                )}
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
                    mentionMembers={mentionMembers}
                    onMentionClick={onMentionClick}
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
                  readers={readers}
                  receiptStatus={receiptStatus}
                  onRetrySend={onRetrySend}
                  onDeleteLocal={onDeleteLocal}
                  onRetryEdit={onRetryEdit}
                  onOpenEditHistory={onOpenEditHistory}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
});
