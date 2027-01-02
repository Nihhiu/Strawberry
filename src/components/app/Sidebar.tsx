import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import {
  Archive,
  BellOff,
  Calendar,
  ChevronDown,
  ChevronRight,
  Inbox,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import { Popover } from "radix-ui";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import type { ConversationFilter } from "../../lib/conversationList";
import { conversationLastReceipt, type SidebarReceipt } from "../../lib/groupChat";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import type { MessageLiveEvent } from "../../lib/messageMotion";
import { nameInitials, SELF_AVATAR_TONE, useProfileStore } from "../../lib/profile";
import { PLATFORMS, type Conversation } from "../../lib/providers/types";
import {
  Dropdown,
  DropdownContent,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger,
} from "../ui/Dropdown";
import { formatScheduleCompact } from "../../lib/scheduleTime";
import { sortSpaceGroups } from "../../lib/spaces";
import {
  selectSidebarCounts,
  selectSidebarFilterCounts,
  selectSidebarRows,
  type SidebarSpaceRow,
  type SidebarPersonRow,
  type SidebarRow,
} from "../../lib/sidebarRows";
import { useAppStore, type InboxView } from "../../lib/store";
import { useNow } from "../../lib/useNow";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ConversationContextMenu, type ConversationMenuLabels } from "../ui/ContextMenu";
import { Input } from "../ui/Input";
import { Keycap } from "../ui/Keycap";
import { PhoneText } from "../ui/PhoneText";
import { ReceiptGlyph } from "../ui/ReceiptGlyph";
import { Tooltip } from "../ui/Tooltip";
import { SpaceMosaicAvatar, ConversationAvatar, PersonAvatar } from "./ChatAvatars";
import { SpaceGroupsPanel } from "./conversation/SpaceGroupsPanel";
import { AccountSyncErrorNotice } from "./AccountSyncErrorNotice";

/**
 * Abre o menu de contexto da linha a partir do botão «⋯» visível em toque:
 * sintetiza o mesmo evento `contextmenu` (nas coordenadas do botão) que o
 * Radix ContextMenu já usa em right-click / long-press, sem duplicar menus.
 */
function openRowActionsMenu(event: ReactMouseEvent<HTMLButtonElement>) {
  event.stopPropagation();
  const row = event.currentTarget.closest<HTMLElement>(".sidebar-chat-row");
  if (!row) return;
  const rect = event.currentTarget.getBoundingClientRect();
  row.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: Math.min(window.innerWidth - 12, rect.right - 4),
      clientY: rect.bottom - 4,
    }),
  );
}

function RowMoreButton({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={t("sidebar.row.actionsAria", { title })}
      aria-haspopup="menu"
      onClick={openRowActionsMenu}
      className={cn(
        "sidebar-chat-row-action sidebar-row-more focus-aura shrink-0 items-center justify-center rounded-full text-sidebar-ink-muted transition-colors hover:bg-white/[0.07] hover:text-sidebar-ink",
        className,
      )}
    >
      <MoreHorizontal className="size-4" strokeWidth={2} aria-hidden />
    </button>
  );
}

/** Plataforma atual: define o modificador mostrado no atalho de pesquisa. */
const IS_MAC =
  typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.platform);

type GroupLabel = Conversation["groupLabel"] | "Older" | "Archived";

const GROUP_LABEL_KEY: Record<GroupLabel, TranslationKey> = {
  Today: "sidebar.group.Today",
  Yesterday: "sidebar.group.Yesterday",
  Earlier: "sidebar.group.Earlier",
  Older: "sidebar.group.older",
  Archived: "sidebar.group.archived",
};

/** Kitchen Sink: exactamente 4 vistas, ícones Lucide (Calendar, não Clock). */
const NAV: {
  id: InboxView;
  label: "sidebar.nav.inbox" | "sidebar.nav.people" | "sidebar.nav.scheduled" | "sidebar.nav.archive";
  icon: typeof Inbox;
}[] = [
  { id: "inbox", label: "sidebar.nav.inbox", icon: Inbox },
  { id: "people", label: "sidebar.nav.people", icon: Users },
  { id: "scheduled", label: "sidebar.nav.scheduled", icon: Calendar },
  { id: "archive", label: "sidebar.nav.archive", icon: Archive },
];

type SidebarReceiptView = SidebarReceipt & {
  liveEvent?: MessageLiveEvent;
  mountSeq: number;
  reduceMotion: boolean;
};

/** Linha de preview da sidebar: checks da última mensagem enviada (mirroring
 *  o meta do chat) antes do texto, preservando o truncamento e a badge. */
function PreviewLine({
  text,
  receipt,
  badge,
}: {
  text: string;
  receipt?: SidebarReceiptView;
  badge?: ReactNode;
}) {
  return (
    <span className="mt-[5px] flex items-center gap-2">
      <span className="flex min-w-0 flex-1 items-center gap-1">
        {receipt && (
          <ReceiptGlyph
            messageKey={receipt.messageKey}
            status={receipt.status}
            liveEvent={receipt.liveEvent}
            mountSeq={receipt.mountSeq}
            reduceMotion={receipt.reduceMotion}
            size="sm"
            className="shrink-0 text-sidebar-ink-muted"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-[10.5px] font-normal leading-[1.3] text-sidebar-ink-muted">
          {text}
        </span>
      </span>
      {badge}
    </span>
  );
}

function ConversationRow({
  conversation,
  active,
  onPick,
  timeLabel,
  muted = false,
  receipt,
  className,
  ...rest
}: {
  conversation: Conversation;
  active: boolean;
  onPick: () => void;
  /** Substitui o timestamp da última mensagem (vista Agendadas). */
  timeLabel?: string;
  /** Indicador de conversa silenciada (suprimido no Arquivo). */
  muted?: boolean;
  /** Recibo da última mensagem visível, quando enviada pelo utilizador. */
  receipt?: SidebarReceiptView;
} & Omit<ComponentProps<"div">, "children">) {
  const { t } = useI18n();
  return (
    <div
      // Reenvia as props do Radix `ContextMenu.Trigger asChild`: sem isto, o
      // `onContextMenu` e `data-state` não chegam ao DOM e o botão direito
      // não abre o menu. O `aria-label` do trigger fica no contentor (não no
      // botão principal, que deve anunciar o título da conversa).
      {...rest}
      className={cn(
        "sidebar-chat-row group/row relative flex min-h-[52px] w-full items-center rounded-[16px] py-1.5 px-2.5 text-left transition-[background-color,color,box-shadow] duration-250 ease-out",
        active
          ? ""
          : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0),inset_0_1px_0_rgba(255,255,255,0)] hover:bg-white/[0.05]",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "aurora-bar absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-[2px] transition-[opacity,transform] duration-250 ease-out",
          active ? "scale-y-100 opacity-100" : "scale-y-50 opacity-0",
        )}
      />
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        aria-label={conversation.title}
        title={conversation.title}
        onClick={onPick}
        className="focus-aura group flex min-w-0 flex-1 items-center gap-2.5 rounded-[12px] text-left"
      >
        <ConversationAvatar conversation={conversation} ringClassName="border-sidebar" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "sidebar-chat-title min-w-0 flex-1 truncate text-[12px] font-semibold leading-[1.5] transition-colors duration-250",
                active ? "text-sidebar-ink" : "text-sidebar-ink",
              )}
            >
              <PhoneText value={conversation.title} />
            </span>
            {/* O espaço do ícone de silenciado (12px + 4px) fica sempre
                reservado à esquerda do timestamp, mesmo quando o ícone está
                invisível. Assim, alternar `muted` só muda a opacidade: nem o
                título, nem o timestamp, nem o preview mudam de tamanho ou
                posição, e a linha base do grupo continua a ser a do timestamp. */}
            <span className="relative flex shrink-0 items-center pl-4">
              <BellOff
                className={cn(
                  "absolute left-0 top-1/2 size-3 -translate-y-1/2 text-sidebar-ink-muted transition-opacity duration-250 ease-out motion-reduce:transition-none",
                  muted ? "opacity-100" : "opacity-0",
                )}
                aria-hidden
              />
              {muted && <span className="sr-only">{t("sidebar.menu.mute")}</span>}
              <span className="font-mono text-[8.8px] font-medium leading-none text-sidebar-ink-muted">
                {timeLabel ?? conversation.lastAtLabel}
              </span>
            </span>
          </span>
          <PreviewLine
            text={conversation.lastPreview}
            receipt={receipt}
            badge={
              conversation.unread > 0 && (
                <Badge
                  variant="count"
                  className="h-5 w-7 shrink-0 rounded-[9px] px-0 font-mono text-[9.2px] font-bold"
                >
                  {conversation.unread > 99 ? "99+" : conversation.unread}
                </Badge>
              )
            }
          />
        </span>
      </button>
      <RowMoreButton title={conversation.title} />
    </div>
  );
}

/**
 * Linha de uma pessoa (conversas DM ligadas manualmente): mesmo ritmo e
 * estados da linha de conversa, com o avatar da pessoa + badges das
 * plataformas ligadas, não-lidas agregadas e preview/hora do membro mais
 * recente representado nesta vista.
 */
function PersonRow({
  row,
  active,
  onPick,
  timeLabel,
  muted = false,
  receipt,
  className,
  ...rest
}: {
  row: SidebarPersonRow;
  active: boolean;
  onPick: () => void;
  timeLabel?: string;
  muted?: boolean;
  receipt?: SidebarReceiptView;
} & Omit<ComponentProps<"div">, "children">) {
  const { t } = useI18n();
  const long = row.unread > 99;
  return (
    <div
      {...rest}
      className={cn(
        "sidebar-chat-row group/row relative flex min-h-[52px] w-full items-center rounded-[16px] py-1.5 px-2.5 text-left transition-[background-color,color,box-shadow] duration-250 ease-out",
        active
          ? ""
          : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0),inset_0_1px_0_rgba(255,255,255,0)] hover:bg-white/[0.05]",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "aurora-bar absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-[2px] transition-[opacity,transform] duration-250 ease-out",
          active ? "scale-y-100 opacity-100" : "scale-y-50 opacity-0",
        )}
      />
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        aria-label={row.name}
        title={row.name}
        onClick={onPick}
        className="focus-aura group flex min-w-0 flex-1 items-center gap-2.5 rounded-[12px] text-left"
      >
        <PersonAvatar
          avatar={row.avatar}
          platforms={row.platforms}
          size="row"
          maxBadges={1}
          ringClassName="border-sidebar"
        />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "sidebar-chat-title min-w-0 flex-1 truncate text-[12px] font-semibold leading-[1.5] transition-colors duration-250",
                active ? "text-sidebar-ink" : "text-sidebar-ink",
              )}
            >
              {row.name}
            </span>
            <span className="relative flex shrink-0 items-center pl-4">
              <BellOff
                className={cn(
                  "absolute left-0 top-1/2 size-3 -translate-y-1/2 text-sidebar-ink-muted transition-opacity duration-250 ease-out motion-reduce:transition-none",
                  muted ? "opacity-100" : "opacity-0",
                )}
                aria-hidden
              />
              {muted && <span className="sr-only">{t("sidebar.menu.mute")}</span>}
              <span className="font-mono text-[8.8px] font-medium leading-none text-sidebar-ink-muted">
                {timeLabel ?? row.primary.lastAtLabel}
              </span>
            </span>
          </span>
          <PreviewLine
            text={row.primary.lastPreview}
            receipt={receipt}
            badge={
              row.unread > 0 && (
                <Badge
                  variant="count"
                  className={cn(
                    "h-5 shrink-0 rounded-[9px] px-0 font-mono text-[9.2px] font-bold",
                    long ? "w-auto min-w-7 px-1" : "w-7",
                  )}
                >
                  {long ? "99+" : row.unread}
                </Badge>
              )
            }
          />
        </span>
      </button>
      <RowMoreButton title={row.name} />
    </div>
  );
}

/**
 * Linha de uma comunidade (grupo-pai do provider com vários subgrupos):
 * mosaico dos avatars dos grupos, nome da comunidade, preview prefixado com
 * o grupo de origem e não-lidas agregadas. O chevron (e o hover em ponteiros
 * finos) abre um painel com TODOS os grupos da comunidade; clicar na linha
 * abre o grupo-alvo (não-lida mais recente, ou o mais recente).
 */
function SpaceRow({
  row,
  active,
  activeId,
  onPick,
  onPickGroup,
  timeLabel,
  muted = false,
  receipt,
  className,
  onPointerEnter: restEnter,
  onPointerLeave: restLeave,
  ...rest
}: {
  row: SidebarSpaceRow;
  active: boolean;
  /** Conversa aberta neste momento (para marcar o grupo ativo no painel). */
  activeId?: string | null;
  onPick: () => void;
  onPickGroup: (c: Conversation) => void;
  timeLabel?: string;
  muted?: boolean;
  receipt?: SidebarReceiptView;
} & Omit<ComponentProps<"div">, "children">) {
  const { t } = useI18n();
  const long = row.unread > 99;
  const [panelOpen, setPanelOpen] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Em ecrãs estreitos (drawer mobile) o painel abre por baixo do botão:
  // com `side="right"` num viewport de 320-390px o Radix faz flip para a
  // esquerda e o painel fica cortado fora do ecrã. Em baixo, o shift do
  // Radix corrige o eixo horizontal e mantém-no 100% visível.
  const [narrowViewport, setNarrowViewport] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setNarrowViewport(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const clearTimers = () => {
    timers.current.forEach((timer) => clearTimeout(timer));
    timers.current = [];
  };
  useEffect(() => () => clearTimers(), []);
  const scheduleOpen = () => {
    clearTimers();
    if (typeof window !== "undefined" && !window.matchMedia("(pointer: fine)").matches) return;
    timers.current.push(setTimeout(() => setPanelOpen(true), 350));
  };
  const scheduleClose = () => {
    clearTimers();
    timers.current.push(setTimeout(() => setPanelOpen(false), 250));
  };

  const groups = sortSpaceGroups(row.allMembers);
  const preview = `${row.primary.title} · ${row.primary.lastPreview}`;
  const groupsLabel = t("sidebar.space.groupsAria", { name: row.name });

  return (
    <div
      {...rest}
      onPointerEnter={(e) => {
        scheduleOpen();
        restEnter?.(e);
      }}
      onPointerLeave={(e) => {
        scheduleClose();
        restLeave?.(e);
      }}
      className={cn(
        "sidebar-chat-row group/row relative flex min-h-[52px] w-full items-center rounded-[16px] py-1.5 px-2.5 text-left transition-[background-color,color,box-shadow] duration-250 ease-out",
        active
          ? ""
          : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0),inset_0_1px_0_rgba(255,255,255,0)] hover:bg-white/[0.05]",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "aurora-bar absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-[2px] transition-[opacity,transform] duration-250 ease-out",
          active ? "scale-y-100 opacity-100" : "scale-y-50 opacity-0",
        )}
      />
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        aria-label={row.name}
        onClick={onPick}
        className="focus-aura group flex min-w-0 flex-1 items-center gap-2.5 rounded-[12px] text-left"
      >
        <SpaceMosaicAvatar
          groups={row.allMembers}
          space={row.ref}
          size="row"
          ringClassName="border-sidebar"
        />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "sidebar-chat-title min-w-0 flex-1 truncate text-[12px] font-semibold leading-[1.5] transition-colors duration-250",
                active ? "text-sidebar-ink" : "text-sidebar-ink",
              )}
            >
              {row.name}
            </span>
            <span className="relative flex shrink-0 items-center pl-4">
              <BellOff
                className={cn(
                  "absolute left-0 top-1/2 size-3 -translate-y-1/2 text-sidebar-ink-muted transition-opacity duration-250 ease-out motion-reduce:transition-none",
                  muted ? "opacity-100" : "opacity-0",
                )}
                aria-hidden
              />
              {muted && <span className="sr-only">{t("sidebar.menu.mute")}</span>}
              <span className="font-mono text-[8.8px] font-medium leading-none text-sidebar-ink-muted">
                {timeLabel ?? row.primary.lastAtLabel}
              </span>
            </span>
          </span>
          <PreviewLine
            text={preview}
            receipt={receipt}
            badge={
              row.unread > 0 && (
                <Badge
                  variant="count"
                  className={cn(
                    "h-5 shrink-0 rounded-[9px] px-0 font-mono text-[9.2px] font-bold",
                    long ? "w-auto min-w-7 px-1" : "w-7",
                  )}
                >
                  {long ? "99+" : row.unread}
                </Badge>
              )
            }
          />
        </span>
      </button>
      <RowMoreButton title={row.name} />
      <Popover.Root open={panelOpen} onOpenChange={setPanelOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={groupsLabel}
            aria-expanded={panelOpen}
            onClick={(e) => {
              e.stopPropagation();
              clearTimers();
              setPanelOpen((v) => !v);
            }}
            onFocus={(e) => {
              // Teclado (Tab) abre o painel; o foco de rato não pode abrir
              // antes do clique, senão o toggle do clique fechava-o logo.
              if (e.currentTarget.matches(":focus-visible")) setPanelOpen(true);
            }}
            className="sidebar-chat-row-action focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sidebar-ink-muted transition-colors hover:bg-white/[0.07] hover:text-sidebar-ink"
          >
            <ChevronRight
              className={cn("size-3.5 transition-transform duration-200", panelOpen && "rotate-90")}
              strokeWidth={2}
              aria-hidden
            />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side={narrowViewport ? "bottom" : "right"}
            align="start"
            sideOffset={10}
            collisionPadding={12}
            sticky="always"
            aria-label={t("chat.space.groupsTitle")}
            onPointerEnter={clearTimers}
            onPointerLeave={scheduleClose}
            onOpenAutoFocus={(e) => e.preventDefault()}
            className="sidebar-popover dropdown-popover z-[95] w-[min(300px,calc(100vw-24px))] max-w-[calc(100vw-24px)] rounded-[16px] border border-sidebar-line bg-sidebar p-2 text-sidebar-ink outline-none"
          >
            <SpaceGroupsPanel
              variant="popover"
              spaceName={row.name}
              space={row.ref}
              allGroups={row.allMembers}
              groups={groups}
              activeId={activeId}
              onSelectGroup={onPickGroup}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

/** Seleção única: «Todos», «Não lidos» ou um provedor (nunca dois eixos ao mesmo tempo). */
type FilterChoice =
  | { kind: "all" }
  | { kind: "unread" }
  | { kind: "provider"; platformId: string };

export function Sidebar({ onCloseMobile }: { onCloseMobile?: () => void }) {
  const { t, language } = useI18n();
  const now = useNow();
  const name = useProfileStore((s) => s.name);
  const accounts = useAppStore((s) => s.accounts);
  const authByAccount = useAppStore((s) => s.authByAccount);
  const syncErrorByAccount = useAppStore((s) => s.syncErrorByAccount);
  const conversations = useAppStore((s) => s.conversations);
  const scheduledMessages = useAppStore((s) => s.scheduledMessages);
  const selectedId = useAppStore((s) => s.selectedId);
  const view = useAppStore((s) => s.view);
  const query = useAppStore((s) => s.query);
  const settingsOpen = useAppStore((s) => s.extensionsOpen);
  const mutedConversationIds = useAppStore((s) => s.mutedConversationIds);
  const hiddenConversationIds = useAppStore((s) => s.hiddenConversationIds);
  const conversationArchiveOverrides = useAppStore((s) => s.conversationArchiveOverrides);
  const people = useAppStore((s) => s.people);
  const unreadConversationIds = useAppStore((s) => s.unreadConversationIds);
  const messages = useAppStore((s) => s.messages);
  const hiddenMessageIds = useAppStore((s) => s.hiddenMessageIds);
  const liveEvents = useAppStore((s) => s.liveEvents);
  /** Último grupo aberto por comunidade; clicar na linha reabre-o. */
  const lastSpaceGroupBySpace = useAppStore((s) => s.lastSpaceGroupBySpace);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const closeConversation = useAppStore((s) => s.closeConversation);
  const setView = useAppStore((s) => s.setView);
  const setQuery = useAppStore((s) => s.setQuery);
  const setSettingsOpen = useAppStore((s) => s.setExtensionsOpen);
  const setConversationUnread = useAppStore((s) => s.setConversationUnread);
  const setConversationArchived = useAppStore((s) => s.setConversationArchived);
  const setPersonArchived = useAppStore((s) => s.setPersonArchived);
  const setConversationMuted = useAppStore((s) => s.setConversationMuted);
  const hideConversation = useAppStore((s) => s.hideConversation);
  const unhideConversation = useAppStore((s) => s.unhideConversation);
  const requestContactInfo = useAppStore((s) => s.requestContactInfo);

  const [showNewList, setShowNewList] = useState(false);
  const [newListQuery, setNewListQuery] = useState("");
  const [filterChoice, setFilterChoice] = useState<FilterChoice>({ kind: "all" });
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fluidId = `nav-fluid-${useId().replace(/:/g, "")}`;
  const reduceMotion = useReducedMotion() ?? false;
  const mountSeqRef = useRef(useAppStore.getState().liveSeq ?? 0);

  // Conversas efetivas: exclui as removidas localmente e aplica os overrides
  // do utilizador (arquivo / não lidas) antes de passar ao helper puro.
  const effectiveConversations = useMemo(
    () =>
      conversations
        .filter((c) => !hiddenConversationIds.includes(c.id))
        .map((c) => ({
          ...c,
          archived: conversationArchiveOverrides[c.id] ?? c.archived,
          unread: unreadConversationIds.includes(c.id) && c.unread === 0 ? 1 : c.unread,
        })),
    [conversations, hiddenConversationIds, conversationArchiveOverrides, unreadConversationIds],
  );

  // Recibo da última mensagem enviada pelo utilizador, quando carregada,
  // para os checks da sidebar acompanharem os do chat.
  const receiptByConversation = useMemo(() => {
    const map = new Map<string, SidebarReceipt>();
    for (const conversation of effectiveConversations) {
      const receipt = conversationLastReceipt(
        messages[conversation.id],
        conversation,
        hiddenMessageIds?.[conversation.id],
      );
      if (receipt) map.set(conversation.id, receipt);
    }
    return map;
  }, [effectiveConversations, messages, hiddenMessageIds]);

  const receiptViewFor = (conversationId: string): SidebarReceiptView | undefined => {
    const receipt = receiptByConversation.get(conversationId);
    if (!receipt) return undefined;
    const event = liveEvents[receipt.messageKey];
    return {
      ...receipt,
      liveEvent: event?.conversationId === conversationId ? event : undefined,
      mountSeq: mountSeqRef.current,
      reduceMotion,
    };
  };

  // Próximo envio agendado por conversa (para filtrar, contar e mostrar a hora).
  const scheduledByConversation = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of scheduledMessages) {
      const current = map.get(entry.conversationId);
      if (current === undefined || entry.sendAt < current) {
        map.set(entry.conversationId, entry.sendAt);
      }
    }
    return map;
  }, [scheduledMessages]);

  // Contagens da navegação e do filtro pelos helpers puros (linhas da
  // sidebar: pessoa = 1, conversas soltas = 1 cada).
  const counts = useMemo(
    () => selectSidebarCounts({ conversations: effectiveConversations, people, scheduledMessages }),
    [effectiveConversations, people, scheduledMessages],
  );

  const filterCounts = useMemo(
    () =>
      selectSidebarFilterCounts({
        conversations: effectiveConversations,
        people,
        now,
        selectedId,
      }),
    [effectiveConversations, people, now, selectedId],
  );

  const filter: ConversationFilter = filterChoice.kind === "unread" ? "unread" : "all";
  const providerId = filterChoice.kind === "provider" ? filterChoice.platformId : null;
  const filterValue =
    filterChoice.kind === "provider" ? `provider:${filterChoice.platformId}` : filterChoice.kind;

  const filterTriggerLabel =
    filterChoice.kind === "provider"
      ? (PLATFORMS[filterChoice.platformId]?.name ??
        effectiveConversations.find((c) => c.platformId === filterChoice.platformId)
          ?.platformName ??
        filterChoice.platformId)
      : t(filterChoice.kind === "unread" ? "sidebar.filter.unread" : "sidebar.filter.all");

  const { groups: grouped } = useMemo(
    () =>
      selectSidebarRows({
        conversations: effectiveConversations,
        people,
        view,
        query,
        filter,
        providerId,
        scheduledIds: new Set(scheduledByConversation.keys()),
        scheduledByConversation,
        mutedIds: mutedConversationIds,
        now,
        selectedId,
      }),
    [
      effectiveConversations,
      people,
      view,
      query,
      filter,
      providerId,
      scheduledByConversation,
      mutedConversationIds,
      now,
      selectedId,
    ],
  );

  // Indicador deslizante da linha selecionada (igual ao da navegação):
  // mede a linha ativa depois do commit e move a pill com transform. Ao
  // trocar de vista/pesquisa/filtro não desliza entre listas — salta para a
  // posição certa sem transição.
  const listRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<HTMLSpanElement>(null);
  const selectionListKeyRef = useRef<string | null>(null);
  const selectionPlacedRef = useRef(false);
  const listKey = `${view}\0${query}\0${filterValue}`;

  useLayoutEffect(() => {
    const measure = () => {
      const el = selectionRef.current;
      if (!el) return;
      const keyChanged = selectionListKeyRef.current !== listKey;
      selectionListKeyRef.current = listKey;
      const activeButton = listRef.current?.querySelector<HTMLElement>('button[aria-current="true"]');
      const rowEl = activeButton?.closest<HTMLElement>(".sidebar-chat-row");
      if (!rowEl) {
        // Desseleção: desvanece no lugar em vez de saltar.
        el.style.opacity = "0";
        return;
      }
      const snap = keyChanged || !selectionPlacedRef.current;
      if (snap) el.style.transition = "none";
      el.style.height = `${rowEl.offsetHeight}px`;
      el.style.transform = `translateY(${rowEl.offsetTop}px)`;
      el.style.opacity = "1";
      if (snap) {
        void el.offsetHeight;
        el.style.transition = "";
        selectionPlacedRef.current = true;
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [selectedId, grouped, listKey]);

  // Lista completa do menu «Nova mensagem»: todas as conversas (incluindo as
  // arquivadas), por atividade decrescente, filtrável por título/plataforma.
  const newMessageList = useMemo(() => {
    const q = newListQuery.trim().toLowerCase();
    const seen = new Set<string>();
    return [...effectiveConversations]
      .sort((a, b) => b.sortKey - a.sortKey)
      .filter((c) => {
        if (seen.has(c.id)) return false;
        seen.add(c.id);
        if (!q) return true;
        return `${c.title} ${c.platformName}`.toLowerCase().includes(q);
      });
  }, [effectiveConversations, newListQuery]);

  // Limpa a pesquisa do menu «Nova mensagem» ao fechá-lo.
  useEffect(() => {
    if (!showNewList) setNewListQuery("");
  }, [showNewList]);

  // Fecha o menu de filtro quando a lista muda de vista, pesquisa ou filtro.
  useEffect(() => {
    setFilterMenuOpen(false);
  }, [view, query, filterChoice]);

  // Atalhos: ⌘K/⌃K foca a pesquisa; N abre/fecha o menu de nova mensagem
  // quando o foco não está num campo de texto (e a sidebar está visível).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const root = rootRef.current;
      if (!root || root.getClientRects().length === 0 || settingsOpen) return;
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && !event.altKey && key === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key === "Escape") {
        setShowNewList(false);
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (key === "n" && !event.repeat) {
        event.preventDefault();
        // Dispara o próprio botão "New message" (mesma via do clique).
        ctaRef.current?.querySelector<HTMLButtonElement>("button")?.click();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen]);

  // Fecha o menu de nova mensagem ao clicar fora dele.
  useEffect(() => {
    if (!showNewList) return;
    function onPointerDown(event: PointerEvent) {
      if (ctaRef.current && !ctaRef.current.contains(event.target as Node)) {
        setShowNewList(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [showNewList]);

  function pick(c: Conversation, toggle = false) {
    // Clicar na conversa já aberta na lista fecha-a; o menu de nova mensagem
    // apenas abre/abre de novo a conversa escolhida.
    if (toggle && selectedId === c.id) closeConversation();
    else selectConversation(c.id);
    setShowNewList(false);
    onCloseMobile?.();
  }

  /** Conversa a abrir ao clicar numa linha de comunidade: o último grupo
   *  aberto nessa comunidade (se ainda existir) em vez do palpite previsível. */
  function spaceOpenTarget(row: SidebarSpaceRow): Conversation {
    const lastId = lastSpaceGroupBySpace[row.spaceId];
    return row.allMembers.find((m) => m.id === lastId) ?? row.openTarget;
  }

  /** Clique numa linha da sidebar: pessoa → conversa a abrir (não-lida mais
   *  recente, ou a mais recente); comunidade → último grupo aberto; se já
   *  estiver aberta, fecha. */
  function pickRow(row: SidebarRow) {
    if (row.kind === "person" || row.kind === "space") {
      const isActive = row.allMembers.some((m) => m.id === selectedId);
      if (isActive) closeConversation();
      else selectConversation(row.kind === "space" ? spaceOpenTarget(row).id : row.openTarget.id);
    } else if (selectedId === row.conversation.id) {
      closeConversation();
    } else {
      selectConversation(row.conversation.id);
    }
    setShowNewList(false);
    onCloseMobile?.();
  }

  function findPersonRow(personId: string): SidebarPersonRow | null {
    for (const items of Object.values(grouped)) {
      for (const row of items) {
        if (row.kind === "person" && row.personId === personId) return row;
      }
    }
    return null;
  }

  function handlePersonArchive(personId: string, archived: boolean) {
    setPersonArchived(personId, archived);
    toast(archived ? t("people.toastArchived") : t("people.toastUnarchived"), {
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          setPersonArchived(personId, !archived);
        },
      },
    });
  }

  function handlePersonUnread(personId: string, unread: boolean) {
    const person = people.find((p) => p.id === personId);
    if (!person) return;
    if (!unread) {
      // «Marcar como lida» numa pessoa: todas as conversas ligadas.
      for (const cid of person.conversationIds) setConversationUnread(cid, false);
      return;
    }
    // «Marcar como não lida»: a mensagem mais recente da pessoa.
    const row = findPersonRow(personId);
    if (row) setConversationUnread(row.primary.id, true);
  }

  function handlePersonMute(personId: string, muted: boolean) {
    const person = people.find((p) => p.id === personId);
    if (!person) return;
    for (const cid of person.conversationIds) setConversationMuted(cid, muted);
  }

  function handlePersonInfo(personId: string) {
    const row = findPersonRow(personId);
    if (!row) return;
    selectConversation(row.openTarget.id);
    requestContactInfo(row.openTarget.id);
    onCloseMobile?.();
  }

  function handlePersonRemove(personId: string) {
    const person = people.find((p) => p.id === personId);
    if (!person) return;
    const ids = [...person.conversationIds];
    for (const cid of ids) hideConversation(cid);
    toast(t("sidebar.toast.removedPerson"), {
      description: t("sidebar.toast.removedDesc"),
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          for (const cid of ids) unhideConversation(cid);
        },
      },
    });
  }

  function findSpaceRow(spaceId: string): SidebarSpaceRow | null {
    for (const items of Object.values(grouped)) {
      for (const row of items) {
        if (row.kind === "space" && row.spaceId === spaceId) return row;
      }
    }
    return null;
  }

  function handleSpaceArchive(spaceId: string, archived: boolean) {
    const row = findSpaceRow(spaceId);
    if (!row) return;
    const ids = row.allMembers.map((m) => m.id);
    for (const cid of ids) setConversationArchived(cid, archived);
    toast(archived ? t("sidebar.toast.archived") : t("sidebar.toast.unarchived"), {
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          for (const cid of ids) setConversationArchived(cid, !archived);
        },
      },
    });
  }

  function handleSpaceUnread(spaceId: string, unread: boolean) {
    const row = findSpaceRow(spaceId);
    if (!row) return;
    if (!unread) {
      for (const m of row.allMembers) setConversationUnread(m.id, false);
      return;
    }
    setConversationUnread(row.primary.id, true);
  }

  function handleSpaceMute(spaceId: string, muted: boolean) {
    const row = findSpaceRow(spaceId);
    if (!row) return;
    for (const m of row.allMembers) setConversationMuted(m.id, muted);
  }

  function handleSpaceInfo(spaceId: string) {
    const row = findSpaceRow(spaceId);
    if (!row) return;
    const targetId = spaceOpenTarget(row).id;
    selectConversation(targetId);
    requestContactInfo(targetId);
    onCloseMobile?.();
  }

  function handleSpaceRemove(spaceId: string) {
    const row = findSpaceRow(spaceId);
    if (!row) return;
    const ids = row.allMembers.map((m) => m.id);
    for (const cid of ids) hideConversation(cid);
    toast(t("sidebar.toast.removedSpace"), {
      description: t("sidebar.toast.removedDesc"),
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          for (const cid of ids) unhideConversation(cid);
        },
      },
    });
  }

  function handleArchive(id: string, archived: boolean) {
    setConversationArchived(id, archived);
    toast(archived ? t("sidebar.toast.archived") : t("sidebar.toast.unarchived"), {
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          setConversationArchived(id, !archived);
        },
      },
    });
  }

  function handleInfo(id: string) {
    selectConversation(id);
    requestContactInfo(id);
    onCloseMobile?.();
  }

  function handleRemove(id: string) {
    hideConversation(id);
    toast(t("sidebar.toast.removed"), {
      description: t("sidebar.toast.removedDesc"),
      action: {
        label: t("sidebar.toast.undo"),
        onClick: (e) => {
          e.preventDefault();
          unhideConversation(id);
        },
      },
    });
  }

  function handleFilterChange(value: string) {
    if (value === "all" || value === "unread") setFilterChoice({ kind: value });
    else if (value.startsWith("provider:")) {
      setFilterChoice({ kind: "provider", platformId: value.slice("provider:".length) });
    }
  }

  const menuLabels: ConversationMenuLabels = {
    markUnread: t("sidebar.menu.markUnread"),
    markRead: t("sidebar.menu.markRead"),
    mute: t("sidebar.menu.mute"),
    unmute: t("sidebar.menu.unmute"),
    archive: t("sidebar.menu.archive"),
    unarchive: t("sidebar.menu.unarchive"),
    info: t("sidebar.menu.info"),
    remove: t("sidebar.menu.remove"),
    removeConfirm: t("sidebar.menu.removeConfirm"),
    targetAria: (title: string) => t("sidebar.menu.targetAria", { title }),
  };

  // Menu de contexto das linhas de pessoa: arquivar/desarquivar e remover são
  // ao nível da pessoa; as restantes ações seguem o mesmo rótulo das conversas.
  const personMenuLabels: ConversationMenuLabels = {
    ...menuLabels,
    archive: t("sidebar.menu.archivePerson"),
    unarchive: t("sidebar.menu.unarchivePerson"),
    remove: t("sidebar.menu.removePerson"),
  };

  // Menu de contexto das linhas de comunidade: arquivar/desarquivar e remover
  // são ao nível da comunidade (todos os grupos); as restantes ações seguem
  // o mesmo rótulo das conversas.
  const spaceMenuLabels: ConversationMenuLabels = {
    ...menuLabels,
    archive: t("sidebar.menu.archiveSpace"),
    unarchive: t("sidebar.menu.unarchiveSpace"),
    remove: t("sidebar.menu.removeSpace"),
  };

  const emptyMessage = query.trim()
    ? t("sidebar.emptyQuery")
    : view === "scheduled"
      ? t("sidebar.emptyScheduled")
      : view === "archive"
        ? t("sidebar.emptyArchive")
        : view === "people"
          ? t("sidebar.emptyPeople")
          : view === "inbox" && effectiveConversations.some((c) => !c.archived)
            ? t("sidebar.emptyInboxRecent")
            : t("sidebar.emptyDefault");
  const linkedAccounts = accounts.filter(
    (a) => a.connected || authByAccount[a.id]?.state === "logged_in",
  ).length;
  // Contas com falha de sync conhecida: o aviso fica acima da lista (mesmo
  // com a lista vazia), para uma falha nunca parecer «zero conversas».
  const accountsWithSyncError = accounts.filter((a) => syncErrorByAccount[a.id]);
  const accountMeta =
    linkedAccounts === 0
      ? t("sidebar.noAccounts")
      : linkedAccounts === 1
        ? t("sidebar.oneAccount")
        : t("sidebar.nAccounts", { count: linkedAccounts });

  return (
    <aside
      ref={rootRef}
      className="strawberry-sidebar flex h-full w-[288px] shrink-0 flex-col bg-sidebar px-3 pb-3 pt-4 text-sidebar-ink"
      aria-label={t("sidebar.label")}
    >
      <style>{`
/* Seleção com geometria estável: nunca animar largura ou tipografia. */
.strawberry-sidebar .sidebar-chat-row {
  isolation: isolate;
  min-width: 0;
  transition: background-color 220ms ease, box-shadow 220ms ease;
}
.strawberry-sidebar .sidebar-chat-row::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  border-radius: inherit;
  background: linear-gradient(110deg, color-mix(in srgb, var(--accent-berry, #df648e) 12%, transparent), color-mix(in srgb, var(--accent-rose, #f29cad) 4%, transparent));
  opacity: 0;
  transition: opacity 240ms ease;
}
.strawberry-sidebar .sidebar-chat-row:has(button[aria-current="true"])::before {
  opacity: 1;
}
.strawberry-sidebar .sidebar-chat-row > .aurora-bar {
  display: none;
}
/* Indicador único de seleção das linhas, igual ao da navegação (Inbox):
   a mesma pill raised e a mesma barra esquerda berry→rose (::before).
   Desliza com transform entre linhas (compositor), por isso a seleção e a
   deseleção (esvanece no lugar) não são bloqueadas pelo carregamento do
   chat; as linhas já não pintam o próprio fundo ativo. */
.strawberry-sidebar .sidebar-selection {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 52px;
  border-radius: 16px;
  background: var(--color-sidebar-raised, rgba(255,255,255,.065));
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.06), inset 0 1px 0 rgba(255,255,255,.07);
  opacity: 0;
  pointer-events: none;
  will-change: transform, opacity;
  transition: transform 280ms cubic-bezier(.22,1,.36,1), opacity 180ms ease;
}
.strawberry-sidebar .sidebar-selection::before {
  content: "";
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 20px;
  border-radius: 2px;
  background: linear-gradient(var(--accent-berry, #df648e), var(--accent-rose, #f29cad));
}
.strawberry-sidebar .sidebar-chat-row > button {
  min-width: 0;
  width: 100%;
  min-height: 40px;
}
/* O chevron dos grupos é uma ação auxiliar dentro da mesma linha; não pode
   herdar a largura total reservada ao botão principal. */
.strawberry-sidebar .sidebar-chat-row > .sidebar-chat-row-action {
  width: 2rem;
  min-height: 2rem;
}
/* «⋯» de ações da linha: só em dispositivos de toque (onde não há clique
   direito nem hover fiáveis); em desktop continua o right-click/long-press. */
.strawberry-sidebar .sidebar-chat-row > .sidebar-row-more {
  display: none;
}
@media (hover: none), (pointer: coarse) {
  .strawberry-sidebar .sidebar-chat-row > .sidebar-row-more {
    display: inline-flex;
  }
}
/* Drawer mobile: o conteúdo acompanha a largura do contentor (limitado a
   288px, deixando sempre backdrop tocável em ecrãs estreitos). */
.mobile-drawer .strawberry-sidebar {
  width: 100%;
  max-width: 288px;
  min-width: 0;
}
.strawberry-sidebar .sidebar-chat-row > button > :first-child {
  flex-shrink: 0;
}
.strawberry-sidebar .sidebar-chat-title {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.5;
  padding-block: 2px;
  /* Cor sólida: evita o recorte de letras causado pelo texto transparente
     com background-clip e mantém as reticências legíveis na seleção. */
  background: none !important;
  -webkit-background-clip: border-box !important;
  background-clip: border-box !important;
  -webkit-text-fill-color: currentColor !important;
  transition: color 200ms ease;
}
.strawberry-sidebar .sidebar-chat-row:has(button[aria-current="true"]) .sidebar-chat-title {
  color: var(--accent-rose, #f2a5bb);
}
.strawberry-sidebar .sidebar-navigation {
  position: relative;
  isolation: isolate;
}
.strawberry-sidebar .sidebar-navigation > .sidebar-nav-selection {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 38px;
  border-radius: 13px;
  background: var(--color-sidebar-raised, rgba(255,255,255,.065));
  box-shadow: inset 0 1px 0 rgba(255,255,255,.06);
  pointer-events: none;
  z-index: -1;
  transition: transform 300ms cubic-bezier(.22,1,.36,1);
}
.strawberry-sidebar .sidebar-nav-selection::before {
  content: "";
  position: absolute;
  left: 0;
  top: 9px;
  width: 3px;
  height: 20px;
  border-radius: 2px;
  background: linear-gradient(var(--accent-berry, #df648e), var(--accent-rose, #f29cad));
}
.strawberry-sidebar .sidebar-navigation > button {
  background-color: transparent !important;
  box-shadow: none !important;
  font-weight: 600;
  transition: color 200ms ease, background-color 200ms ease;
}
.strawberry-sidebar .sidebar-navigation > button:not([aria-current="page"]):hover {
  background-color: rgba(255,255,255,.04) !important;
}
.strawberry-sidebar .sidebar-navigation > button > .aurora-bar {
  display: none;
}
.strawberry-sidebar .sidebar-navigation > button > .nav-fluid-text {
  background: none !important;
  -webkit-text-fill-color: currentColor !important;
}
.strawberry-sidebar .sidebar-navigation > button[aria-current="page"] > .nav-fluid-text {
  color: var(--accent-rose, #f2a5bb);
}
.strawberry-sidebar button:focus-visible {
  outline: 2px solid var(--accent-rose, #f2a5bb);
  outline-offset: 2px;
}
.strawberry-sidebar .sidebar-chat-list {
  min-height: 0;
  overscroll-behavior-y: contain;
  scrollbar-gutter: stable;
}
@media (prefers-reduced-motion: reduce) {
  .strawberry-sidebar .sidebar-chat-row,
  .strawberry-sidebar .sidebar-chat-row::before,
  .strawberry-sidebar .sidebar-chat-row > .aurora-bar,
  .strawberry-sidebar .sidebar-selection,
  .strawberry-sidebar .sidebar-chat-title,
  .strawberry-sidebar .sidebar-nav-selection,
  .strawberry-sidebar .sidebar-navigation > button,
  .strawberry-sidebar .sidebar-navigation > button svg {
    transition: none !important;
    animation: none !important;
  }
}
`}</style>
      {/* Gradient shared by the selected nav item's icon (fluid ink).
          userSpaceOnUse na grelha 24x24 do Lucide: com objectBoundingBox
          (predefinido) cada sub-forma reiniciava o gradiente e as linhas
          horizontais/verticais (bbox com altura/largura 0 — o traço central
          do Archive, os traços do Calendar…) perdiam o stroke. */}
      <svg aria-hidden className="pointer-events-none absolute size-0 overflow-hidden" width="0" height="0">
        <defs>
          <linearGradient id={fluidId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="0">
            <stop offset="0%" style={{ stopColor: "var(--accent-berry)" }} />
            <stop offset="100%" style={{ stopColor: "var(--accent-rose)" }} />
          </linearGradient>
        </defs>
      </svg>
      {/* Brand + close (mobile drawer only; desktop sidebar is always open) */}
      <div className="flex items-start gap-2.5 px-1">
        <img src="/strawberry.svg" alt="" width={28} height={28} className="mt-0.5 size-7 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-[27.5px] leading-none text-[#FBF7F4]">strawberry</span>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            autoFocus
            aria-label={t("sidebar.closeMenu")}
            className="focus-aura -mr-1 -mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-sidebar-ink-secondary transition-colors hover:bg-white/[0.06] hover:text-sidebar-ink"
          >
            <X className="size-5" strokeWidth={1.8} />
          </button>
        )}
      </div>

      {/* Primary CTA */}
      <div ref={ctaRef} className="relative mt-4">
        <Button
          variant="primary"
          aria-expanded={showNewList}
          aria-haspopup="menu"
          aria-keyshortcuts="N"
          className="h-[46px] w-full justify-between rounded-[14px] pl-4 pr-2.5 text-[14px] font-semibold"
          onClick={() => setShowNewList((v) => !v)}
        >
          <span className="inline-flex items-center gap-2 leading-none">
            <Plus className="size-[17px] text-[#2B0F18]" strokeWidth={2.4} />
            {t("sidebar.newMessage")}
          </span>
          <Keycap
            variant="ink"
            className="h-[22px] w-[26px] min-w-[26px] rounded-[8px] border-white/10 bg-deep/90 px-0 text-[10.5px] font-medium text-[#FFF8F4]"
          >
            N
          </Keycap>
        </Button>
        {showNewList && (
          <div
            role="menu"
            aria-label={t("sidebar.existingConversations")}
            className="absolute inset-x-0 top-[calc(100%+8px)] z-30 rounded-[18px] border border-white/10 bg-[#231b20] p-1.5 shadow-float"
          >
            <Input
              leading={<Search />}
              placeholder={t("sidebar.newMessageSearch")}
              aria-label={t("sidebar.newMessageSearch")}
              inputSize="sm"
              wrapperClassName="mb-1 h-9 gap-2 rounded-[12px] border-white/[0.09] px-2.5 shadow-none [&>span:first-child]:text-sidebar-ink-muted"
              className="text-[12px] font-normal text-sidebar-ink placeholder:text-sidebar-ink-muted"
              value={newListQuery}
              onChange={(e) => setNewListQuery(e.target.value)}
            />
            <div className="max-h-72 overflow-y-auto">
              <p className="px-2 pb-1.5 pt-1 text-[11px] font-semibold text-sidebar-ink-muted">
                {t("sidebar.existingConversations")}
              </p>
              {newMessageList.length === 0 ? (
                <p className="px-2 py-2 text-[11px] leading-relaxed text-sidebar-ink-muted">
                  {t("sidebar.emptyQuery")}
                </p>
              ) : (
                newMessageList.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitem"
                    onClick={() => pick(c)}
                    className="focus-aura flex w-full items-center gap-2.5 rounded-[12px] px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
                  >
                    <ConversationAvatar conversation={c} ringClassName="border-sidebar" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold leading-tight text-sidebar-ink">
                        <PhoneText value={c.title} />
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-sidebar-ink-muted">
                        {c.archived
                          ? `${c.platformName} · ${t("sidebar.group.archived")}`
                          : c.platformName}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Compact Kitchen Sink search: 38px, radius 14, 12px placeholder */}
      <Input
        inputRef={searchRef}
        leading={<Search />}
        placeholder={t("sidebar.searchPlaceholder")}
        aria-label={t("sidebar.searchLabel")}
        aria-keyshortcuts={IS_MAC ? "Meta+K" : "Control+K"}
        inputSize="sm"
        wrapperClassName="sidebar-search relative z-10 mt-3 h-[38px] gap-2 rounded-[14px] border-white/[0.09] px-3 shadow-none [&>span:first-child]:text-sidebar-ink-muted"
        className="text-[12px] font-normal text-sidebar-ink placeholder:text-sidebar-ink-muted"
        trailing={
          <Keycap
            variant="inverse"
            className="h-[18px] min-w-0 rounded-[6px] border-white/[0.07] bg-white/[0.05] px-1.5 text-[9px] font-medium tracking-[0.08em] text-sidebar-ink-muted"
          >
            {IS_MAC ? "⌘K" : "Ctrl K"}
          </Keycap>
        }
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {/* Navigation — Inbox / People / Scheduled / Archive */}
      <nav aria-label={t("sidebar.nav.inbox")} className="sidebar-navigation mt-4 flex flex-col gap-0.5">
        <span
          aria-hidden="true"
          className="sidebar-nav-selection"
          style={{ transform: `translateY(${Math.max(0, NAV.findIndex((item) => item.id === view)) * 40}px)` }}
        />
        {NAV.map(({ id, label: labelKey, icon: Icon }) => {
          const active = view === id;
          const count = counts[id];
          const showCount = count > 0;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setView(id)}
              className={cn(
                "group focus-aura relative flex h-[38px] w-full items-center gap-2.5 rounded-[13px] px-3 text-left text-[13px] transition-[background-color,color,box-shadow] duration-250 ease-out",
                active
                  ? "bg-sidebar-raised font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "font-medium text-sidebar-ink-secondary shadow-[inset_0_1px_0_rgba(255,255,255,0)] hover:bg-white/[0.05] hover:text-sidebar-ink",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "aurora-bar absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-[2px] transition-[opacity,transform] duration-250 ease-out",
                  active ? "scale-y-100 opacity-100" : "scale-y-50 opacity-0",
                )}
              />
              <span className="relative inline-flex size-[17px] shrink-0">
                <Icon
                  className={cn(
                    "size-[17px] transition-colors duration-250",
                    active ? "text-transparent" : "text-sidebar-ink-secondary group-hover:text-sidebar-ink",
                  )}
                  strokeWidth={active ? 1.8 : 2}
                  aria-hidden
                />
                <Icon
                  className={cn(
                    "pointer-events-none absolute inset-0 size-[17px] transition-opacity duration-250",
                    active ? "opacity-100" : "opacity-0",
                  )}
                  strokeWidth={1.8}
                  style={{ stroke: `url(#${fluidId})` }}
                  aria-hidden
                />
              </span>
              <span
                className={cn(
                  "nav-fluid-text min-w-0 flex-1 truncate transition-colors duration-250",
                  active ? "text-transparent" : "text-sidebar-ink-secondary group-hover:text-sidebar-ink",
                )}
              >
                {t(labelKey)}
              </span>
              {showCount && (
                <span
                  className={cn(
                    "nav-count relative inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-[10px] font-mono text-[9.5px] tabular-nums transition-colors duration-250",
                    active ? "font-semibold text-ink-on-accent" : "font-medium text-sidebar-ink-muted",
                  )}
                  data-active={active ? "true" : undefined}
                >
                  <span
                    aria-hidden
                    className="nav-count-fill aurora aurora-layered absolute inset-0 rounded-[10px]"
                  >
                    <span className="aurora-pattern">
                      <span className="aurora-veil aurora-veil-coral" />
                      <span className="aurora-veil aurora-veil-lilac" />
                      <span className="aurora-veil aurora-veil-cream" />
                      <span className="aurora-veil aurora-veil-gold" />
                      <span className="aurora-rims" />
                    </span>
                    <span className="aurora-glass" />
                    <span className="badge-berry-gloss" />
                  </span>
                  <span className="relative z-10 inline-flex items-center leading-none">{count > 99 ? "99+" : count}</span>
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Uma única linha no lugar dos pills e do título «Recentes»: filtro
          de seleção única. Escondida no Arquivo, onde todas as linhas estão
          arquivadas. */}
      {view !== "archive" && (
        <div className="mt-3 flex h-8 items-center justify-between gap-2 px-3">
          <Dropdown open={filterMenuOpen} onOpenChange={setFilterMenuOpen}>
            <DropdownTrigger asChild>
              <button
                type="button"
                className={cn(
                  "focus-aura group -ml-2 inline-flex h-8 min-w-0 items-center gap-1 rounded-sm px-2 text-[11.5px] font-medium leading-none text-sidebar-ink-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-sidebar-ink data-[state=open]:bg-sidebar-raised data-[state=open]:text-sidebar-ink",
                  filterChoice.kind !== "all" && "text-sidebar-ink",
                )}
              >
                <span className="truncate">{filterTriggerLabel}</span>
                <span className="sr-only"> · {t("sidebar.filterAria")}</span>
                <ChevronDown
                  className="size-3 shrink-0 text-sidebar-ink-muted transition-transform duration-200 group-data-[state=open]:rotate-180"
                  strokeWidth={2}
                  aria-hidden
                />
              </button>
            </DropdownTrigger>
            <DropdownContent align="start" sideOffset={6} className="min-w-[216px]">
              <DropdownRadioGroup value={filterValue} onValueChange={handleFilterChange}>
                {(
                  [
                    { value: "all", label: t("sidebar.filter.all"), count: filterCounts.all },
                    {
                      value: "unread",
                      label: t("sidebar.filter.unread"),
                      count: filterCounts.unread,
                    },
                  ] as const
                ).map(({ value, label, count }) => (
                  <DropdownRadioItem key={value} value={value}>
                    <span className="flex w-full items-center gap-2">
                      <span className="min-w-0 flex-1">{label}</span>
                      <span className="font-mono text-[10px] font-medium tabular-nums text-ink-muted">
                        {count}
                      </span>
                    </span>
                  </DropdownRadioItem>
                ))}
                {filterCounts.providers.length > 0 && (
                  <>
                    <DropdownSeparator />
                    {filterCounts.providers.map((p) => (
                      <DropdownRadioItem key={p.id} value={`provider:${p.id}`}>
                        <span className="flex w-full items-center gap-2">
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: p.color }}
                          />
                          <span className="min-w-0 flex-1 truncate">{p.name}</span>
                          <span className="font-mono text-[10px] font-medium tabular-nums text-ink-muted">
                            {p.count}
                          </span>
                        </span>
                      </DropdownRadioItem>
                    ))}
                  </>
                )}
              </DropdownRadioGroup>
            </DropdownContent>
          </Dropdown>

        </div>
      )}
      {accountsWithSyncError.map((a) => (
        <AccountSyncErrorNotice
          key={a.id}
          accountId={a.id}
          accountLabel={a.label}
          variant="sidebar"
          className="mx-1 mt-2 shrink-0"
        />
      ))}
      <div ref={listRef} className="sidebar-chat-list mt-1.5 flex-1 overflow-y-auto scrollbar-none pb-2">
        <div className="relative">
          <span ref={selectionRef} aria-hidden="true" className="sidebar-selection" />
        {Object.values(grouped).every((items) => items.length === 0) ? (
          <p className="px-3 py-4 text-[11px] leading-relaxed text-sidebar-ink-muted">
            {emptyMessage}
          </p>
        ) : (
          (Object.keys(grouped) as GroupLabel[]).map((label) =>
            grouped[label].length > 0 ? (
              <div key={label}>
                <div className="px-3 pb-1 pt-2 text-[10.5px] font-semibold leading-none text-sidebar-ink-muted">
                  {t(GROUP_LABEL_KEY[label])}
                </div>
                <div className="flex flex-col gap-0.5">
                  {grouped[label].map((row) => {
                    const rowMuted = row.muted;
                    const rowUnread = row.unread > 0;
                    const rowArchived = row.archived;
                    const timeLabel =
                      view === "scheduled" && row.nextScheduledAt !== undefined
                        ? formatScheduleCompact(row.nextScheduledAt, now, language)
                        : undefined;
                    if (row.kind === "person") {
                      return (
                        <ConversationContextMenu
                          key={row.key}
                          conversation={{ id: row.personId, title: row.name }}
                          muted={rowMuted}
                          archived={rowArchived}
                          unread={rowUnread}
                          labels={personMenuLabels}
                          onMarkUnread={handlePersonUnread}
                          onMute={handlePersonMute}
                          onArchive={handlePersonArchive}
                          onInfo={handlePersonInfo}
                          onRemove={handlePersonRemove}
                        >
                          <PersonRow
                            row={row}
                            active={row.allMembers.some((m) => m.id === selectedId)}
                            onPick={() => pickRow(row)}
                            muted={rowMuted && view !== "archive"}
                            timeLabel={timeLabel}
                            receipt={receiptViewFor(row.primary.id)}
                          />
                        </ConversationContextMenu>
                      );
                    }
                    if (row.kind === "space") {
                      return (
                        <ConversationContextMenu
                          key={row.key}
                          conversation={{ id: row.spaceId, title: row.name }}
                          muted={rowMuted}
                          archived={rowArchived}
                          unread={rowUnread}
                          labels={spaceMenuLabels}
                          onMarkUnread={handleSpaceUnread}
                          onMute={handleSpaceMute}
                          onArchive={handleSpaceArchive}
                          onInfo={handleSpaceInfo}
                          onRemove={handleSpaceRemove}
                        >
                          <SpaceRow
                            row={row}
                            active={row.allMembers.some((m) => m.id === selectedId)}
                            activeId={selectedId}
                            onPick={() => pickRow(row)}
                            onPickGroup={(c) => pick(c)}
                            muted={rowMuted && view !== "archive"}
                            timeLabel={timeLabel}
                            receipt={receiptViewFor(row.primary.id)}
                          />
                        </ConversationContextMenu>
                      );
                    }
                    const c = row.conversation;
                    return (
                      <ConversationContextMenu
                        key={row.key}
                        conversation={c}
                        muted={rowMuted}
                        archived={rowArchived}
                        unread={rowUnread}
                        labels={menuLabels}
                        onMarkUnread={(id, unread) => setConversationUnread(id, unread)}
                        onMute={(id, muted) => setConversationMuted(id, muted)}
                        onArchive={handleArchive}
                        onInfo={handleInfo}
                        onRemove={handleRemove}
                      >
                        <ConversationRow
                          conversation={c}
                          active={selectedId === c.id}
                          onPick={() => pickRow(row)}
                          muted={rowMuted && view !== "archive"}
                          timeLabel={timeLabel}
                          receipt={receiptViewFor(c.id)}
                        />
                      </ConversationContextMenu>
                    );
                  })}
                </div>
              </div>
            ) : null,
          )
        )}
        </div>
      </div>

      {/* Kitchen Sink account card — the only path into Settings */}
      <div className="mt-auto shrink-0 px-2 pt-3">
        <div className="flex min-h-[56px] items-center gap-2.5 rounded-[16px] border border-white/[0.07] bg-[#221A1E] p-3">
          <Avatar initials={nameInitials(name)} size="row" tone={SELF_AVATAR_TONE} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-semibold leading-tight text-sidebar-ink">
              {name}
            </div>
            <div className="mt-1 truncate text-[9.8px] leading-none text-sidebar-ink-muted">
              {accountMeta}
            </div>
          </div>
          {/* Centro do botão, sem desvio para dentro da sidebar: o tooltip é
              portaled e pode ultrapassar ligeiramente a borda do painel. */}
          <Tooltip
            content={t("sidebar.settings")}
            side="top"
            align="center"
            avoidCollisions={false}
          >
            <button
              type="button"
              aria-label={t("sidebar.settings")}
              data-settings-trigger
              onClick={() => {
                // Em mobile, abrir as definições fecha o drawer por baixo:
                // o modal não deve ficar sobreposto a uma sidebar aberta.
                onCloseMobile?.();
                setSettingsOpen(true);
              }}
              className="focus-aura inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-sidebar-ink-secondary transition-colors hover:bg-white/[0.07] hover:text-sidebar-ink"
            >
              <Settings className="size-[19px]" strokeWidth={1.8} aria-hidden />
            </button>
          </Tooltip>
        </div>
      </div>
    </aside>
  );
}
