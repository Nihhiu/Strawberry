import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Archive,
  Check,
  Clock,
  Forward,
  Inbox,
  Info,
  Lock,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  Reply,
  Search,
  Send,
  Settings,
  Smile,
  Sparkles,
  Star,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { usePerformanceSettings } from "../../lib/performanceSettings";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { BrandMark } from "../ui/BrandMark";
import { Button, IconButton } from "../ui/Button";
import { FocusVapor } from "../ui/FocusVapor";
import { Input } from "../ui/Input";
import { Keycap } from "../ui/Keycap";
import { MessageToolbar, type ToolbarAction } from "../ui/MessageToolbar";
import { ReplyHeader } from "../ui/ReplyHeader";
import { Reveal } from "../ui/Reveal";
import { SectionHeading } from "./Foundations";

type Message = {
  id: number;
  side: "in" | "out";
  text: string;
  meta: string;
  edited?: boolean;
  replyTo?: { author: string; text: string };
};

const INITIAL_MESSAGES: Message[] = [
  {
    id: 1,
    side: "in",
    text: "Hey Marina! The brand team loved the new direction. The berry gradient feels so much calmer than what we had before.",
    meta: "10:42 · WhatsApp",
  },
  {
    id: 2,
    side: "out",
    text: "That's great to hear! I'm polishing the last screens now — I'll send everything over today.",
    meta: "10:44 · Delivered",
  },
  {
    id: 3,
    side: "in",
    text: "Perfect. Could you also include the dark-theme tokens and button states in the handoff?",
    meta: "10:45 · WhatsApp",
  },
  {
    id: 4,
    side: "in",
    text: "Amazing — could you send the final files today?",
    meta: "10:46 · WhatsApp",
  },
];

const NAV = [
  { icon: Inbox, label: "Inbox", count: "12", active: true },
  { icon: Star, label: "Priority", count: "3" },
  { icon: Clock, label: "Scheduled", count: "6" },
  { icon: Archive, label: "Archive" },
];

const PLATFORMS = [
  { name: "All messages", count: "12", color: "conic-gradient(from 40deg, #ff2d55, #ffb86b, #25d366, #2aabee, #e01e5a)" },
  { name: "WhatsApp", count: "2", color: "bg-whatsapp" },
  { name: "Telegram", count: "1", color: "bg-telegram" },
  { name: "Slack", count: "4", color: "bg-slack" },
  { name: "Instagram", count: "1", color: "bg-instagram" },
  { name: "Email", count: "2", color: "bg-email" },
  { name: "Signal", count: "2", color: "bg-signal" },
];

export function InboxPreview() {
  const reduceMotion = useReducedMotion();
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);
  const disableAmbientAnimations = usePerformanceSettings((s) => s.disableAmbientAnimations);
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [catchUpOpen, setCatchUpOpen] = useState(true);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, typing]);

  function send() {
    const text = draft.trim();
    if (!text) return;

    if (editingId !== null) {
      setMessages((prev) =>
        prev.map((message) =>
          message.id === editingId
            ? {
                ...message,
                text,
                edited: true,
                meta: message.meta.includes("Sending") ? "Delivered · WhatsApp" : message.meta.split(" · ")[0] + " · Edited",
              }
            : message,
        ),
      );
      setEditingId(null);
      setReplyTo(null);
      setDraft("");
      return;
    }

    const id = Date.now();
    const reply = replyTo
      ? { author: replyTo.side === "in" ? "Ana Martins" : "You", text: replyTo.text }
      : undefined;
    setMessages((prev) => [...prev, { id, side: "out", text, meta: "Sending…", replyTo: reply }]);
    setDraft("");
    setReplyTo(null);
    setScheduled(false);
    setTyping(true);
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => {
      setMessages((prev) =>
        prev
          .map((message) => (message.id === id ? { ...message, meta: "Delivered · WhatsApp" } : message))
          .concat({
            id: id + 1,
            side: "in",
            text: "Already on it — you'll have everything before 5pm.",
            meta: "now · WhatsApp",
          }),
      );
      setTyping(false);
      timeoutRef.current = null;
    }, 1100);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  }

  function startReply(message: Message) {
    setEditingId(null);
    setReplyTo(message);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function startEdit(message: Message) {
    setReplyTo(null);
    setEditingId(message.id);
    setDraft(message.text);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function clearComposerContext() {
    if (editingId !== null) setDraft("");
    setEditingId(null);
    setReplyTo(null);
  }

  return (
    <section id="preview" className="scroll-mt-24">
      <Reveal>
        <SectionHeading
          index="04"
          eyebrow="Live composition"
          title={
            <>
              The calm inbox, <span className="italic text-gradient-aurora">in motion.</span>
            </>
          }
          description="Reconstrução viva do mockup “Inbox — Kitchen Sink” da página 02 do Penpot. A sidebar permanece escura nos dois temas, as bolhas e o composer seguem o contrato de conteúdo, e o botão Send só acende em Aurora quando há algo para enviar. Experimenta escrever ou agendar."
        />
      </Reveal>

      <Reveal className="mt-8" delay={0.05}>
        <div className="relative">
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute -inset-x-6 -top-10 bottom-0 -z-10 opacity-60",
              !disableBackdropBlur && "blur-3xl",
            )}
            style={{
              background:
                "radial-gradient(60% 60% at 20% 20%, color-mix(in srgb, var(--accent-blush) 65%, transparent), transparent 70%), radial-gradient(50% 60% at 85% 30%, color-mix(in srgb, var(--accent-peach) 70%, transparent), transparent 70%)",
            }}
          />

          <div className="overflow-hidden rounded-3xl border border-line bg-panel shadow-float">
            {/* Window chrome */}
            <div
              className={cn(
                "flex h-11 items-center gap-3 border-b border-line bg-panel/90 px-4",
                !disableBackdropBlur && "backdrop-blur",
              )}
            >
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-[#ff5f57]" />
                <span className="size-2.5 rounded-full bg-[#febc2e]" />
                <span className="size-2.5 rounded-full bg-[#28c840]" />
              </div>
              <span className="flex-1 text-center font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-muted">
                Strawberry — Inbox
              </span>
              <span className="hidden font-mono text-[8.5px] uppercase tracking-[0.14em] text-ink-muted sm:block">
                1440 × 900
              </span>
            </div>

            <div className="flex h-[660px] sm:h-[640px]">
              {/* Sidebar */}
              <aside className="hidden w-[258px] shrink-0 flex-col bg-sidebar p-3.5 text-sidebar-ink md:flex lg:w-[272px] lg:p-4">
                <div className="flex items-center gap-2.5 px-1">
                  <BrandMark size={30} />
                  <div className="flex flex-col">
                    <span className="font-display text-[26px] leading-none text-sidebar-ink">
                      strawberry
                    </span>
                    <span className="mt-1 font-mono text-[7.5px] uppercase tracking-[0.12em] text-sidebar-ink-muted">
                      Unified inbox
                    </span>
                  </div>
                </div>

                <Button
                  variant="primary"
                  className="mt-4 w-full justify-between pl-4 pr-2.5"
                  onClick={() =>
                    toast("New message", { description: "Choose a person or platform to start a quiet thread." })
                  }
                >
                  New message
                  <Keycap variant="ink">N</Keycap>
                </Button>

                <Input
                  leading={<Search />}
                  placeholder="Search people…"
                  aria-label="Search people"
                  inputSize="sm"
                  wrapperClassName="mt-3 border-white/10 bg-white/[0.05] shadow-none"
                  className="text-sidebar-ink placeholder:text-sidebar-ink-muted"
                  trailing={<Keycap variant="inverse">⌘K</Keycap>}
                />

                <div className="mt-5 overflow-y-auto scrollbar-none">
                  <div className="flex flex-col gap-0.5">
                    {NAV.map(({ icon: Icon, label, count, active }) => (
                      <button
                        key={label}
                        type="button"
                        className={cn(
                          "group flex h-9 w-full items-center gap-2.5 rounded-sm px-3 text-left text-[13px] transition-colors",
                          active
                            ? "bg-sidebar-raised font-semibold text-sidebar-ink shadow-[inset_0_1px_0_rgba(255,255,255,.05)]"
                            : "font-medium text-sidebar-ink-secondary hover:bg-white/[0.05] hover:text-sidebar-ink",
                        )}
                      >
                        <Icon className="size-4 shrink-0" />
                        <span className="flex-1">{label}</span>
                        {count && (
                          <span
                            className={cn(
                              "inline-flex h-5 min-w-5 items-center justify-center rounded-pill px-1.5 font-mono text-[9px] font-semibold",
                              active
                                ? "aurora text-ink-on-accent shadow-aura-sm"
                                : "text-sidebar-ink-muted",
                            )}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  <div className="mt-5 px-1 font-mono text-[8.5px] font-medium uppercase tracking-[0.16em] text-sidebar-ink-muted">
                    Platforms
                  </div>
                  <div className="mt-1.5 flex flex-col gap-0.5">
                    {PLATFORMS.map((platform, index) => (
                      <button
                        key={platform.name}
                        type="button"
                        className={cn(
                          "flex h-8 w-full items-center gap-2.5 rounded-sm px-3 text-left text-[12.5px] transition-colors hover:bg-white/[0.05]",
                          index === 0
                            ? "font-semibold text-sidebar-ink"
                            : "font-medium text-sidebar-ink-secondary",
                        )}
                      >
                        <span className={cn("size-2.5 shrink-0 rounded-full", platform.color)} />
                        <span className="flex-1">{platform.name}</span>
                        <span className="font-mono text-[9.5px] text-sidebar-ink-muted">
                          {platform.count}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-auto space-y-2 pt-3">
                  <div className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] p-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#FFB4A8]">
                      <Sparkles className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-semibold text-sidebar-ink">
                        Strawberry Intelligence
                      </div>
                      <div className="truncate text-[10px] text-sidebar-ink-muted">
                        On · suggestions only
                      </div>
                    </div>
                    <span className="size-2 shrink-0 rounded-full bg-success shadow-[0_0_10px_var(--semantic-success)]" />
                  </div>

                  <div className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] p-2.5">
                    <Avatar initials="MS" size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-semibold text-sidebar-ink">
                        Marina Silva
                      </div>
                      <div className="truncate text-[9.8px] text-sidebar-ink-muted">
                        Personal · 4 accounts linked
                      </div>
                    </div>
                    <IconButton
                      variant="inverse"
                      size="sm"
                      aria-label="Profile settings"
                      tooltip="Profile settings"
                    >
                      <Settings />
                    </IconButton>
                  </div>
                </div>
              </aside>

              {/* Conversation */}
              <main className="flex min-w-0 flex-1 flex-col bg-canvas">
                <header className="flex h-[66px] shrink-0 items-center gap-3 border-b border-line px-4 sm:px-6">
                  <Avatar
                    initials="AM"
                    size="lg"
                    platformColor="var(--platform-whatsapp)"
                    online
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink sm:text-[17px]">
                      Ana Martins
                    </div>
                    <div className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
                      <span className="font-medium text-ink-secondary">WhatsApp</span>
                      <span>·</span>
                      <span>online</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label="Search conversation"
                      tooltip="Search conversation"
                      className="hidden sm:inline-flex"
                    >
                      <Search />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label="Call Ana"
                      tooltip="Call Ana"
                      className="hidden sm:inline-flex"
                    >
                      <Phone />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label="Video call"
                      tooltip="Video call"
                      className="hidden md:inline-flex"
                    >
                      <Video />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label="Contact info"
                      tooltip="Contact info"
                      onClick={() =>
                        toast("Contact info", {
                          description: "Brand Lead · Lisbon — Shared files, notes and linked platforms.",
                        })
                      }
                    >
                      <Info />
                    </IconButton>
                  </div>
                </header>

                <AnimatePresence initial={false}>
                  {catchUpOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: "easeOut" }}
                      className="shrink-0 overflow-hidden"
                    >
                      <div className="mx-4 mt-4 flex items-start gap-2.5 rounded-xl border border-berry/20 bg-berry/[0.07] px-3.5 py-2.5 sm:mx-6">
                        <span className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-berry">
                          <Sparkles className="size-3" />
                          Catch up
                        </span>
                        <p className="flex-1 text-[11.5px] leading-relaxed text-ink-secondary sm:text-[12px]">
                          Ana approved the new direction. Final brand files are due today by 17:00.
                        </p>
                        <button
                          type="button"
                          aria-label="Dismiss catch up"
                          onClick={() => setCatchUpOpen(false)}
                          className="focus-aura rounded-sm p-0.5 text-ink-muted hover:text-ink"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div
                  ref={scrollRef}
                  className="flex-1 space-y-1.5 overflow-y-auto px-4 py-5 sm:px-6"
                >
                  <div className="mb-5 flex items-center gap-3 text-[10.5px] font-semibold text-ink-muted">
                    <span className="h-px flex-1 bg-line" />
                    Today
                    <span className="h-px flex-1 bg-line" />
                  </div>

                  <AnimatePresence initial={false}>
                    {messages.map((message, index) => {
                      const previous = messages[index - 1];
                      const grouped =
                        message.side === "in" && previous?.side === "in" && index > 2;
                      const actions: ToolbarAction[] = [
                        {
                          id: "react",
                          label: "React",
                          icon: Smile,
                          onSelect: () =>
                            toast("Reaction added", { description: "❤️ sent to the conversation." }),
                        },
                        {
                          id: "reply",
                          label: "Reply",
                          icon: Reply,
                          active: replyTo?.id === message.id,
                          onSelect: () => startReply(message),
                        },
                        ...(message.side === "out"
                          ? [
                              {
                                id: "edit",
                                label: "Edit",
                                icon: Pencil,
                                disabled: message.meta.includes("Sending"),
                                onSelect: () => startEdit(message),
                              } satisfies ToolbarAction,
                            ]
                          : []),
                        {
                          id: "forward",
                          label: "Forward",
                          icon: Forward,
                          onSelect: () =>
                            toast("Forward message", { description: "Choose a chat or person to forward to." }),
                        },
                        {
                          id: "more",
                          label: "More",
                          icon: MoreHorizontal,
                          onSelect: () =>
                            toast("More actions", {
                              description: "Copy text · Pin · Mark as unread · Delete",
                            }),
                        },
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
                            grouped ? "pt-0.5" : "pt-2.5",
                          )}
                        >
                          <MessageToolbar
                            actions={actions}
                            label={
                              message.side === "in"
                                ? "Actions for message from Ana"
                                : "Actions for your message"
                            }
                            align={message.side === "in" ? "start" : "end"}
                            side="top"
                            sideOffset={8}
                          >
                            <div
                              className={cn(
                                "max-w-[88%] px-4 py-3 text-[13.5px] leading-[1.52] sm:max-w-[74%] sm:text-[14px]",
                                message.side === "in"
                                  ? "rounded-[18px] rounded-bl-[6px] border border-line-soft bg-panel text-ink shadow-[0_1px_0_var(--glass-highlight),0_4px_12px_color-mix(in_srgb,#4a1f2a_4%,transparent)]"
                                  : "message-bubble-out rounded-[18px] rounded-br-[6px]",
                                message.side === "in" && grouped && "rounded-tl-[6px]",
                              )}
                            >
                              {message.replyTo && (
                                <div
                                  title={message.replyTo.text}
                                  className={cn(
                                    "mb-2 flex gap-2 rounded-[10px] px-2.5 py-2 text-left",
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
                                      {message.replyTo.author}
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
                              {message.text}
                            </div>
                          </MessageToolbar>
                          {(message.side === "out" || index === messages.length - 1) && (
                            <span
                              className={cn(
                                "mt-1.5 flex items-center gap-1 px-1 font-mono text-[9px] text-ink-muted",
                                message.side === "out" && message.meta.includes("Delivered") && "text-ink-muted",
                              )}
                            >
                              {message.side === "out" && !message.meta.includes("Sending") && (
                                <Check className="size-3" />
                              )}
                              {message.meta}
                            </span>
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
                        className="flex items-start gap-2 pt-2.5"
                      >
                        <Avatar initials="AM" size="sm" />
                        <div className="flex items-center gap-1 rounded-[18px] rounded-bl-[6px] border border-line-soft bg-panel px-4 py-3">
                          {[0, 1, 2].map((i) => (
                            <span
                              key={i}
                              className={cn(
                                "size-1.5 rounded-full bg-ink-secondary",
                                !disableAmbientAnimations && "animate-typing",
                              )}
                              style={{ animationDelay: `${i * 0.16}s` }}
                            />
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Composer */}
                <div className="shrink-0 px-4 pb-3 sm:px-6">
                  <AnimatePresence initial={false}>
                    {scheduled && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, height: 0 }}
                        animate={{ opacity: 1, y: 0, height: "auto" }}
                        exit={{ opacity: 0, y: 8, height: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="overflow-hidden"
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-warning/20 bg-warning-bg px-3.5 py-2 text-[11px] text-warning">
                          <Clock className="size-3.5 shrink-0" />
                          <span className="font-semibold">Scheduled · Today, 17:30</span>
                          <span className="text-ink-secondary">· Ana Martins</span>
                          <button
                            type="button"
                            className="focus-aura ml-auto rounded-sm px-1 font-medium text-sidebar-ink hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setScheduled(false)}
                            className="focus-aura rounded-sm px-1 font-semibold text-berry hover:underline"
                          >
                            Send now
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="focus-gradient relative z-10 rounded-[22px]">
                    <FocusVapor />
                    <div className="composer-sheet overflow-hidden rounded-[22px] border border-line-soft bg-panel shadow-card">
                      <AnimatePresence initial={false}>
                        {(replyTo || editingId !== null) && (
                          <motion.div
                            key="composer-context"
                            initial={
                              reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0, y: 10 }
                            }
                            animate={
                              reduceMotion ? { opacity: 1 } : { height: 80, opacity: 1, y: 0 }
                            }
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
                                editingId !== null
                                  ? "Editing message"
                                  : replyTo?.side === "in"
                                    ? "Replying to Ana Martins"
                                    : "Replying to your message"
                              }
                              quote={
                                editingId !== null
                                  ? (messages.find((message) => message.id === editingId)?.text ??
                                    "")
                                  : (replyTo?.text ?? "")
                              }
                              icon={editingId !== null ? Pencil : Reply}
                              onDismiss={clearComposerContext}
                              dismissLabel={editingId !== null ? "Cancel editing" : "Cancel reply"}
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <div className="relative z-10 bg-panel">
                        <textarea
                          ref={textareaRef}
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          onKeyDown={handleKeyDown}
                          rows={2}
                          placeholder={
                            editingId !== null
                              ? "Update your message…"
                              : "Message Ana on WhatsApp…"
                          }
                          aria-label="Message Ana on WhatsApp"
                          className="block w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-[14px] leading-relaxed text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5">
                          <div className="flex items-center gap-1">
                            <IconButton
                              variant="ghost"
                              size="sm"
                              aria-label="Attach file"
                              tooltip="Attach file"
                              onClick={() =>
                                toast("Add to message", {
                                  description:
                                    "Photos & files · Document · Voice note · Contact card",
                                })
                              }
                            >
                              <Paperclip />
                            </IconButton>
                            <IconButton
                              variant="ghost"
                              size="sm"
                              aria-label="Record voice note"
                              tooltip="Record voice note"
                              onClick={() =>
                                toast("Voice note", {
                                  description: "Record up to 5:00 — hold to capture.",
                                })
                              }
                            >
                              <Mic />
                            </IconButton>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              tooltip="Schedule for later"
                              onClick={() => {
                                setScheduled((value) => !value);
                                if (!draft.trim())
                                  setDraft("Already on it — you'll have everything before 5pm.");
                              }}
                            >
                              <Clock className="size-3.5" />
                              Schedule
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={!draft.trim()}
                              onClick={send}
                              tooltip={editingId !== null ? "Save changes" : "Send message"}
                              className="gap-1.5 px-3.5"
                            >
                              <Send className="size-3.5" />
                              {editingId !== null ? "Save" : "Send"}
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-3 px-1">
                    <span className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-ink-muted">
                      <Lock className="size-3 shrink-0" />
                      <span className="truncate">Encrypted in transit on WhatsApp</span>
                    </span>
                    <span className="hidden items-center gap-1.5 whitespace-nowrap text-[10.5px] text-ink-muted lg:flex">
                      <Keycap variant="soft" className="h-5 px-1 text-[8.5px]">
                        Enter ↵
                      </Keycap>
                      to send
                      <span className="mx-0.5 opacity-40">·</span>
                      <Keycap variant="soft" className="h-5 px-1 text-[8.5px]">
                        Shift
                      </Keycap>
                      <Keycap variant="soft" className="h-5 px-1 text-[8.5px]">
                        Enter
                      </Keycap>
                      new line
                    </span>
                  </div>
                </div>
              </main>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-2 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-muted">
            <span className="flex items-center gap-2">
              <Badge variant="soft" className="h-5 px-2 text-[8px]">
                Light / Dark
              </Badge>
              <Badge variant="soft" className="h-5 px-2 text-[8px]">
                Kitchen Sink
              </Badge>
              <Badge variant="soft" className="h-5 px-2 text-[8px]">
                Aurora CTA
              </Badge>
            </span>
            <span>Penpot · page 02 · Inbox — Kitchen Sink</span>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
