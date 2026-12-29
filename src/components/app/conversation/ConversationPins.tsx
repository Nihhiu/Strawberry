import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Pin, PinOff, X } from "lucide-react";
import { cn } from "../../../lib/cn";
import { visibleMessageText } from "../../../lib/groupChat";
import { useI18n } from "../../../lib/i18n";
import { scrollMessageToCenter } from "../../../lib/messageScroll";
import type { Message } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { IconButton } from "../../ui/Button";
import { PhoneText } from "../../ui/PhoneText";
import { messageMetaLabel } from "../chat/MessageMeta";

/** Referência estável para conversas sem pins (selector do zustand). */
const EMPTY_PIN_IDS: string[] = [];
const HIGHLIGHT_MS = 1800;

interface UseConversationPinsOptions {
  messages: Message[];
  conversationId: string;
  scrollRef: RefObject<HTMLDivElement | null>;
  reduceMotion: boolean;
  /** Chamado ao abrir o dock (ex.: fechar pesquisa e drawer de contacto). */
  onBeforeOpen?: () => void;
}

/** Mensagens fixadas da conversa (na ordem cronológica de `messages`), dock
 *  aberto/fechado, realce do salto e navegação até à mensagem. */
export function useConversationPins({
  messages,
  conversationId,
  scrollRef,
  reduceMotion,
  onBeforeOpen,
}: UseConversationPinsOptions) {
  const pinnedIds = useAppStore(
    (s) => s.pinnedMessageIds?.[conversationId] ?? EMPTY_PIN_IDS,
  );
  const togglePinMessage = useAppStore((s) => s.togglePinMessage);
  const unpinMessage = useAppStore((s) => s.unpinMessage);
  const [open, setOpen] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | undefined>(undefined);
  const beforeOpenRef = useRef(onBeforeOpen);
  beforeOpenRef.current = onBeforeOpen;

  // Deriva sempre das mensagens atuais: pins de mensagens apagadas/removidas
  // nunca chegam à lista nem ao chip das rows.
  const pins = useMemo(() => {
    const ids = new Set(pinnedIds);
    return messages.filter(
      (message) =>
        ids.has(message.id) &&
        !message.deleted &&
        message.text !== "[mensagem apagada]",
    );
  }, [messages, pinnedIds]);

  const pinnedSet = useMemo(() => new Set(pins.map((message) => message.id)), [pins]);

  useEffect(
    () => () => {
      window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  function openPins() {
    beforeOpenRef.current?.();
    window.clearTimeout(highlightTimerRef.current);
    setHighlightedMessageId(null);
    setOpen(true);
    window.requestAnimationFrame(() => {
      const dock = document.querySelector<HTMLElement>("#conversation-pins");
      if (!dock) return;
      (dock.querySelector<HTMLElement>("[data-pin-row]") ?? dock).focus({
        preventScroll: true,
      });
    });
  }

  function closePins(restoreFocus = true) {
    setOpen(false);
    setHighlightedMessageId(null);
    window.clearTimeout(highlightTimerRef.current);
    if (restoreFocus) {
      document.querySelector<HTMLButtonElement>("[data-pins-trigger]")?.focus();
    }
  }

  function togglePin(messageId: string) {
    togglePinMessage(conversationId, messageId);
  }

  function unpin(messageId: string) {
    unpinMessage(conversationId, messageId);
  }

  /** Fecha o dock e leva a mensagem ao centro do viewport, com realce breve.
   *  Só devolve o foco ao botão do header quando o salto veio do teclado —
   *  com o rato o foco ir para o trigger abria o tooltip sem pedir. */
  function jumpToPin(messageId: string, restoreFocus = false) {
    setOpen(false);
    window.clearTimeout(highlightTimerRef.current);
    setHighlightedMessageId(messageId);
    if (restoreFocus) {
      document
        .querySelector<HTMLButtonElement>("[data-pins-trigger]")
        ?.focus({ preventScroll: true });
    }
    window.requestAnimationFrame(() => {
      scrollMessageToCenter(scrollRef.current, messageId, reduceMotion ? "auto" : "smooth");
    });
    highlightTimerRef.current = window.setTimeout(() => setHighlightedMessageId(null), HIGHLIGHT_MS);
  }

  // Clique fora fecha o dock; Escape fecha e devolve o foco ao botão do header.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest("#conversation-pins, [data-pins-trigger]")) return;
      closePins(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closePins();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return {
    open,
    pins,
    pinnedSet,
    highlightedMessageId,
    openPins,
    closePins,
    togglePin,
    unpin,
    jumpToPin,
  };
}

export type ConversationPinsState = ReturnType<typeof useConversationPins>;

/** Dock de mensagens fixadas: cartão-índice com fitas de marcador à esquerda. */
export function ConversationPinsDock({
  pins,
  highlightedMessageId,
  open,
  onJump,
  onUnpin,
  onClose,
  selfLabel,
  platformName,
  columnClass,
  reduceMotion,
}: {
  pins: Message[];
  highlightedMessageId: string | null;
  open: boolean;
  onJump: (messageId: string, restoreFocus?: boolean) => void;
  onUnpin: (messageId: string) => void;
  onClose: () => void;
  selfLabel: string;
  platformName: string;
  columnClass: string;
  reduceMotion: boolean;
}) {
  const { t } = useI18n();

  function handleUnpin(messageId: string, index: number) {
    onUnpin(messageId);
    // Mantém o teclado dentro do dock: próxima row (ou o próprio dock vazio).
    window.requestAnimationFrame(() => {
      const dock = document.querySelector<HTMLElement>("#conversation-pins");
      if (!dock) return;
      const rows = dock.querySelectorAll<HTMLElement>("[data-pin-row]");
      const next = rows[Math.min(index, rows.length - 1)] ?? dock;
      next.focus({ preventScroll: true });
    });
  }

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="conversation-pins"
          id="conversation-pins"
          data-pins-dock
          role="region"
          aria-label={t("chat.pinsDockLabel")}
          tabIndex={-1}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
          className="absolute inset-x-0 top-[72px] z-20 outline-none md:top-[88px]"
        >
          <div className={cn(columnClass, "pb-2 pt-2")}>
            <div className="overflow-hidden rounded-[16px] border border-line bg-panel/95 shadow-card backdrop-blur-xl">
              <div className="flex min-h-10 items-center gap-1.5 pl-3.5 pr-1.5">
                <Pin className="size-3 shrink-0 text-berry" strokeWidth={2.2} aria-hidden />
                <h2 className="truncate text-[12px] font-semibold text-ink-secondary">
                  {t("chat.pinnedMessages")}
                </h2>
                {pins.length > 0 && (
                  <>
                    <span
                      aria-hidden
                      className="shrink-0 font-mono text-[10px] tabular-nums leading-none text-ink-secondary"
                    >
                      · {String(pins.length).padStart(2, "0")}
                    </span>
                    <span className="sr-only">
                      {t("chat.pinnedCount", { count: pins.length })}
                    </span>
                  </>
                )}
                <IconButton
                  variant="ghost"
                  size="sm"
                  tooltip={t("chat.close")}
                  aria-label={t("chat.close")}
                  onClick={onClose}
                  className="ml-auto"
                >
                  <X />
                </IconButton>
              </div>

              {pins.length === 0 ? (
                <div className="flex flex-col items-center gap-1 border-t border-line-soft px-4 pb-5 pt-4 text-center">
                  <span
                    aria-hidden
                    className="mb-0.5 flex size-8 items-center justify-center rounded-full bg-berry/10 text-berry"
                  >
                    <Pin className="size-4" strokeWidth={2} />
                  </span>
                  <p className="text-[13px] font-medium text-ink">{t("chat.pinsEmpty")}</p>
                  <p className="max-w-[290px] text-[11.5px] leading-snug text-ink-secondary">
                    {t("chat.pinsEmptyHint")}
                  </p>
                </div>
              ) : (
                <div className="border-y border-line-soft">
                  <ol className="flex max-h-[min(320px,45vh)] flex-col overflow-y-auto overscroll-contain px-1.5 py-1">
                    {pins.map((message, index) => {
                      const highlighted = highlightedMessageId === message.id;
                      const author = message.side === "out" ? selfLabel : message.authorName;
                      const time = messageMetaLabel(message.atLabel, platformName);
                      const snippet = visibleMessageText(message) ?? t("chat.pinNoText");
                      return (
                        <li key={message.id} className="relative">
                          <button
                            type="button"
                            data-pin-row
                            onClick={(event) => onJump(message.id, event.detail === 0)}
                            className={cn(
                              "focus-aura flex w-full items-stretch gap-2 rounded-[10px] pr-11 text-left transition-colors duration-150",
                              highlighted
                                ? "bg-berry/[0.10]"
                                : "hover:bg-berry/[0.08] focus-visible:bg-berry/[0.10] active:bg-berry/[0.10]",
                            )}
                          >
                            <span
                              aria-hidden
                              className="ml-1 my-1.5 w-[3px] shrink-0 self-stretch rounded-full bg-berry"
                            />
                            <span
                              aria-hidden
                              className="w-4 shrink-0 pt-[13px] font-mono text-[10px] leading-none tabular-nums text-ink-secondary"
                            >
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-2">
                              <span className="flex min-w-0 items-baseline gap-1.5 leading-none">
                                <span className="truncate text-[11.5px] font-medium text-ink">
                                  <PhoneText value={author} />
                                </span>
                                <span aria-hidden className="shrink-0 text-[10px] leading-none text-ink-secondary">
                                  ·
                                </span>
                                <span className="shrink-0 font-mono text-[10px] tabular-nums leading-none text-ink-secondary">
                                  {time}
                                </span>
                              </span>
                              <span className="line-clamp-2 text-[13px] leading-snug text-ink">
                                {snippet}
                              </span>
                            </span>
                          </button>
                          <IconButton
                            variant="ghost"
                            size="sm"
                            tooltip={t("chat.unpin")}
                            aria-label={t("chat.unpin")}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleUnpin(message.id, index);
                            }}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-secondary hover:bg-berry/10 hover:text-berry"
                          >
                            <PinOff />
                          </IconButton>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
