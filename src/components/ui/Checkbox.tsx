import type { ComponentProps } from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "../../lib/cn";

export type CheckboxProps = ComponentProps<typeof CheckboxPrimitive.Root>;

/** Checkbox temático (Radix + Tailwind) para escolhas compactas por item. */
export function Checkbox({ className, ...props }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "focus-aura peer inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[5px] border border-line-soft bg-panel text-milk outline-none transition-[background-color,border-color,transform] duration-150 enabled:active:scale-90 data-[state=checked]:border-berry data-[state=checked]:bg-berry disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        forceMount
        className="flex items-center justify-center transition-[opacity,transform] duration-150 ease-out data-[state=checked]:scale-100 data-[state=checked]:opacity-100 data-[state=unchecked]:scale-50 data-[state=unchecked]:opacity-0 motion-reduce:transition-none"
      >
        <Check className="size-3" strokeWidth={3} aria-hidden />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
