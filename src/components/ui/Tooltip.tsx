import type { ReactElement, ReactNode } from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { cn } from "../../lib/cn";

export const TooltipProvider = TooltipPrimitive.Provider;

export type TooltipSide = "top" | "right" | "bottom" | "left";
export type TooltipAlign = "start" | "center" | "end";

export type TooltipProps = {
  content: ReactNode;
  children: ReactElement;
  side?: TooltipSide;
  align?: TooltipAlign;
  sideOffset?: number;
  delayDuration?: number;
  /** Desativa o reposicionamento por colisão (ex.: tooltip ancorado junto ao fim de um painel). */
  avoidCollisions?: boolean;
  className?: string;
};

/**
 * Penpot "Tooltip / Reply": pill nos tokens do tema (panel/ink), 24px tall,
 * 7px radius, no arrow. Uses Radix for collision handling + portal layering.
 * Requires a <TooltipProvider> ancestor (mounted once in App).
 * Layering: portaled at `z-[100]`, above popovers (85), lightbox (90/91) and
 * dropdown/spellcheck menus (95), so a trigger tooltip stays readable while
 * its menu is open (e.g. the attachment tray); toasts keep their own layer.
 */
export function Tooltip({
  content,
  children,
  side = "top",
  align = "center",
  sideOffset = 8,
  delayDuration = 220,
  avoidCollisions = true,
  className,
}: TooltipProps) {
  return (
    <TooltipPrimitive.Root delayDuration={delayDuration}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={sideOffset}
          avoidCollisions={avoidCollisions}
          collisionPadding={8}
          className={cn(
            "z-[100] inline-flex h-6 select-none items-center whitespace-nowrap rounded-[7px] bg-panel px-2 font-sans text-[10.5px] font-semibold leading-none tracking-[0.005em] text-ink shadow-float outline-none",
            "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=instant-open]:animate-in data-[state=instant-open]:fade-in-0",
            className,
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
