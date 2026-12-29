import { Megaphone } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { Tooltip } from "../../ui/Tooltip";

/**
 * Marca de grupo de comunicados: só o megafone, com tooltip e nome acessível
 * — sem badge textual. Partilhado pelo painel de grupos e pelo ContactDrawer
 * para o glifo e o rótulo não divergirem. Requer <TooltipProvider>.
 */
export function SpaceAnnounceIcon({ className }: { className?: string }) {
  const { t } = useI18n();
  const label = t("chat.space.announceBadge");
  return (
    <Tooltip content={label}>
      <span
        role="img"
        aria-label={label}
        className={cn("inline-flex shrink-0 items-center justify-center text-berry", className)}
      >
        <Megaphone className="size-3.5" strokeWidth={1.9} aria-hidden />
      </span>
    </Tooltip>
  );
}
