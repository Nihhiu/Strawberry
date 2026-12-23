import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn";

export type GlassVariant =
  | "plain"
  | "frost"
  | "mica"
  | "liquid"
  | "clear"
  | "tinted"
  | "smoked"
  | "prism";

export interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: GlassVariant;
  radius?: "sm" | "md" | "xl" | "2xl" | "3xl" | "pill";
}

const RADII: Record<NonNullable<GlassPanelProps["radius"]>, string> = {
  sm: "rounded-sm",
  md: "rounded-md",
  xl: "rounded-xl",
  "2xl": "rounded-2xl",
  "3xl": "rounded-3xl",
  pill: "rounded-pill",
};

const VARIANTS: Record<GlassVariant, string> = {
  plain: "border border-line bg-panel shadow-card",
  frost: "glass-frost",
  mica: "glass-mica",
  liquid: "glass-liquid",
  clear: "glass-clear",
  tinted: "glass-tinted",
  smoked: "glass-smoked",
  prism: "glass-prism",
};

export function GlassPanel({
  variant = "frost",
  radius = "2xl",
  className,
  ...props
}: GlassPanelProps) {
  return (
    <div
      className={cn(
        "relative",
        RADII[radius],
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
