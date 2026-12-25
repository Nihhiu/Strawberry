import { Tabs as TabsPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root className={cn("flex flex-col gap-3", className)} {...props} />;
}

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "inline-flex w-fit items-center gap-0.5 rounded-xl border border-line-soft bg-inset p-1",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "focus-aura inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-[12.5px] font-medium text-ink-secondary outline-none transition-all duration-150 hover:text-ink disabled:pointer-events-none disabled:text-[color-mix(in_oklab,var(--text-primary)_28%,var(--text-secondary))] data-[state=active]:bg-panel data-[state=active]:text-ink data-[state=active]:shadow-[0_1px_3px_#4a1f2a14]",
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("outline-none", className)} {...props} />;
}
