import { useMemo } from "react";
import { Menu, PanelLeftOpen, Phone, Pin, Settings, Info, Search, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { conversationSubtitle } from "../../../lib/groupChat";
import { useI18n } from "../../../lib/i18n";
import { personDisplayName, personOfConversation } from "../../../lib/people";
import type { Capability, Conversation } from "../../../lib/providers/types";
import { useAppStore } from "../../../lib/store";
import { Avatar } from "../../ui/Avatar";
import { IconButton } from "../../ui/Button";
import { Keycap } from "../../ui/Keycap";
import { PlatformBadge } from "../ChatAvatars";
import { PersonChatSwitcher } from "./PersonChatSwitcher";
import { IS_MAC, SEARCH_SHORTCUT } from "./ConversationSearch";

interface ConversationHeaderProps {
  conversation: Conversation;
  caps: Capability[];
  typing: boolean;
  columnClass: string;
  searchOpen: boolean;
  onToggleSearch: () => void;
  pinsOpen: boolean;
  onTogglePins: () => void;
  contactOpen: boolean;
  onToggleContact: () => void;
  onOpenMobile?: () => void;
  showExpandSidebar?: boolean;
  onExpandSidebar?: () => void;
  onOpenSettings?: () => void;
}

/** Header — 88px on desktop, 4 always-on actions. */
export function ConversationHeader({
  conversation,
  caps,
  typing,
  columnClass,
  searchOpen,
  onToggleSearch,
  pinsOpen,
  onTogglePins,
  contactOpen,
  onToggleContact,
  onOpenMobile,
  showExpandSidebar = false,
  onExpandSidebar,
  onOpenSettings,
}: ConversationHeaderProps) {
  const { t } = useI18n();
  const setExtensionsOpen = useAppStore((s) => s.setExtensionsOpen);
  const people = useAppStore((s) => s.people);
  const allConversations = useAppStore((s) => s.conversations);
  // A plataforma não se repete sob o nome: fica no badge do avatar e em
  // «Plataforma ligada» no drawer. Aqui importa presença e contexto do contacto.
  // Grupos com membros mostram «Grupo · N membros»; DMs mantêm o contexto.
  const detail = conversationSubtitle(conversation, t("chat.groupCap"), (count) =>
    count === 1 ? t("chat.groupMembersOne") : t("chat.groupMembers", { count }),
  );
  const statusLabel = typing ? t("chat.typing") : conversation.online ? t("chat.online") : undefined;

  // Pessoa da conversa ativa (só DMs ligadas): com 2+ conversas ligadas, o
  // header ganha o seletor compacto para trocar de chat da mesma pessoa. O
  // avatar/badge do header continuam a ser os da CONVERSA ATIVA.
  const person = conversation.kind === "dm" ? personOfConversation(people, conversation.id) : undefined;
  const conversationsById = useMemo(
    () => new Map(allConversations.map((c) => [c.id, c] as const)),
    [allConversations],
  );
  const linked = useMemo(() => {
    if (!person) return [] as Conversation[];
    return person.conversationIds
      .map((id) => conversationsById.get(id))
      .filter((c): c is Conversation => !!c);
  }, [person, conversationsById]);
  const personName = person ? personDisplayName(person, conversationsById) : "";

  return (
    <header className="glass app-header-glass absolute inset-x-0 top-0 z-20 flex h-[72px] items-center md:h-[88px]">
      <div className={cn(columnClass, "flex h-full items-center gap-2 sm:gap-3")}>
        {onOpenMobile && (
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.openConversations")}
            tooltip={t("chat.openConversations")}
            onClick={onOpenMobile}
            className="md:hidden"
          >
            <Menu />
          </IconButton>
        )}
        {showExpandSidebar && onExpandSidebar && (
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.expandSidebar")}
            tooltip={t("chat.expandSidebar")}
            data-sidebar-toggle="expand"
            onClick={onExpandSidebar}
            className="hidden md:inline-flex"
          >
            <PanelLeftOpen />
          </IconButton>
        )}
        {/* Avatar e plataforma da CONVERSA ATIVA (mesmo quando a conversa
            pertence a uma pessoa): identifica de onde vem a mensagem. O badge
            fica em baixo à esquerda para não colidir com o dot de presença. */}
        <span className="relative inline-flex shrink-0">
          <Avatar
            initials={conversation.initials}
            size="header"
            tone={conversation.tone}
            online={conversation.online}
            src={conversation.avatarUrl}
          />
          <PlatformBadge
            conversation={conversation}
            size={15}
            className="absolute -bottom-0.5 -left-0.5 border-[1.6px] border-canvas"
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 truncate text-[17px] font-semibold leading-[1.25] tracking-[-0.01em] text-ink sm:text-[18px]">
              {conversation.title}
            </div>
            {person && linked.length >= 2 && (
              <PersonChatSwitcher conversation={conversation} linked={linked} personName={personName} />
            )}
          </div>
          {(statusLabel || detail) && (
            <div className="mt-1 flex items-center gap-1 text-[12.5px] leading-none sm:gap-1.5">
              {statusLabel && (
                <>
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      typing ? "bg-berry" : "bg-success",
                    )}
                  />
                  <span className={cn("truncate font-semibold", typing ? "text-berry" : "text-ink")}>
                    {statusLabel}
                  </span>
                  {detail && <span aria-hidden className="text-ink-muted">·</span>}
                </>
              )}
              {detail && <span className="truncate text-ink-muted">{detail}</span>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Em ecrãs < sm as definições vivem no cartão de conta do drawer
              de conversas: esconder o atalho aqui liberta largura para o
              título da conversa (375px). Entre sm e md fica o atalho direto
              (mesmo [data-settings-trigger] da sidebar para o foco no fecho). */}
          <IconButton
            variant="panel"
            size="action"
            data-settings-trigger
            aria-label={t("sidebar.settings")}
            tooltip={t("sidebar.settings")}
            onClick={() => (onOpenSettings ? onOpenSettings() : setExtensionsOpen(true))}
            className="hidden sm:inline-flex md:hidden"
          >
            <Settings />
          </IconButton>
          {caps.includes("calls") && (
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.callAria", { title: conversation.title })}
              tooltip={t("chat.call")}
              onClick={() => toast(t("chat.call"), { description: t("chat.callsUnsupported") })}
              className="hidden sm:inline-flex"
            >
              <Phone />
            </IconButton>
          )}
          {caps.includes("videoCalls") && (
            <IconButton
              variant="panel"
              size="action"
              aria-label={t("chat.videoCallAria", { title: conversation.title })}
              tooltip={t("chat.videoCall")}
              onClick={() => toast(t("chat.videoCall"), { description: t("chat.callsUnsupported") })}
              className="hidden sm:inline-flex"
            >
              <Video />
            </IconButton>
          )}
          <IconButton
            variant="panel"
            size="action"
            data-search-trigger
            aria-label={t("chat.searchConversation")}
            tooltip={
              <span className="inline-flex items-center gap-1.5">
                {t("chat.searchConversation")}
                <span className="inline-flex items-center gap-0.5">
                  {IS_MAC ? (
                    <Keycap variant="ink" className="h-[18px] rounded-[5px] px-1 text-[10px]">
                      ⌘
                    </Keycap>
                  ) : (
                    <>
                      <Keycap variant="ink" className="h-[18px] rounded-[5px] px-1 text-[10px]">
                        Ctrl
                      </Keycap>
                      <span className="text-[10px] opacity-60">+</span>
                    </>
                  )}
                  <Keycap variant="ink" className="h-[18px] rounded-[5px] px-1 text-[10px]">
                    F
                  </Keycap>
                </span>
              </span>
            }
            aria-expanded={searchOpen}
            aria-controls="conversation-search"
            aria-keyshortcuts={SEARCH_SHORTCUT}
            onClick={onToggleSearch}
            className={cn(searchOpen && "border-berry/30 text-berry")}
          >
            <Search />
          </IconButton>
          <IconButton
            variant="panel"
            size="action"
            data-pins-trigger
            aria-label={t("chat.pinnedMessages")}
            tooltip={t("chat.pinnedMessages")}
            aria-expanded={pinsOpen}
            aria-controls="conversation-pins"
            onClick={onTogglePins}
            className={cn(pinsOpen && "border-berry/30 text-berry")}
          >
            <Pin />
          </IconButton>
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.contactInfo")}
            tooltip={t("chat.contactInfo")}
            aria-pressed={contactOpen}
            onClick={onToggleContact}
            className={cn(contactOpen && "border-berry/30 text-berry")}
          >
            <Info />
          </IconButton>
        </div>
      </div>
    </header>
  );
}
