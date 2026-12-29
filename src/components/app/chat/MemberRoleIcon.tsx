import { Crown, ShieldCheck, UserRoundPen } from "lucide-react";
import { cn } from "../../../lib/cn";
import type { GroupMember } from "../../../lib/groupChat";
import { useI18n } from "../../../lib/i18n";
import { Tooltip } from "../../ui/Tooltip";

/**
 * Ícone de cargo do membro (proprietário = coroa, administrador = escudo) só
 * com tooltip + aria-label — sem badge textual. Requer <TooltipProvider>.
 */
export function MemberRoleIcon({
  role,
  className,
}: {
  role?: GroupMember["role"];
  className?: string;
}) {
  const { t } = useI18n();
  if (role !== "owner" && role !== "admin") return null;
  const isOwner = role === "owner";
  const label = isOwner ? t("chat.memberOwnerTooltip") : t("chat.memberAdminTooltip");
  const Icon = isOwner ? Crown : ShieldCheck;
  return (
    <Tooltip content={label}>
      <span
        role="img"
        aria-label={label}
        className={cn(
          "inline-flex shrink-0 items-center justify-center",
          isOwner ? "text-berry" : "text-info",
          className,
        )}
      >
        <Icon className="size-3.5" strokeWidth={2.1} aria-hidden />
      </span>
    </Tooltip>
  );
}

/**
 * Marca discreta de "nome escolhido no WhatsApp" (não é contacto guardado):
 * ícone com tooltip, sem legenda textual.
 */
export function ChosenNameIcon({ className }: { className?: string }) {
  const { t } = useI18n();
  const label = t("chat.chosenNameHint");
  return (
    <Tooltip
      content={label}
      className="h-auto max-w-[260px] whitespace-normal py-1.5 text-left leading-snug"
    >
      <span
        role="img"
        aria-label={label}
        className={cn("inline-flex shrink-0 items-center justify-center text-ink-muted", className)}
      >
        <UserRoundPen className="size-3.5" strokeWidth={2} aria-hidden />
      </span>
    </Tooltip>
  );
}
