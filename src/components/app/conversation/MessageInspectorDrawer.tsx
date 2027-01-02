import { Fragment, useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { History, Info, X } from "lucide-react";
import { displayMessageText } from "../../../lib/attachments";
import { cn } from "../../../lib/cn";
import type { GroupMember } from "../../../lib/groupChat";
import { useI18n } from "../../../lib/i18n";
import {
  formatMessageClock,
  formatMessageTimestamp,
  messageTimestamp,
} from "../../../lib/messageGrouping";
import type { Message } from "../../../lib/providers/types";
import { IconButton } from "../../ui/Button";
import { PhoneText } from "../../ui/PhoneText";

export type MessageInspectorMode = "details" | "history";

interface MessageInspectorDrawerProps {
  message: Message | null;
  mode: MessageInspectorMode | null;
  selfLabel: string;
  conversationTitle: string;
  /** Grupos: membros para resolver `readBy` (ids → nomes). Ausente em DMs. */
  groupMembers?: GroupMember[];
  reduceMotion: boolean;
  /** Raiz da área da conversa para portar o drawer acima do header glass. */
  overlayRoot?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSwitchMode: (mode: MessageInspectorMode) => void;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line pt-3.5">
      <h3 className="text-[12px] font-semibold text-ink-secondary">{title}</h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** Painel lateral com os detalhes locais da mensagem e o histórico de edições.
 *  Só mostra o que foi realmente observado/guardado neste dispositivo. */
export function MessageInspectorDrawer({
  message,
  mode,
  selfLabel,
  conversationTitle,
  groupMembers,
  reduceMotion,
  overlayRoot,
  onClose,
  onSwitchMode,
}: MessageInspectorDrawerProps) {
  const { t, language } = useI18n();
  const lastMessageRef = useRef<Message | null>(null);
  if (message) lastMessageRef.current = message;
  const shown = message ?? lastMessageRef.current;
  const open = Boolean(message && mode);

  // Escape fecha o painel (o backdrop e o X continuam a ser as vias em toque).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);
  const drawerTransition = reduceMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 320, damping: 32 };

  const sentAt = messageTimestamp(shown ?? undefined);
  const formattedSent = formatMessageTimestamp(sentAt, language);
  const formattedEdited = formatMessageTimestamp(shown?.editedAt, language);
  const formattedRead = formatMessageTimestamp(shown?.readAt, language);
  const reactions = shown?.reactions ?? [];
  const reactionEvents = shown?.reactionEvents ?? [];
  // Reações de semente/bridges sem evento local: listadas sem autor inventado.
  const untrackedReactions = reactions.filter(
    (emoji) => !reactionEvents.some((e) => e.emoji === emoji && !e.removed),
  );
  // Grupos: `readBy` são ids de membros (ou nomes); em DMs são nomes locais.
  // Num grupo nunca se inventa o leitor a partir do título da conversa.
  const isGroupInspector = groupMembers !== undefined;
  const readBy = (() => {
    const raw = shown?.readBy ?? [];
    if (raw.length) {
      const resolved = raw.map((key) => {
        if (!groupMembers) return key;
        const needle = key.trim().toLowerCase();
        const member = groupMembers.find(
          (m) => m.id === key || m.id.toLowerCase() === needle || m.name.toLowerCase() === needle,
        );
        return member ? member.name : key;
      });
      return Array.from(new Set(resolved.filter(Boolean)));
    }
    return !isGroupInspector && shown?.side === "out" && shown.status === "read"
      ? [conversationTitle]
      : [];
  })();

  const drawer = (
    <AnimatePresence>
      {open && shown && (
        <>
          <motion.button
            type="button"
            aria-label={t("chat.closeInspectorAria")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.15 }}
            className="absolute inset-0 z-20 bg-black/20"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: 320 }}
            animate={{ x: 0 }}
            exit={{ x: 320 }}
            transition={drawerTransition}
            className="absolute right-0 top-0 z-30 flex h-full w-[320px] max-w-[85vw] flex-col overflow-y-auto border-l border-line bg-panel p-5 shadow-float"
            aria-label={mode === "history" ? t("chat.editHistory") : t("chat.messageDetails")}
          >
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-[17px] font-semibold leading-tight text-ink">
                {mode === "history" ? t("chat.editHistory") : t("chat.messageDetails")}
              </h2>
              <IconButton variant="ghost" size="sm" aria-label={t("chat.close")} onClick={onClose}>
                <X />
              </IconButton>
            </div>

            {shown.edited && (
              <div className="mt-3 flex gap-1 rounded-[12px] bg-inset p-1">
                <button
                  type="button"
                  className={cn(
                    "focus-aura flex flex-1 items-center justify-center gap-1.5 rounded-[9px] px-2 py-1.5 text-[12px] font-medium transition-colors",
                    mode === "details" ? "bg-panel text-ink shadow-card" : "text-ink-secondary hover:text-ink",
                  )}
                  onClick={() => onSwitchMode("details")}
                >
                  <Info className="size-3.5" aria-hidden />
                  {t("chat.messageDetails")}
                </button>
                <button
                  type="button"
                  className={cn(
                    "focus-aura flex flex-1 items-center justify-center gap-1.5 rounded-[9px] px-2 py-1.5 text-[12px] font-medium transition-colors",
                    mode === "history" ? "bg-panel text-ink shadow-card" : "text-ink-secondary hover:text-ink",
                  )}
                  onClick={() => onSwitchMode("history")}
                >
                  <History className="size-3.5" aria-hidden />
                  {t("chat.editHistory")}
                </button>
              </div>
            )}

            {mode === "history" ? (
              <div className="mt-4 space-y-3">
                {shown.editHistory?.length ? (
                  <ol className="space-y-2.5">
                    {shown.editHistory.map((version, index) => {
                      const isCurrent = index === shown.editHistory!.length - 1;
                      const when = formatMessageTimestamp(version.at, language);
                      return (
                        <li
                          key={`${version.at}-${index}`}
                          className={cn(
                            "rounded-[14px] border p-3",
                            isCurrent
                              ? "border-berry/50 bg-inset/60"
                              : "border-line-soft bg-inset/40",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink-secondary">
                              {isCurrent && (
                                <span
                                  aria-hidden
                                  className="size-2 rounded-full bg-berry"
                                />
                              )}
                              {isCurrent
                                ? t("chat.currentVersion")
                                : t("chat.version", { n: index + 1 })}
                            </span>
                            {when && (
                              <time className="font-mono text-[10.5px] text-ink-muted">{when}</time>
                            )}
                          </div>
                          <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">
                            {version.text || "—"}
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="rounded-[14px] bg-inset px-3 py-3 text-[12.5px] text-ink-muted">
                    {t("chat.noEditHistory")}
                  </p>
                )}
                <p className="text-[11.5px] leading-relaxed text-ink-muted">
                  {t("chat.localOnlyNote")}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3.5">
                <div className="rounded-[14px] border border-line-soft bg-inset px-3 py-3">
                  <p className="text-[12px] font-medium text-ink-secondary">
                    <PhoneText value={shown.side === "out" ? selfLabel : shown.authorName} />
                  </p>
                  <p className="mt-1 line-clamp-6 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">
                    {displayMessageText(shown) || "—"}
                  </p>
                </div>

                <Section title={t("chat.sent")}>
                  <div className="space-y-1.5 text-[12.5px]">
                    {formattedSent ? (
                      <time className="block font-mono text-[11.5px] text-ink">
                        {formattedSent}
                      </time>
                    ) : (
                      <p className="flex flex-wrap items-center gap-1.5 text-ink">
                        <span className="font-mono text-[11.5px]">{shown.atLabel}</span>
                        <span className="text-[11px] text-ink-muted">· {t("chat.providerTime")}</span>
                      </p>
                    )}
                    <p className="text-ink-secondary">
                      <span className="font-medium">{t("chat.sentBy")}: </span>
                      <PhoneText value={shown.side === "out" ? selfLabel : shown.authorName} />
                    </p>
                  </div>
                </Section>

                {shown.edited && (
                  <Section title={t("chat.editedAt")}>
                    <div className="space-y-1.5">
                      {formattedEdited && (
                        <time className="block font-mono text-[11.5px] text-ink">
                          {formattedEdited}
                        </time>
                      )}
                      <button
                        type="button"
                        className="focus-aura inline-flex items-center gap-1.5 rounded-lg text-[12px] font-semibold text-berry underline underline-offset-2"
                        onClick={() => onSwitchMode("history")}
                      >
                        <History className="size-3.5" aria-hidden />
                        {t("chat.viewEditHistory")}
                      </button>
                    </div>
                  </Section>
                )}

                <Section title={t("chat.reactions")}>
                  {reactions.length || reactionEvents.length ? (
                    <ul className="space-y-1.5">
                      {reactionEvents.map((event, index) => (
                        <li
                          key={`${event.at}-${index}`}
                          className="flex items-center gap-2 rounded-lg bg-inset px-2.5 py-2 text-[12px]"
                        >
                          <span className="text-[14px] leading-none">{event.emoji}</span>
                          <span className="min-w-0 flex-1 truncate text-ink-secondary">
                            {event.by}
                            {event.removed ? ` · −` : ` · +`}
                          </span>
                          <time className="font-mono text-[10.5px] text-ink-muted">
                            {formatMessageClock(event.at, language)}
                          </time>
                        </li>
                      ))}
                      {untrackedReactions.map((emoji, index) => (
                        <li
                          key={`${emoji}-${index}`}
                          className="flex items-center gap-2 rounded-lg bg-inset px-2.5 py-2 text-[12px]"
                        >
                          <span className="text-[14px] leading-none">{emoji}</span>
                          <span className="min-w-0 flex-1 truncate text-ink-muted">
                            {t("chat.unknownAuthor")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[12px] text-ink-muted">{t("chat.noReactionInfo")}</p>
                  )}
                </Section>

                <Section title={t("chat.read")}>
                  {formattedRead || readBy.length ? (
                    <div className="space-y-1.5 text-[12.5px]">
                      {formattedRead && (
                        <time className="block font-mono text-[11.5px] text-ink">
                          {formattedRead}
                        </time>
                      )}
                      {readBy.length > 0 && (
                        <p className="text-ink-secondary">
                          <span className="font-medium">{t("chat.readBy")}: </span>
                          {readBy.map((name, index) => (
                            <Fragment key={`${name}-${index}`}>
                              {index > 0 && ", "}
                              <PhoneText value={name} />
                            </Fragment>
                          ))}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[12px] text-ink-muted">{t("chat.noReadInfo")}</p>
                  )}
                </Section>

                <p className="border-t border-line pt-3.5 text-[11.5px] leading-relaxed text-ink-muted">
                  {t("chat.localOnlyNote")}
                </p>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );

  // A pane isola o stacking context (aurora em -z-10); sem o portal o drawer
  // z-30 ficaria confinado e o header z-20 (irmão da pane) passaria por cima.
  return overlayRoot?.current ? createPortal(drawer, overlayRoot.current) : drawer;
}
