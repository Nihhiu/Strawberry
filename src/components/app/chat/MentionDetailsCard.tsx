import { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { MessageCircle, X } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import {
  findDirectConversation,
  type GroupMember,
} from "../../../lib/groupChat";
import { mentionLabel } from "../../../lib/mentions";
import type { Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Avatar } from "../../ui/Avatar";
import { Badge } from "../../ui/Badge";

export interface MentionAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface MentionDetailsCardProps {
  open: boolean;
  handle: string;
  member?: GroupMember;
  anchor?: MentionAnchor | null;
  /** Conversa onde a tag foi clicada (para achar a DM do membro na mesma conta). */
  conversation: Conversation;
  onClose: () => void;
}

/**
 * Cartão de detalhes de uma tag `@handle`: identifica a pessoa (avatar, nome,
 * cargo, id do provider) e, quando existe DM na mesma conta/plataforma, deixa
 * saltar para essa conversa. Posiciona-se junto à tag clicada, portal para o
 * body, fecha com Esc ou clique fora.
 */
export function MentionDetailsCard({
  open,
  handle,
  member,
  anchor,
  conversation,
  onClose,
}: MentionDetailsCardProps) {
  const { t } = useI18n();
  const allConversations = useAppStore((s) => s.conversations);
  const hiddenConversationIds = useAppStore((s) => s.hiddenConversationIds);
  const selectConversation = useAppStore((s) => s.selectConversation);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const visibleConversations = useMemo(
    () => allConversations.filter((c) => !hiddenConversationIds.includes(c.id)),
    [allConversations, hiddenConversationIds],
  );
  const dm = useMemo(
    () =>
      member && !member.isSelf
        ? findDirectConversation(member, conversation, visibleConversations, hiddenConversationIds)
        : undefined,
    [member, conversation, visibleConversations, hiddenConversationIds],
  );

  if (!open) return null;

  const label = mentionLabel(handle, member);
  const displayName = member ? member.name : label;
  const roleLabel =
    member?.role === "owner"
      ? t("chat.memberOwner")
      : member?.role === "admin"
        ? t("chat.memberAdmin")
        : "";
  const idText = member?.id || handle;
  const cardWidth = 288;
  const viewportWidth = typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 720 : window.innerHeight;
  const left = anchor
    ? Math.min(Math.max(8, anchor.left), Math.max(8, viewportWidth - cardWidth - 8))
    : Math.max(8, (viewportWidth - cardWidth) / 2);
  const estimatedHeight = member ? 210 : 130;
  const top = anchor
    ? anchor.bottom + 8 + estimatedHeight > viewportHeight
      ? Math.max(8, anchor.top - estimatedHeight - 8)
      : anchor.bottom + 8
    : Math.max(8, (viewportHeight - estimatedHeight) / 2);

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[85]"
        aria-hidden="true"
        onMouseDown={(event) => {
          event.preventDefault();
          onClose();
        }}
      />
      <div
        role="dialog"
        aria-label={t("chat.mentionDetailsAria", { name: displayName })}
        className="fixed z-[86] w-[288px] rounded-2xl border border-line bg-panel p-4 text-ink shadow-float"
        style={{ left, top }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-2.5">
          {member ? (
            <Avatar
              initials={member.initials}
              size="row"
              tone={member.tone}
              src={member.avatarUrl}
            />
          ) : (
            <span
              aria-hidden
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-inset text-[13px] font-semibold text-ink-secondary"
            >
              @
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="min-w-0 truncate text-[13.5px] font-semibold leading-tight text-ink">
                {displayName}
              </span>
              {member?.isSelf && (
                <span className="shrink-0 text-[10.5px] font-medium leading-none text-ink-muted">
                  {t("chat.you")}
                </span>
              )}
              {roleLabel && (
                <Badge
                  variant="outline"
                  className="h-[18px] shrink-0 rounded-[7px] px-1.5 font-sans text-[9.5px] font-semibold"
                >
                  {roleLabel}
                </Badge>
              )}
            </div>
            {member && (
              <div className="mt-0.5 truncate text-[11.5px] leading-tight text-ink-muted">
                {label}
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label={t("chat.close")}
            onClick={onClose}
            className="focus-aura -mr-1 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-inset hover:text-ink"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>

        <div className="mt-3 rounded-[12px] bg-inset/70 px-3 py-2">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-muted">
            {t("chat.mentionIdLabel")}
          </div>
          <div className="mt-0.5 break-all font-mono text-[11.5px] leading-snug text-ink-secondary">
            {idText}
          </div>
        </div>

        {!member && (
          <p className="mt-2.5 text-[11.5px] leading-snug text-ink-muted">
            {t("chat.mentionNotFound")}
          </p>
        )}
        {member && !dm && !member.isSelf && (
          <p className="mt-2.5 text-[11.5px] leading-snug text-ink-muted">
            {t("chat.noDmForMember")}
          </p>
        )}
        {dm && (
          <button
            type="button"
            onClick={() => {
              selectConversation(dm.id);
              onClose();
            }}
            aria-label={`${t("chat.mentionOpenChat")} · ${dm.platformName}`}
            className="focus-aura mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-[12px] border border-line-soft text-[12px] font-semibold text-ink-secondary transition-colors hover:border-berry/40 hover:bg-inset/60 hover:text-ink"
          >
            <MessageCircle className="size-3.5" aria-hidden />
            {t("chat.mentionOpenChat")}
          </button>
        )}
      </div>
    </>,
    document.body,
  );
}
