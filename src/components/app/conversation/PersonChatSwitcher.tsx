import { Archive, ArchiveRestore, ChevronDown, Users } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../../lib/i18n";
import { isConversationArchived } from "../../../lib/people";
import type { Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Badge } from "../../ui/Badge";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownSeparator,
  DropdownTrigger,
} from "../../ui/Dropdown";
import { ConversationAvatar } from "../ChatAvatars";

/**
 * Seletor compacto de conversas da pessoa no header da conversa ativa (só
 * quando a pessoa tem 2+ conversas ligadas). Cada item mostra o avatar e a
 * plataforma da própria conversa e as não-lidas; escolher troca de conversa
 * sem perder o contexto da pessoa. No fim, o arquivo POR CONVERSA da conversa
 * ativa (o arquivo da pessoa inteira vive no painel de detalhes).
 */
export function PersonChatSwitcher({
  conversation,
  linked,
  personName,
}: {
  conversation: Conversation;
  /** Conversas ligadas da pessoa (2+), por ordem de ligação. */
  linked: Conversation[];
  personName: string;
}) {
  const { t } = useI18n();
  const selectConversation = useAppStore((s) => s.selectConversation);
  const setConversationArchived = useAppStore((s) => s.setConversationArchived);
  const overrides = useAppStore((s) => s.conversationArchiveOverrides);
  if (linked.length < 2) return null;

  const activeArchived = isConversationArchived(conversation, overrides);
  const otherUnread = linked.some((c) => c.id !== conversation.id && c.unread > 0);

  function handleArchive(archived: boolean) {
    setConversationArchived(conversation.id, archived);
    toast(archived ? t("sidebar.toast.archived") : t("sidebar.toast.unarchived"), {
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          setConversationArchived(conversation.id, !archived);
        },
      },
    });
  }

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={t("people.switcherAria", { count: linked.length })}
          className="focus-aura group relative inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-line bg-panel/70 pl-2 pr-1.5 text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)] transition-colors hover:border-line-soft hover:bg-inset hover:text-ink data-[state=open]:border-berry/30 data-[state=open]:bg-inset data-[state=open]:text-ink"
        >
          <Users className="size-3.5" strokeWidth={1.9} aria-hidden />
          <span className="font-mono text-[10px] font-semibold leading-none tabular-nums">
            {linked.length}
          </span>
          {otherUnread && (
            <span
              aria-hidden
              className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-berry ring-2 ring-canvas"
            />
          )}
          <ChevronDown
            className="size-3 text-ink-muted transition-transform duration-200 group-data-[state=open]:rotate-180"
            strokeWidth={2}
            aria-hidden
          />
        </button>
      </DropdownTrigger>
      <DropdownContent align="start" sideOffset={8} className="w-[276px]">
        <DropdownLabel>{personName}</DropdownLabel>
        {linked.map((c) => {
          const archived = isConversationArchived(c, overrides);
          return (
            <DropdownItem
              key={c.id}
              selected={c.id === conversation.id}
              onSelect={() => selectConversation(c.id)}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <ConversationAvatar
                  conversation={c}
                  size="sm"
                  badgeSize={12}
                  ringClassName="border-panel"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold leading-tight">
                    {c.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] font-normal leading-tight text-ink-secondary group-data-[highlighted]:text-ink">
                    {c.platformName}
                    {archived ? ` · ${t("people.chatArchived")}` : ""}
                  </span>
                </span>
                {c.unread > 0 && (
                  <Badge
                    variant="count"
                    className="h-5 min-w-5 rounded-[9px] px-1 font-mono text-[9px] font-bold"
                  >
                    {c.unread > 99 ? "99+" : c.unread}
                  </Badge>
                )}
              </span>
            </DropdownItem>
          );
        })}
        <DropdownSeparator />
        <DropdownItem
          icon={activeArchived ? ArchiveRestore : Archive}
          onSelect={() => handleArchive(!activeArchived)}
        >
          {activeArchived ? t("sidebar.menu.unarchive") : t("sidebar.menu.archive")}
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}
