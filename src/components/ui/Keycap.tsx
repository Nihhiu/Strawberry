import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";

const keycap = cva(
  "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-[7px] px-1.5 font-mono text-[10.5px] font-medium leading-none tracking-normal",
  {
    variants: {
      variant: {
        ink: "border border-white/10 bg-deep/92 text-milk shadow-[inset_0_1px_0_#ffffff24,0_1px_2px_#00000040]",
        soft: "border border-line-soft bg-inset text-ink-secondary",
        outline: "border border-line bg-transparent text-ink-secondary",
        inverse: "border border-white/10 bg-white/10 text-sidebar-ink",
      },
    },
    defaultVariants: { variant: "ink" },
  },
);

export type KeycapProps = HTMLAttributes<HTMLElement> & VariantProps<typeof keycap>;

export function Keycap({ className, variant, ...props }: KeycapProps) {
  return <kbd className={cn(keycap({ variant }), className, "leading-none")} {...props} />;
}
