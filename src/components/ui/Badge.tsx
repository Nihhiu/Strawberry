import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";

const badge = cva(
  "inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap font-mono font-semibold leading-none",
  {
    variants: {
      variant: {
        count:
          "aurora aurora-layered h-[22px] min-w-[22px] rounded-pill px-1.5 text-[10px] tracking-[-0.02em] text-ink-on-accent",
        soft: "h-6 rounded-pill border border-line-soft bg-inset px-2.5 text-[10px] font-medium text-ink-secondary",
        outline:
          "h-6 rounded-pill border border-line bg-transparent px-2.5 text-[10px] font-medium text-ink-secondary",
        berry: "h-6 rounded-pill border border-berry/20 bg-berry/10 px-2.5 text-[10px] text-berry",
        success: "h-6 rounded-pill bg-success-bg px-2.5 text-[10px] text-success",
        warning: "h-6 rounded-pill bg-warning-bg px-2.5 text-[10px] text-warning",
        error: "h-6 rounded-pill bg-error-bg px-2.5 text-[10px] text-error",
        info: "h-6 rounded-pill bg-info-bg px-2.5 text-[10px] text-info",
      },
    },
    defaultVariants: { variant: "soft" },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>;

export function Badge({ className, variant, children, ...props }: BadgeProps) {
  const isCount = variant === "count";

  return (
    <span className={cn(badge({ variant }), className)} {...props}>
      {isCount ? (
        <>
          <span aria-hidden="true" className="aurora-pattern">
            <span className="aurora-veil aurora-veil-coral" />
            <span className="aurora-veil aurora-veil-lilac" />
            <span className="aurora-veil aurora-veil-cream" />
            <span className="aurora-veil aurora-veil-gold" />
            <span className="aurora-rims" />
          </span>
          <span aria-hidden="true" className="aurora-glass" />
          <span aria-hidden="true" className="badge-berry-gloss" />
          <span className="relative z-[3] inline-flex items-center leading-none">{children}</span>
        </>
      ) : (
        children
      )}
    </span>
  );
}
