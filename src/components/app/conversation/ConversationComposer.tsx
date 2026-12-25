import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { Popover } from "radix-ui";
import {
  Clock,
  FileText,
  Image as ImageIcon,
  Lock,
  Mic,
  Paperclip,
  Pencil,
  Reply,
  Send,
  Smile,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import type { Capability, Conversation, Message } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Button, IconButton } from "../../ui/Button";
import { FocusVapor } from "../../ui/FocusVapor";
import { Keycap } from "../../ui/Keycap";
import { ReplyHeader } from "../../ui/ReplyHeader";
import { Tooltip } from "../../ui/Tooltip";
import { pendingFromFile, type PendingAttachment } from "./attachments";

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

interface ConversationComposerProps {
  conversation: Conversation;
  caps: Capability[];
  columnClass: string;
  selfLabel: string;
  replyTarget: Message | null;
  editingId: string | null;
  editingTarget: Message | null;
  reduceMotion: boolean;
  onClearContext: () => void;
  onReplyConsumed: () => void;
  onEditSaved: (messageId: string) => void;
  ref?: Ref<ConversationComposerHandle>;
}

export function ConversationComposer({
  conversation,
  caps,
  columnClass,
  selfLabel,
  replyTarget,
  editingId,
  editingTarget,
  reduceMotion,
  onClearContext,
  onReplyConsumed,
  onEditSaved,
  ref,
}: ConversationComposerProps) {
  const { t } = useI18n();
  const draft = useAppStore((s) => s.drafts[conversation.id] ?? "");
  const scheduled = useAppStore((s) => s.scheduledByConversation[conversation.id]);
  const setDraft = useAppStore((s) => s.setDraft);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const editMessage = useAppStore((s) => s.editMessage);
  const scheduleMessage = useAppStore((s) => s.scheduleMessage);
  const clearScheduled = useAppStore((s) => s.clearScheduled);
  const sendScheduledNow = useAppStore((s) => s.sendScheduledNow);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [sendPulsing, setSendPulsing] = useState(false);
  const sendPulseTimerRef = useRef<number | undefined>(undefined);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;

  useEffect(
    () => () => {
      window.clearTimeout(sendPulseTimerRef.current);
    },
    [],
  );

  // Object URLs de preview só vivem enquanto o composer as referencia.
  useEffect(
    () => () => {
      for (const a of attachmentsRef.current) if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    },
    [],
  );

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

  const hasPendingError = attachments.some((a) => a.error);
  const canSend = !hasPendingError && (draft.trim().length > 0 || attachments.length > 0);

  async function handleSend() {
    if (!canSend) return;
    if (editingId) {
      await commitEdit(editingId, draft.trim());
      return;
    }
    pulseSendButton();
    const text = draft.trim();
    await sendMessage(conversation.id, {
      text,
      replyTo: replyTarget
        ? {
            id: replyTarget.id,
            author: replyTarget.side === "in" ? replyTarget.authorName : selfLabel,
            text: replyTarget.text,
          }
        : undefined,
      attachments: attachments.length
        ? attachments.map(({ id: _pendingId, previewUrl, error: _err, ...rest }) => ({
            ...rest,
            ...(previewUrl ? { url: previewUrl } : {}),
          }))
        : undefined,
    });
    onReplyConsumed();
    // Revoga previews que já não estão referenciados por nenhuma mensagem
    // (a bridge devolveu url própria, ou o envio falhou sem bolha otimista);
    // os que a bolha ainda usa ficam vivos para o Retry.
    const liveUrls = new Set(
      (useAppStore.getState().messages[conversation.id] ?? []).flatMap((m) =>
        (m.attachments ?? []).map((a) => a.url).filter(Boolean),
      ),
    );
    for (const a of attachments) {
      if (a.previewUrl && !liveUrls.has(a.previewUrl)) URL.revokeObjectURL(a.previewUrl);
    }
    setAttachments([]);
    clearScheduled(conversation.id);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  function handleSchedule() {
    const text = draft.trim() || t("chat.scheduledFallback");
    scheduleMessage(conversation.id, { atLabel: t("chat.scheduledAtLabel"), text });
    if (!draft.trim()) setDraft(conversation.id, text);
    toast(t("chat.messageScheduled"), { description: `${conversation.title} · ${t("chat.scheduledAtLabel")}` });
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

  // Exposto ao ConversationPane: foco a partir das bolhas, drop de ficheiros
  // à escala da conversa e commit de edição disparado pelo Retry da bolha.
  useImperativeHandle(ref, () => ({ focus: focusComposer, addFiles, commitEdit }));

  return (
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
                    onDismiss={onClearContext}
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
                    data-pulsing={sendPulsing ? "true" : undefined}
                    className="send-button h-[34px] w-[96px] gap-1.5 rounded-[12px] px-0 text-[13px]"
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
  );
}
