import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Archive,
  Calendar,
  Inbox,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { nameInitials, useProfileStore } from "../../lib/profile";
import { PLATFORMS, type Conversation } from "../../lib/providers/types";
import { formatScheduleCompact } from "../../lib/scheduleTime";
import { useAppStore, type InboxView } from "../../lib/store";
import { useNow } from "../../lib/useNow";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Keycap } from "../ui/Keycap";
import { Tooltip } from "../ui/Tooltip";

/** Plataforma atual: define o modificador mostrado no atalho de pesquisa. */
const IS_MAC =
  typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.platform);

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

const PLATFORM_GLYPH: Record<string, string> = {
  whatsapp: "W",
  telegram: "T",
  signal: "S",
  instagram: "I",
  email: "E",
  slack: "SL",
  matrix: "M",
  strawberry: "ST",
  custom: "C",
};

/** Hex espelhado dos tokens `--platform-*` (usado só para calcular o contraste do glifo). */
const PLATFORM_HEX: Record<string, string> = {
  whatsapp: "#25D366",
  telegram: "#2AABEE",
  slack: "#E01E5A",
  instagram: "#E1306C",
  signal: "#3A76F0",
  email: "#E8A33D",
  matrix: "#0DBD8B",
  strawberry: "#FF2D55",
  custom: "#FF2D55",
};

function platformColor(id: string) {
  return PLATFORMS[id]?.color ?? "#FF2D55";
}

/** Luminância relativa (WCAG) de um hex #RRGGBB. */
function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0;
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Tinta do glifo: ink plum em fundos claros (Email dourado, WhatsApp, Matrix…), branco nos escuros. */
function platformGlyphInk(id: string) {
  const hex = PLATFORM_HEX[id] ?? "#FF2D55";
  return relativeLuminance(hex) > 0.3 ? "#2B0F18" : "#FFFFFF";
}

function platformGlyph(id: string, name: string) {
  return PLATFORM_GLYPH[id] ?? (name.slice(0, 2).toUpperCase() || "?");
}

/**
 * Avatar 32px da sidebar com o glifo da plataforma no canto inferior direito
 * (W / T / S / I / E / SL…). O glifo é decorativo: a plataforma também está
 * acessível no botão de nova mensagem e no cabeçalho da conversa.
 */
function ConversationAvatar({ conversation }: { conversation: Conversation }) {
  const glyph = platformGlyph(conversation.platformId, conversation.platformName);
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar initials={conversation.initials} size="row" tone={conversation.tone} src={conversation.avatarUrl} />
      <span
        aria-hidden
        className={cn(
          "absolute -bottom-px -right-px flex size-[14px] items-center justify-center rounded-full border-[1.6px] border-sidebar font-mono font-bold uppercase leading-none tracking-[-0.02em]",
          glyph.length > 1 ? "text-[6.2px]" : "text-[7.2px]",
        )}
        style={{
          backgroundColor: platformColor(conversation.platformId),
          color: platformGlyphInk(conversation.platformId),
        }}
      >
        {glyph}
      </span>
    </span>
  );
}

function ConversationRow({
  conversation,
  active,
  onPick,
  timeLabel,
}: {
  conversation: Conversation;
  active: boolean;
  onPick: () => void;
  /** Substitui o timestamp da última mensagem (vista Agendadas). */
  timeLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onPick}
      className={cn(
        "group focus-aura relative flex min-h-[52px] w-full items-center gap-2.5 rounded-[16px] px-2.5 py-1.5 text-left transition-[background-color,color,box-shadow] duration-250 ease-out",
        active
          ? "bg-sidebar-raised shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06),inset_0_1px_0_rgba(255,255,255,0.07)]"
          : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0),inset_0_1px_0_rgba(255,255,255,0)] hover:bg-white/[0.05]",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "aurora-bar absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-[2px] transition-[opacity,transform] duration-250 ease-out",
          active ? "scale-y-100 opacity-100" : "scale-y-50 opacity-0",
        )}
      />
      <ConversationAvatar conversation={conversation} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              "nav-fluid-text row-fluid-text min-w-0 flex-1 truncate text-[12px] font-semibold leading-[1.25] transition-colors duration-250",
              active ? "text-transparent" : "text-sidebar-ink",
            )}
          >
            {conversation.title}
          </span>
          <span className="shrink-0 font-mono text-[8.8px] font-medium leading-none text-sidebar-ink-muted">
            {timeLabel ?? conversation.lastAtLabel}
          </span>
        </span>
        <span className="mt-[5px] flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[10.5px] font-normal leading-[1.3] text-sidebar-ink-muted">
            {conversation.lastPreview}
          </span>
          {conversation.unread > 0 && (
            <Badge
              variant="count"
              className="h-5 w-7 rounded-[9px] px-0 font-mono text-[9.2px] font-bold"
            >
              {conversation.unread}
            </Badge>
          )}
        </span>
      </span>
    </button>
  );
}

export function Sidebar({
  onCloseMobile,
  onCollapse,
}: {
  onCloseMobile?: () => void;
  onCollapse?: () => void;
}) {
  const { t, language } = useI18n();
  const now = useNow();
  const name = useProfileStore((s) => s.name);
  const authByExtension = useAppStore((s) => s.authByExtension);
  const conversations = useAppStore((s) => s.conversations);
  const scheduledMessages = useAppStore((s) => s.scheduledMessages);
  const selectedId = useAppStore((s) => s.selectedId);
  const view = useAppStore((s) => s.view);
  const query = useAppStore((s) => s.query);
  const settingsOpen = useAppStore((s) => s.extensionsOpen);
  const selectConversation = useAppStore((s) => s.selectConversation);
  const closeConversation = useAppStore((s) => s.closeConversation);
  const setView = useAppStore((s) => s.setView);
  const setQuery = useAppStore((s) => s.setQuery);
  const setSettingsOpen = useAppStore((s) => s.setExtensionsOpen);

  const [showNewList, setShowNewList] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fluidId = `nav-fluid-${useId().replace(/:/g, "")}`;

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

  const counts = useMemo(() => {
    const active = conversations.filter((c) => !c.archived);
    const activeIds = new Set(active.map((c) => c.id));
    return {
      // Inbox: total de mensagens não lidas (não o nº de chats com não-lidas).
      inbox: active.reduce((sum, c) => sum + (c.unread ?? 0), 0),
      people: active.filter((c) => c.kind === "dm").length,
      // Agendadas: total de mensagens agendadas (várias por conversa contam todas).
      scheduled: scheduledMessages.filter((m) => activeIds.has(m.conversationId)).length,
      archive: conversations.filter((c) => c.archived).length,
    };
  }, [conversations, scheduledMessages]);

  const visible = useMemo(() => {
    let list = [...conversations].sort((a, b) => b.sortKey - a.sortKey);
    if (view === "archive") list = list.filter((c) => c.archived);
    else if (view === "scheduled") list = list.filter((c) => scheduledByConversation.has(c.id) && !c.archived);
    else if (view === "people") list = list.filter((c) => !c.archived && c.kind === "dm");
    else list = list.filter((c) => !c.archived);
    // platformFilter ignorado de propósito: o controlo saiu da sidebar e um
    // filtro antigo não pode esconder conversas sem o utilizador ver porquê.
    const seen = new Set<string>();
    list = list.filter((c) => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((c) => `${c.title} ${c.lastPreview}`.toLowerCase().includes(q));
    return list;
  }, [conversations, view, query, scheduledByConversation]);

  const grouped = useMemo(() => {
    const groups: Record<Conversation["groupLabel"], Conversation[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const c of visible) (groups[c.groupLabel] ?? groups.Earlier).push(c);
    return groups;
  }, [visible]);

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

  const emptyMessage = query.trim()
    ? t("sidebar.emptyQuery")
    : view === "scheduled"
      ? t("sidebar.emptyScheduled")
      : view === "archive"
        ? t("sidebar.emptyArchive")
        : view === "people"
          ? t("sidebar.emptyPeople")
          : t("sidebar.emptyDefault");
  const linkedAccounts = Object.values(authByExtension).filter((a) => a.state === "logged_in").length;
  const accountMeta =
    linkedAccounts === 0
      ? t("sidebar.noAccounts")
      : linkedAccounts === 1
        ? t("sidebar.oneAccount")
        : t("sidebar.nAccounts", { count: linkedAccounts });

  return (
    <aside
      ref={rootRef}
      className="flex h-full w-[288px] shrink-0 flex-col bg-sidebar px-3 pb-3 pt-4 text-sidebar-ink"
      aria-label={t("sidebar.label")}
    >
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
      {/* Brand + collapse (desktop) / close (mobile drawer) */}
      <div className="flex items-start gap-2.5 px-1">
        <img src="/strawberry.svg" alt="" width={28} height={28} className="mt-0.5 size-7 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-display text-[27.5px] leading-none text-[#FBF7F4]">strawberry</span>
        </div>
        {onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t("sidebar.closeMenu")}
            className="focus-aura -mr-1 -mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-sidebar-ink-secondary transition-colors hover:bg-white/[0.06] hover:text-sidebar-ink"
          >
            <X className="size-5" strokeWidth={1.8} />
          </button>
        ) : onCollapse ? (
          <Tooltip content={t("sidebar.collapse")} side="bottom" align="end">
            <button
              type="button"
              onClick={onCollapse}
              aria-label={t("sidebar.collapse")}
              data-sidebar-toggle="collapse"
              className="focus-aura -mr-1 -mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-sidebar-ink-secondary transition-colors hover:bg-white/[0.06] hover:text-sidebar-ink"
            >
              <PanelLeftClose className="size-6" strokeWidth={1.7} />
            </button>
          </Tooltip>
        ) : null}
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
            className="absolute inset-x-0 top-[calc(100%+8px)] z-30 max-h-72 overflow-y-auto rounded-[18px] border border-white/10 bg-[#231b20] p-1.5 shadow-float"
          >
            <p className="px-2 pb-1.5 pt-1 font-mono text-[8.5px] font-medium uppercase tracking-[0.14em] text-sidebar-ink-muted">
              {t("sidebar.existingConversations")}
            </p>
            {conversations
              .filter((c) => !c.archived)
              .filter((c, index, all) => all.findIndex((x) => x.id === c.id) === index)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  onClick={() => pick(c)}
                  className="focus-aura flex w-full items-center gap-2.5 rounded-[12px] px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <ConversationAvatar conversation={c} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold leading-tight text-sidebar-ink">
                      {c.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] text-sidebar-ink-muted">
                      {c.platformName}
                    </span>
                  </span>
                </button>
              ))}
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
      <nav aria-label={t("sidebar.nav.inbox")} className="mt-4 flex flex-col gap-0.5">
        {NAV.map(({ id, label: labelKey, icon: Icon }) => {
          const active = view === id;
          const count = counts[id];
          const showCount = count > 0 && id !== "archive";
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

      {/* Recent conversations */}
      <div className="mt-4 px-3 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.08em] text-sidebar-ink-muted">
        {t("sidebar.recent")}
      </div>
      <div className="mt-1.5 flex-1 overflow-y-auto scrollbar-none pb-2">
        {visible.length === 0 ? (
          <p className="px-3 py-4 text-[11px] leading-relaxed text-sidebar-ink-muted">
            {emptyMessage}
          </p>
        ) : (
          (Object.keys(grouped) as (keyof typeof grouped)[]).map((label) =>
            grouped[label].length > 0 ? (
              <div key={label}>
                <div className="px-3 pb-1 pt-2 font-mono text-[8px] font-medium uppercase leading-none tracking-[0.13em] text-sidebar-ink-muted">
                  {t(`sidebar.group.${label}`)}
                </div>
                <div className="flex flex-col gap-0.5">
                  {grouped[label].map((c) => (
                    <ConversationRow
                      key={c.id}
                      conversation={c}
                      active={selectedId === c.id}
                      onPick={() => pick(c, true)}
                      timeLabel={
                        view === "scheduled" && scheduledByConversation.has(c.id)
                          ? formatScheduleCompact(
                              scheduledByConversation.get(c.id)!,
                              now,
                              language,
                            )
                          : undefined
                      }
                    />
                  ))}
                </div>
              </div>
            ) : null,
          )
        )}
      </div>

      {/* Kitchen Sink account card — the only path into Settings */}
      <div className="mt-auto shrink-0 px-2 pt-3">
        <div className="flex min-h-[56px] items-center gap-2.5 rounded-[16px] border border-white/[0.07] bg-[#221A1E] p-3">
          <Avatar initials={nameInitials(name)} size="row" tone="peach" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-semibold leading-tight text-sidebar-ink">
              {name}
            </div>
            <div className="mt-1 truncate text-[9.8px] leading-none text-sidebar-ink-muted">
              {accountMeta}
            </div>
          </div>
          <Tooltip content={t("sidebar.settings")} side="top" align="end">
            <button
              type="button"
              aria-label={t("sidebar.settings")}
              data-settings-trigger
              onClick={() => setSettingsOpen(true)}
              className="focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] text-sidebar-ink-secondary transition-colors hover:bg-white/[0.07] hover:text-sidebar-ink"
            >
              <Settings className="size-[19px]" strokeWidth={1.8} aria-hidden />
            </button>
          </Tooltip>
        </div>
      </div>
    </aside>
  );
}
