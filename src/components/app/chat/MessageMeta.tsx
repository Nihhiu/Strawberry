import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, LoaderCircle, X } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import type { GroupMember } from "../../../lib/groupChat";
import type { Message, MessageStatus } from "../../../lib/providers/types";
import {
  reducedTransition,
  type MessageLiveEvent,
} from "../../../lib/messageMotion";
import { Avatar } from "../../ui/Avatar";
import { Tooltip } from "../../ui/Tooltip";
import { ReceiptGlyph } from "../../ui/ReceiptGlyph";

/** A origem da mensagem já está no cabeçalho da conversa: o meta só mostra
 *  a hora/estado, sem repetir "· WhatsApp" (ou outra plataforma). */
export function messageMetaLabel(atLabel: string, platformName: string) {
  const suffix = ` · ${platformName}`;
  const label = atLabel.endsWith(suffix) ? atLabel.slice(0, -suffix.length) : atLabel;
  // Mensagens falhadas antigas traziam "Failed · Retry" no label e o botão
  // Retry era renderizado à parte — não duplicar.
  const noRetry = label.endsWith(" · Retry") ? label.slice(0, -" · Retry".length) : label;
  // O estado (enviada/entregue/lida) lê-se pelo ícone com tooltip — sem palavra.
  return noRetry.replace(/\s+·\s+(Delivered|Seen|Read|Sent|Received)$/i, "");
}

export function MessageMeta({
  message,
  platformName,
  isLastOfGroup,
  isLastOutgoing,
  hideTime = false,
  liveEvent,
  mountSeq,
  reduceMotion,
  readers,
  receiptStatus,
  onRetrySend,
  onDeleteLocal,
  onRetryEdit,
  onOpenEditHistory,
}: {
  message: Message;
  platformName: string;
  isLastOfGroup: boolean;
  isLastOutgoing: boolean;
  /** Modo Discord: a hora vive no cabeçalho/gutter — aqui só estado/reações. */
  hideTime?: boolean;
  liveEvent?: MessageLiveEvent;
  mountSeq: number;
  reduceMotion: boolean;
  /** Membros do grupo (sem mim) que leram esta mensagem — watermark estilo
   *  Instagram na última mensagem enviada que cada um leu. */
  readers?: GroupMember[];
  /** Estado efetivo do recibo em grupos: nunca `read` sem leitores confirmados. */
  receiptStatus?: MessageStatus;
  onRetrySend: (message: Message) => void;
  onDeleteLocal: (message: Message) => void;
  onRetryEdit: (message: Message, attemptedText: string) => void;
  onOpenEditHistory?: (message: Message) => void;
}) {
  const { t } = useI18n();
  const editFailure =
    liveEvent &&
    liveEvent.seq > mountSeq &&
    liveEvent.kind === "edit-failed" &&
    liveEvent.attemptedText
      ? liveEvent
      : null;

  const isOutgoing = message.side === "out";
  const status = message.status;
  const glyphStatus = receiptStatus ?? status;
  const readerList = isOutgoing ? (readers ?? []) : [];
  if (
    !isLastOfGroup &&
    !(message.reactions?.length ?? 0) &&
    !editFailure &&
    readerList.length === 0
  ) {
    return null;
  }

  const showGlyph =
    isLastOfGroup &&
    isOutgoing &&
    isLastOutgoing &&
    (glyphStatus === "sending" ||
      glyphStatus === "sent" ||
      glyphStatus === "received" ||
      glyphStatus === "delivered" ||
      glyphStatus === "read");
  const failureLive =
    liveEvent &&
    liveEvent.seq > mountSeq &&
    (liveEvent.kind === "send-failed" ||
      (liveEvent.kind === "receipt" && liveEvent.status === "failed"))
      ? liveEvent
      : null;

  const metaTime = messageMetaLabel(message.atLabel, platformName);
  const label =
    status === "sending"
      ? t("chat.sending")
      : message.edited
        ? t("chat.edited", { label: metaTime })
        : metaTime;
  // No modo Discord a hora já está no cabeçalho: sem glifo/erro/envio/edição/
  // leitores/reações, esta linha ficaria só com a hora duplicada — não renderiza.
  const hideTimeLabel = hideTime && status !== "sending" && !message.edited;
  if (
    hideTime &&
    !showGlyph &&
    status !== "failed" &&
    status !== "sending" &&
    !message.edited &&
    readerList.length === 0 &&
    !(message.reactions?.length ?? 0) &&
    !editFailure
  ) {
    return null;
  }

  return (
    <span
      className={cn(
        "mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] font-medium text-ink-muted",
        hideTime ? "px-0" : "px-1",
      )}
      title={status === "failed" && message.error ? message.error : undefined}
    >
      {isLastOfGroup && (
        <>
          <AnimatePresence initial={false}>
            {showGlyph && (
              <motion.span
                key="receipt-glyph"
                initial={false}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={
                  reduceMotion ? reducedTransition() : { duration: 0.22, ease: "easeOut" }
                }
                className="inline-flex"
              >
                <ReceiptGlyph
                  messageKey={message.clientId ?? message.id}
                  status={glyphStatus}
                  liveEvent={liveEvent}
                  mountSeq={mountSeq}
                  reduceMotion={reduceMotion}
                />
              </motion.span>
            )}
          </AnimatePresence>
          {status === "failed" && (
            <motion.span
              key={`error-${failureLive?.seq ?? "static"}`}
              className="inline-flex items-center"
              aria-hidden="true"
              initial={false}
              animate={
                failureLive
                  ? reduceMotion
                    ? { opacity: [0.45, 1] }
                    : { opacity: [0.35, 1, 0.72, 1] }
                  : { opacity: 1 }
              }
              transition={
                failureLive
                  ? { duration: reduceMotion ? 0.12 : 0.34, ease: "easeOut" }
                  : undefined
              }
            >
              <CircleAlert className="size-3.5 text-error" />
            </motion.span>
          )}
          {status === "sending" && !showGlyph && (
            <AnimatePresence initial={false}>
              <motion.span
                key="sending-spinner"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={reduceMotion ? reducedTransition() : { duration: 0.15, ease: "easeOut" }}
                className="inline-flex items-center"
              >
                <LoaderCircle
                  className={reduceMotion ? "size-3" : "size-3 animate-spin"}
                  aria-hidden
                />
              </motion.span>
            </AnimatePresence>
          )}
          {!hideTimeLabel && (
          <span className="inline-grid align-top whitespace-nowrap">
            <span
              aria-hidden="true"
              data-label={label}
              className="meta-label-sizer invisible col-start-1 row-start-1 whitespace-nowrap"
            />
            <AnimatePresence initial={false} mode="wait">
              <motion.span
                key={label}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{
                  opacity: 0,
                  transition: reduceMotion
                    ? { duration: 0.05, ease: "easeOut" }
                    : { duration: 0.07, ease: "easeOut" },
                }}
                transition={
                  reduceMotion
                    ? { duration: 0.07, ease: "easeOut" }
                    : { duration: 0.15, ease: "easeOut" }
                }
                className="col-start-1 row-start-1 inline-block whitespace-nowrap"
              >
                {message.edited && status !== "sending" && onOpenEditHistory ? (
                  <button
                    type="button"
                    className="focus-aura rounded-sm underline decoration-dotted underline-offset-2 transition-colors hover:text-ink"
                    title={t("chat.editHistoryTitle")}
                    aria-label={t("chat.editHistoryTitle")}
                    onClick={() => onOpenEditHistory(message)}
                  >
                    {label}
                  </button>
                ) : (
                  label
                )}
              </motion.span>
            </AnimatePresence>
          </span>
          )}
          {status === "failed" && !(message.attachments?.some((a) => !a.dataBase64)) && (
            <button
              type="button"
              className="focus-aura font-semibold text-error underline"
              onClick={() => onRetrySend(message)}
            >
              {t("chat.retry")}
            </button>
          )}
          {status === "failed" && message.attachments?.some((a) => !a.dataBase64) && (
            <span className="font-medium text-error" title={t("chat.bytesLostTitle")}>
              {t("chat.bytesLost")}
            </span>
          )}
          {status === "failed" && (
            <button
              type="button"
              className="focus-aura inline-flex items-center gap-1 font-semibold text-error underline"
              title={t("chat.removeFailedTitle")}
              aria-label={t("chat.removeFailedAria")}
              onClick={() => onDeleteLocal(message)}
            >
              <X className="size-3" aria-hidden />
              {t("chat.remove")}
            </button>
          )}
        </>
      )}
      {readerList.length > 0 && (
        <span
          role="group"
          aria-label={t("chat.readBy")}
          className="inline-flex items-center pl-0.5"
        >
          {readerList.map((reader) => {
            const label = t("chat.readByOne", { name: reader.name });
            return (
              <Tooltip key={reader.id} content={label}>
                <span
                  role="img"
                  aria-label={label}
                  tabIndex={0}
                  className="focus-aura -ml-1.5 inline-flex rounded-full first:ml-0"
                >
                  <Avatar
                    initials={reader.initials}
                    size="xs"
                    tone={reader.tone}
                    src={reader.avatarUrl}
                    className="rounded-full ring-2 ring-canvas"
                  />
                </span>
              </Tooltip>
            );
          })}
        </span>
      )}
      {editFailure && editFailure.attemptedText && (
        <>
          <span role="alert" className="font-medium text-error">
            {t("chat.editFailed")}
          </span>
          <button
            type="button"
            className="focus-aura font-semibold text-error underline"
            onClick={() => onRetryEdit(message, editFailure.attemptedText!)}
          >
            {t("chat.retry")}
          </button>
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
  );
}
