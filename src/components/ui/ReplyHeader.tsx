import type { ReactNode } from "react";
import { X, type LucideIcon } from "lucide-react";
import { cn } from "../../lib/cn";

export type ReplyHeaderProps = {
  /** Context line, e.g. "Replying to Ana Martins" or "Editing message". */
  label: ReactNode;
  /** Quoted message text (truncated to one line). */
  quote: string;
  /** Leading glyph inside the badge (Reply, CornerUpLeft, Pencil…). */
  icon: LucideIcon;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
};

/**
 * Reply / Edit context header: keeps the layered Aurora recipe (9-stop pattern,
 * 4 veils, rims and glass), while the quote card behind the "Replying /
 * Editing" text is filled with the canvas colour instead of transparent glass.
 * The 100px panel shares the composer sheet and is revealed through an 80px
 * clipped slot (`AnimatePresence`) above the composer.
 */
export function ReplyHeader({
  label,
  quote,
  icon: Icon,
  onDismiss,
  dismissLabel = "Dismiss",
  className,
}: ReplyHeaderProps) {
  return (
    <div className={cn("reply-header", className)}>
      <span aria-hidden="true" className="aurora-pattern">
        <span className="aurora-veil aurora-veil-coral" />
        <span className="aurora-veil aurora-veil-lilac" />
        <span className="aurora-veil aurora-veil-cream" />
        <span className="aurora-veil aurora-veil-gold" />
        <span className="aurora-rims" />
      </span>
      <span aria-hidden="true" className="aurora-glass" />
      <div className="glass reply-quote">
        <span className="reply-badge" aria-hidden="true">
          <Icon className="size-3.5" strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <span className="reply-label">{label}</span>
          <span className="reply-quote-text" title={quote}>
            {quote}
          </span>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          className="reply-dismiss"
          aria-label={dismissLabel}
          onClick={onDismiss}
        >
          <X className="size-3.5" strokeWidth={2.2} />
        </button>
      )}
    </div>
  );
}
