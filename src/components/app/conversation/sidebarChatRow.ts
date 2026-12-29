import { cn } from "../../../lib/cn";

/**
 * Linha de chat dentro dos painéis escuros do header/sidebar: a seleção
 * replica a linha ativa da sidebar (pill raised, realce interior e barra
 * Aurora à esquerda), não o check dos dropdowns.
 */
const ROW_BASE =
  "focus-aura group relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-[12px] px-2 py-2 text-left outline-none transition-colors duration-150 hover:bg-white/[0.05] focus-visible:bg-white/[0.05] data-[highlighted]:bg-white/[0.05] data-[highlighted]:text-sidebar-ink";

const ROW_SELECTED =
  "bg-sidebar-raised shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06),inset_0_1px_0_rgba(255,255,255,0.07)] hover:bg-sidebar-raised focus-visible:bg-sidebar-raised data-[highlighted]:bg-sidebar-raised";

export const SIDEBAR_CHAT_ROW_BAR_CLASS =
  "aurora-bar pointer-events-none absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-[2px]";

export function sidebarChatRowClass(selected: boolean): string {
  return cn(ROW_BASE, selected && ROW_SELECTED);
}
