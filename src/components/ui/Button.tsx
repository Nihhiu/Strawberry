import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "../../lib/cn";
import { Tooltip, type TooltipAlign, type TooltipSide } from "./Tooltip";

const button = cva(
  "focus-aura inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-button font-sans font-semibold outline-none transition-[background-color,border-color,color,filter,transform,box-shadow] duration-150 disabled:pointer-events-none",
  {
    variants: {
      variant: {
        primary: "aurora aurora-button aurora-interactive shadow-aura text-ink-on-accent",
        secondary:
          "border border-line-soft bg-panel text-ink shadow-[0_1px_0_var(--glass-highlight)] hover:bg-inset active:scale-[0.985] disabled:opacity-50",
        ghost:
          "text-ink-secondary hover:bg-inset hover:text-ink active:scale-[0.985] disabled:opacity-50",
        destructive:
          "border border-error/15 bg-error-bg text-error hover:border-error/30 active:scale-[0.985] disabled:opacity-50",
        glass:
          "glass glass-tint relative rounded-pill font-medium hover:brightness-105 active:scale-[0.985] disabled:opacity-50",
      },
      size: {
        sm: "h-9 px-3.5 text-[13px]",
        md: "h-11 px-4 text-sm",
        lg: "h-12 px-5 text-[15px]",
        hero: "h-16 rounded-2xl px-6 text-[17px] sm:h-20 sm:px-8 sm:text-[21px]",
        icon: "size-10",
        "icon-sm": "size-8 rounded-sm",
      },
      pill: {
        true: "rounded-pill",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export type ButtonProps = ComponentPropsWithRef<"button"> &
  VariantProps<typeof button> & {
    tooltip?: ReactNode;
    tooltipSide?: TooltipSide;
    tooltipAlign?: TooltipAlign;
    tooltipDelayDuration?: number;
  };

export function Button({
  className,
  variant,
  size,
  pill,
  type = "button",
  children,
  tooltip,
  tooltipSide = "top",
  tooltipAlign = "center",
  tooltipDelayDuration,
  ...props
}: ButtonProps) {
  const isPrimary = !variant || variant === "primary";

  const control = (
    <button
      type={type}
      className={cn(button({ variant, size, pill }), isPrimary && "aurora-layered", className)}
      {...props}
    >
      {isPrimary ? (
        <>
          <span aria-hidden="true" className="aurora-pattern">
            <span className="aurora-veil aurora-veil-coral" />
            <span className="aurora-veil aurora-veil-lilac" />
            <span className="aurora-veil aurora-veil-cream" />
            <span className="aurora-veil aurora-veil-gold" />
            <span className="aurora-rims" />
          </span>
          <span aria-hidden="true" className="aurora-glass" />
          <span className="aurora-content">{children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );

  if (!tooltip) return control;

  return (
    <Tooltip
      content={tooltip}
      side={tooltipSide}
      align={tooltipAlign}
      delayDuration={tooltipDelayDuration}
    >
      {control}
    </Tooltip>
  );
}

const iconButton = cva(
  "focus-aura inline-flex shrink-0 items-center justify-center rounded-md outline-none transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        ghost: "text-ink-secondary hover:bg-inset hover:text-ink",
        panel:
          "border border-line bg-panel text-ink-secondary shadow-[0_1px_0_var(--glass-highlight)] hover:bg-inset hover:text-ink",
        glass: "glass glass-tint relative rounded-pill hover:brightness-105",
        inverse:
          "text-sidebar-ink-secondary hover:bg-white/10 hover:text-sidebar-ink",
      },
      size: {
        sm: "size-8 rounded-sm [&_svg]:size-4",
        md: "size-10 [&_svg]:size-[18px]",
        lg: "size-11 rounded-lg [&_svg]:size-5",
        /** Kitchen Sink conversation-header action: 36px square, 11px radius, 18px icon. */
        action: "size-9 rounded-[11px] [&_svg]:size-[18px]",
      },
    },
    defaultVariants: {
      variant: "ghost",
      size: "md",
    },
  },
);

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof iconButton> & {
    tooltip?: ReactNode;
    tooltipSide?: TooltipSide;
    tooltipAlign?: TooltipAlign;
    tooltipDelayDuration?: number;
  };

export function IconButton({
  className,
  variant,
  size,
  type = "button",
  tooltip,
  tooltipSide = "top",
  tooltipAlign = "center",
  tooltipDelayDuration,
  ...props
}: IconButtonProps) {
  const control = (
    <button type={type} className={cn(iconButton({ variant, size }), className)} {...props} />
  );

  if (!tooltip) return control;

  return (
    <Tooltip
      content={tooltip}
      side={tooltipSide}
      align={tooltipAlign}
      delayDuration={tooltipDelayDuration}
    >
      {control}
    </Tooltip>
  );
}
