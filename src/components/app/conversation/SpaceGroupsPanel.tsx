import { useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Conversation } from "../../../lib/providers/types";
import { cn } from "../../../lib/cn";
import { Badge } from "../../ui/Badge";
import { DropdownItemShell } from "../../ui/Dropdown";
import { Tooltip } from "../../ui/Tooltip";
import { SpaceMosaicAvatar, ConversationAvatar } from "../ChatAvatars";
import { SpaceAnnounceIcon } from "./SpaceAnnounceIcon";
import { SIDEBAR_CHAT_ROW_BAR_CLASS, sidebarChatRowClass } from "./sidebarChatRow";

const MULTILINE_TOOLTIP =
  "block h-auto max-w-[280px] whitespace-normal rounded-[10px] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug";

/** Só envolve em tooltip quando a descrição está de facto truncada no painel. */
function GroupDescription({ text, className }: { text: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setTruncated(el.scrollWidth > el.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    void document.fonts?.ready.then(measure);
    return () => observer.disconnect();
  }, [text, truncated]);

  const label = (
    <span ref={ref} className={className}>
      {text}
    </span>
  );
  if (!truncated) return label;
  return (
    <Tooltip content={text} className={MULTILINE_TOOLTIP}>
      {label}
    </Tooltip>
  );
}

function GroupRowContent({
  group,
  selected,
  mixedPlatforms,
}: {
  group: Conversation;
  selected: boolean;
  mixedPlatforms: boolean;
}) {
  const description = group.description?.trim() ?? "";
  const unreadLabel = group.unread > 99 ? "99+" : String(group.unread);

  return (
    <>
      {selected && <span aria-hidden className={SIDEBAR_CHAT_ROW_BAR_CLASS} />}
      <ConversationAvatar
        conversation={group}
        size="sm"
        badgeSize={12}
        ringClassName="border-sidebar"
        showPlatformBadge={mixedPlatforms}
      />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              "min-w-0 truncate text-[12.5px] font-semibold leading-tight",
              selected ? "text-rose" : "text-sidebar-ink",
            )}
          >
            {group.title}
          </span>
          {group.isSpaceAnnounce && <SpaceAnnounceIcon />}
        </span>
        {description && (
          <GroupDescription
            text={description}
            className="mt-0.5 block max-w-full truncate text-[11px] font-normal leading-snug text-sidebar-ink-secondary transition-colors duration-150 group-hover:text-sidebar-ink group-focus-visible:text-sidebar-ink group-data-[highlighted]:text-sidebar-ink"
          />
        )}
      </span>
      <span className="flex shrink-0 items-center justify-end gap-1.5">
        {group.unread > 0 && (
          <Badge
            variant="count"
            className="h-5 min-w-5 rounded-[9px] px-1 font-mono text-[9px] font-bold"
          >
            {unreadLabel}
          </Badge>
        )}
        {group.lastAtLabel && (
          <span className="inline-flex items-center font-mono text-[10px] font-medium leading-none tabular-nums text-sidebar-ink-muted transition-colors duration-150 group-hover:text-sidebar-ink-secondary group-data-[highlighted]:text-sidebar-ink-secondary">
            {group.lastAtLabel}
          </span>
        )}
      </span>
    </>
  );
}

/**
 * Lista de grupos de uma comunidade partilhada pelo painel do sidebar
 * (Popover, `variant="popover"`) e pelo seletor do header (Dropdown,
 * `variant="menu"`). Vive sempre na superfície escura `bg-sidebar`, com
 * cabeçalho da comunidade (mosaico, nome e contagem), divisor e uma linha
 * por grupo. A descrição apresentada é sempre a descrição real do grupo
 * (nunca a última mensagem) e ganha tooltip apenas quando está truncada.
 */
export function SpaceGroupsPanel({
  spaceName,
  space,
  allGroups,
  groups,
  activeId,
  onSelectGroup,
  variant,
}: {
  spaceName: string;
  space?: Conversation["space"];
  /** Todos os grupos da comunidade (mosaico, contagem e plataformas). */
  allGroups: readonly Conversation[];
  /** Grupos a listar, já ordenados. */
  groups: readonly Conversation[];
  activeId?: string | null;
  onSelectGroup: (group: Conversation) => void;
  variant: "popover" | "menu";
}) {
  const { t } = useI18n();
  const mixedPlatforms = new Set(allGroups.map((g) => g.platformId)).size > 1;

  return (
    <>
      <div className="flex items-center gap-3 px-1.5 pb-2.5 pt-1.5">
        <SpaceMosaicAvatar
          groups={allGroups}
          space={space}
          size="md"
          ringClassName="border-sidebar"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-tight text-sidebar-ink">
            {spaceName}
          </div>
          <div className="mt-1 text-[10.5px] font-medium leading-none text-sidebar-ink-muted">
            {t("chat.space.groupsCount", { count: allGroups.length })}
          </div>
        </div>
      </div>
      <div role="separator" className="mx-1.5 my-0.5 h-px shrink-0 bg-white/[0.07]" />
      {groups.map((c) => {
        const selected = c.id === activeId;
        const sharedProps = {
          "aria-label": t("chat.space.openGroupAria", { title: c.title }),
          "aria-current": selected ? ("true" as const) : undefined,
        };
        const rowClass = sidebarChatRowClass(selected);
        if (variant === "menu") {
          return (
            <DropdownItemShell
              key={c.id}
              surface="sidebar"
              data-selected={selected || undefined}
              onSelect={(event) => {
                // Trocar de grupo mantém o painel aberto (como no sidebar).
                event.preventDefault();
                onSelectGroup(c);
              }}
              className={rowClass}
              {...sharedProps}
            >
              <GroupRowContent group={c} selected={selected} mixedPlatforms={mixedPlatforms} />
            </DropdownItemShell>
          );
        }
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelectGroup(c)}
            className={rowClass}
            {...sharedProps}
          >
            <GroupRowContent group={c} selected={selected} mixedPlatforms={mixedPlatforms} />
          </button>
        );
      })}
    </>
  );
}
