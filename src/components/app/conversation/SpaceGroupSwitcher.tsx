import { ChevronDown, Users } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { sortSpaceGroups } from "../../../lib/spaces";
import type { Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Dropdown, DropdownContent, DropdownTrigger } from "../../ui/Dropdown";
import { SpaceGroupsPanel } from "./SpaceGroupsPanel";

/**
 * Seletor de grupo da comunidade no header da conversa ativa (só quando a
 * comunidade tem 2+ grupos representados). Usa o mesmo painel do sidebar,
 * na superfície escura da sidebar; escolher troca diretamente de grupo.
 */
export function SpaceGroupSwitcher({
  conversation,
  groups,
  spaceName,
  switcherOpen,
  onSwitcherOpenChange,
}: {
  conversation: Conversation;
  /** Todos os grupos da comunidade. */
  groups: Conversation[];
  spaceName: string;
  /** Estado controlado elevado ao ConversationView para sobreviver à troca de grupo. */
  switcherOpen: boolean;
  onSwitcherOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const selectConversation = useAppStore((s) => s.selectConversation);
  if (groups.length < 2) return null;

  const ordered = sortSpaceGroups(groups);
  const otherUnread = groups.some((c) => c.id !== conversation.id && c.unread > 0);
  const ariaLabel = t("chat.space.switcherAria", {
    name: spaceName,
    count: groups.length,
  });

  return (
    <Dropdown open={switcherOpen} onOpenChange={onSwitcherOpenChange}>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className="focus-aura group relative inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel/70 pl-2 pr-1.5 text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)] transition-colors hover:border-line-soft hover:bg-inset hover:text-ink data-[state=open]:border-berry/30 data-[state=open]:bg-inset data-[state=open]:text-ink sm:h-7"
        >
          <Users className="size-3.5" strokeWidth={1.9} aria-hidden />
          <span className="text-[11px] font-semibold leading-none">
            {t("chat.space.groupsCount", { count: groups.length })}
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
      <DropdownContent
        surface="sidebar"
        align="start"
        sideOffset={8}
        aria-label={t("chat.space.groupsTitle")}
        className="w-[300px]"
      >
        <SpaceGroupsPanel
          variant="menu"
          spaceName={spaceName}
          space={groups[0]?.space}
          allGroups={groups}
          groups={ordered}
          activeId={conversation.id}
          onSelectGroup={(c) => selectConversation(c.id)}
        />
      </DropdownContent>
    </Dropdown>
  );
}
