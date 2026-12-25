import { AnimatePresence, motion } from "motion/react";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { conversationDetail } from "../../../lib/conversationDetail";
import { useI18n } from "../../../lib/i18n";
import { PLATFORMS, type Conversation, type Message } from "../../../lib/providers/types";
import { providerIconSrc } from "../../../lib/extensions/icons";
import { useAppStore } from "../../../lib/store";
import { Avatar } from "../../ui/Avatar";
import { Button, IconButton } from "../../ui/Button";
import { ProviderIcon } from "../../ui/ProviderIcon";
import { Switch } from "../../ui/Switch";

interface ContactDrawerProps {
  conversation: Conversation;
  messages: Message[];
  open: boolean;
  onClose: () => void;
}

/** Drawer lateral com o resumo, ficheiros partilhados e definições do contacto. */
export function ContactDrawer({ conversation, messages, open, onClose }: ContactDrawerProps) {
  const { t } = useI18n();
  const muted = useAppStore((s) => (s.mutedConversationIds ?? []).includes(conversation.id));
  const setConversationMuted = useAppStore((s) => s.setConversationMuted);
  const platformColor = PLATFORMS[conversation.platformId]?.color ?? "#FF2D55";
  const providerIcon = providerIconSrc(conversation.providerId, conversation.platformId);
  // Contexto do contacto sem repetir a plataforma (esta fica só em «Plataforma ligada»).
  const detail = conversationDetail(conversation, t("chat.groupCap"));

  // Chave estável por mensagem+índice: anexos com o mesmo nome nunca colidem.
  const sharedFiles = messages.flatMap((m) =>
    (m.attachments ?? []).map((a, index) => ({ ...a, key: `${m.id}-${index}` })),
  );

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            type="button"
            aria-label={t("chat.closeContactAria")}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 bg-black/20"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: 320 }}
            animate={{ x: 0 }}
            exit={{ x: 320 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="absolute right-0 top-0 z-30 flex h-full w-[300px] max-w-[85vw] flex-col overflow-y-auto border-l border-line bg-panel p-5 shadow-float"
            aria-label="Contact info"
          >
            <div className="flex items-start justify-between">
              {/* Sem dot no avatar: o estado e a plataforma já têm o seu lugar próprio no drawer. */}
              <Avatar
                initials={conversation.initials}
                size="xl"
                tone={conversation.tone}
                src={conversation.avatarUrl}
              />
              <IconButton variant="ghost" size="sm" aria-label={t("chat.close")} onClick={onClose}>
                <X />
              </IconButton>
            </div>
            <h2 className="mt-4 text-[17px] font-semibold">{conversation.title}</h2>
            {detail && <p className="mt-0.5 text-[12px] text-ink-muted">{detail}</p>}

            {/* Resumo real da conversa: dá conteúdo útil ao drawer alto (mobile). */}
            <dl className="mt-4 grid grid-cols-3 gap-1.5">
              <div className="rounded-[14px] border border-line-soft bg-inset/60 px-1.5 py-2.5 text-center">
                <dt className="font-mono text-[8px] font-medium uppercase leading-none tracking-[0.12em] text-ink-muted">
                  {t("chat.statsMessages")}
                </dt>
                <dd className="mt-1.5 text-[14px] font-semibold leading-none text-ink">{messages.length}</dd>
              </div>
              <div className="rounded-[14px] border border-line-soft bg-inset/60 px-1.5 py-2.5 text-center">
                <dt className="font-mono text-[8px] font-medium uppercase leading-none tracking-[0.12em] text-ink-muted">
                  {t("chat.statsFiles")}
                </dt>
                <dd className="mt-1.5 text-[14px] font-semibold leading-none text-ink">{sharedFiles.length}</dd>
              </div>
              <div className="rounded-[14px] border border-line-soft bg-inset/60 px-1.5 py-2.5 text-center">
                <dt className="font-mono text-[8px] font-medium uppercase leading-none tracking-[0.12em] text-ink-muted">
                  {t("chat.statsStatus")}
                </dt>
                <dd
                  className={cn(
                    "mt-1.5 text-[12.5px] font-semibold leading-none",
                    conversation.online ? "text-success" : "text-ink-secondary",
                  )}
                >
                  {conversation.online ? t("chat.onlineCap") : t("chat.offlineCap")}
                </dd>
              </div>
            </dl>

            <div className="mt-4 space-y-3 text-[13px]">
              <div>
                <h3 className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">{t("chat.sharedFiles")}</h3>
                {sharedFiles.length ? (
                  <ul className="mt-2 space-y-1.5">
                    {sharedFiles.map((f) => (
                      <li key={f.key} className="flex items-center gap-2 rounded-lg bg-inset px-2.5 py-2 text-[12px]">
                        <Paperclip className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        <span className="text-ink-muted">{f.meta}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[12px] text-ink-muted">{t("chat.noAttachments")}</p>
                )}
              </div>
              <div className="flex items-center justify-between border-t border-line pt-3">
                <span>{t("chat.muteNotifications")}</span>
                <Switch
                  checked={muted}
                  onCheckedChange={(v) => setConversationMuted(conversation.id, v)}
                  aria-label={t("chat.muteNotifications")}
                />
              </div>
              <div className="border-t border-line pt-3">
                <h3 className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-muted">{t("chat.linkedPlatform")}</h3>
                <p className="mt-1.5 flex items-center gap-2">
                  {providerIcon ? (
                    <ProviderIcon
                      providerId={conversation.providerId}
                      platformId={conversation.platformId}
                      platformName={conversation.platformName}
                      platformColor={platformColor}
                      size={14}
                      rounded="soft"
                      background="platform"
                    />
                  ) : (
                    <span className="size-2.5 rounded-full" style={{ background: platformColor }} />
                  )}
                  {conversation.platformName}
                </p>
              </div>
            </div>
            <div className="mt-5 space-y-2">
              <Button
                variant="secondary"
                className="w-full"
                onClick={() =>
                  toast(t("chat.openFullProfile"), {
                    description: t("chat.openFullProfileDesc"),
                  })
                }
              >
                {t("chat.openFullProfile")}
              </Button>
              <Button
                variant="destructive"
                className="w-full"
                onClick={() =>
                  toast(t("chat.blockOrReport"), {
                    description: t("chat.blockOrReportDesc"),
                  })
                }
              >
                {t("chat.blockOrReport")}
              </Button>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
