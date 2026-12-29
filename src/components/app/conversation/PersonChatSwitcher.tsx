import { ChevronDown, Users } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { isConversationArchived } from "../../../lib/people";
import type { Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Badge } from "../../ui/Badge";
import { cn } from "../../../lib/cn";
import {
  Dropdown,
  DropdownContent,
  DropdownItemShell,
  DropdownLabel,
  DropdownTrigger,
} from "../../ui/Dropdown";
import { PhoneText } from "../../ui/PhoneText";
import { ConversationAvatar } from "../ChatAvatars";
import { SIDEBAR_CHAT_ROW_BAR_CLASS, sidebarChatRowClass } from "./sidebarChatRow";

/**
 * Seletor compacto de conversas da pessoa no header da conversa ativa (só
 * quando a pessoa tem 2+ conversas ligadas). Cada item mostra o avatar e a
 * plataforma da própria conversa e as não-lidas; escolher troca de conversa
 * sem perder o contexto da pessoa e mantém o menu aberto. Usa a mesma
 * superfície escura e a mesma seleção-padrão de chat da sidebar que o painel
 * de comunidades, para os dois switchers do header serem visualmente irmãos.
 */
export function PersonChatSwitcher({
  conversation,
  linked,
  personName,
  switcherOpen,
  onSwitcherOpenChange,
}: {
  conversation: Conversation;
  /** Conversas ligadas da pessoa (2+), por ordem de ligação. */
  linked: Conversation[];
  personName: string;
  /** Estado controlado elevado ao ConversationView para sobreviver à troca de chat. */
  switcherOpen: boolean;
  onSwitcherOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const selectConversation = useAppStore((s) => s.selectConversation);
  const overrides = useAppStore((s) => s.conversationArchiveOverrides);
  if (linked.length < 2) return null;

  const otherUnread = linked.some((c) => c.id !== conversation.id && c.unread > 0);
  const ariaLabel = t("people.switcherAria", { count: linked.length });

  return (
    <Dropdown open={switcherOpen} onOpenChange={onSwitcherOpenChange}>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className="focus-aura group relative inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-line bg-panel/70 pl-2 pr-1.5 text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)] transition-colors hover:border-line-soft hover:bg-inset hover:text-ink data-[state=open]:border-berry/30 data-[state=open]:bg-inset data-[state=open]:text-ink sm:h-7"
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
      <DropdownContent surface="sidebar" align="start" sideOffset={8} className="w-[276px]">
        <DropdownLabel surface="sidebar">
          <PhoneText value={personName} />
        </DropdownLabel>
        {linked.map((c) => {
          const archived = isConversationArchived(c, overrides);
          const selected = c.id === conversation.id;
          return (
            <DropdownItemShell
              key={c.id}
              surface="sidebar"
              data-selected={selected || undefined}
              aria-current={selected ? "true" : undefined}
              onSelect={(event) => {
                // Trocar de conversa mantém o menu aberto, como nos painéis de chats.
                event.preventDefault();
                selectConversation(c.id);
              }}
              className={sidebarChatRowClass(selected)}
            >
              {selected && <span aria-hidden className={SIDEBAR_CHAT_ROW_BAR_CLASS} />}
              <ConversationAvatar
                conversation={c}
                size="sm"
                badgeSize={12}
                ringClassName="border-sidebar"
              />
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block truncate text-[12.5px] font-semibold leading-tight",
                    selected ? "text-rose" : "text-sidebar-ink",
                  )}
                >
                  <PhoneText value={c.title} />
                </span>
                <span className="mt-0.5 block truncate text-[11px] font-normal leading-snug text-sidebar-ink-secondary group-data-[highlighted]:text-sidebar-ink">
                  {c.platformName}
                  {archived ? ` · ${t("people.chatArchived")}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 items-center justify-end gap-1.5">
                {c.unread > 0 && (
                  <Badge
                    variant="count"
                    className="h-5 min-w-5 rounded-[9px] px-1 font-mono text-[9px] font-bold"
                  >
                    {c.unread > 99 ? "99+" : c.unread}
                  </Badge>
                )}
              </span>
            </DropdownItemShell>
          );
        })}
      </DropdownContent>
    </Dropdown>
  );
}
