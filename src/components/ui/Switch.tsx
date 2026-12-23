import type { ComponentProps, ReactNode } from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { cn } from "../../lib/cn";
import { Tooltip, type TooltipAlign, type TooltipSide } from "./Tooltip";

export type SwitchProps = ComponentProps<typeof SwitchPrimitive.Root> & {
  tooltip?: ReactNode;
  tooltipSide?: TooltipSide;
  tooltipAlign?: TooltipAlign;
  tooltipDelayDuration?: number;
};

export function Switch({
  className,
  tooltip,
  tooltipSide = "top",
  tooltipAlign = "center",
  tooltipDelayDuration,
  ...props
}: SwitchProps) {
  const control = (
    <SwitchPrimitive.Root
      className={cn(
        "focus-aura peer inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-pill border border-line-soft bg-inset p-0.5 outline-none transition-colors duration-200 data-[state=checked]:border-transparent data-[state=checked]:bg-berry disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-5 rounded-full bg-panel shadow-[0_1px_3px_#2b0f1833] transition-[transform,background-color] duration-200 data-[state=checked]:translate-x-4 data-[state=checked]:bg-milk" />
    </SwitchPrimitive.Root>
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
