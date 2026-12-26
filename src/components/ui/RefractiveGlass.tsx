import LiquidGlass from "@nkzw/liquid-glass";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn";
import { LIQUID_GLASS_STANDARD } from "../../lib/liquidOptics";
import { usePerformanceSettings } from "../../lib/performanceSettings";

export {
  LIQUID_GLASS_STANDARD,
  LIQUID_GLASS_STANDARD_BLUR,
  LiquidOpticsDefs,
  supportsBackdropRefraction,
} from "../../lib/liquidOptics";

export type LiquidGlassProps = ComponentProps<typeof LiquidGlass>;

export type RefractiveGlassProps = Omit<LiquidGlassProps, "children"> & {
  children: ReactNode;
};

/** True Apple-style liquid glass: edge lensing + chromatic aberration using
 *  an SVG displacement map over a backdrop blur. Defaults to Standard. */
export function RefractiveGlass({
  aberrationIntensity = LIQUID_GLASS_STANDARD.aberrationIntensity,
  blurAmount = LIQUID_GLASS_STANDARD.blurAmount,
  borderRadius = 999,
  displacementScale = LIQUID_GLASS_STANDARD.displacementScale,
  elasticity = LIQUID_GLASS_STANDARD.elasticity,
  mode = LIQUID_GLASS_STANDARD.mode,
  saturation = LIQUID_GLASS_STANDARD.saturation,
  overLight = false,
  padding = "16px 28px",
  className,
  style,
  children,
  ...props
}: RefractiveGlassProps) {
  const disableLiquidRefraction = usePerformanceSettings((s) => s.disableLiquidRefraction);

  if (disableLiquidRefraction) {
    return (
      <div
        {...props}
        className={cn(
          "relative inline-flex items-center justify-center border border-line-soft bg-panel/90 text-ink shadow-[0_1px_0_var(--glass-highlight)]",
          className,
        )}
        style={{ borderRadius, padding, ...style }}
      >
        {children}
      </div>
    );
  }

  return (
    <LiquidGlass
      aberrationIntensity={aberrationIntensity}
      blurAmount={blurAmount}
      borderRadius={borderRadius}
      className={className}
      displacementScale={displacementScale}
      elasticity={elasticity}
      mode={mode}
      overLight={overLight}
      padding={padding}
      saturation={saturation}
      style={style}
      {...props}
    >
      {children}
    </LiquidGlass>
  );
}

export type RefractiveButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "style"
> & {
  children: ReactNode;
  mode?: LiquidGlassProps["mode"];
  radius?: number;
  padding?: string;
  displacementScale?: number;
  blurAmount?: number;
  saturation?: number;
  aberrationIntensity?: number;
  overLight?: boolean;
};

/** Accessible pill button with real backdrop refraction. The invisible label
 *  sizes the native <button> so the focus ring follows the glass shape. */
export function RefractiveButton({
  children,
  className,
  mode = LIQUID_GLASS_STANDARD.mode,
  radius = 999,
  padding = "16px 28px",
  displacementScale = LIQUID_GLASS_STANDARD.displacementScale,
  blurAmount = LIQUID_GLASS_STANDARD.blurAmount,
  saturation = LIQUID_GLASS_STANDARD.saturation,
  aberrationIntensity = LIQUID_GLASS_STANDARD.aberrationIntensity,
  overLight = false,
  onClick,
  ...props
}: RefractiveButtonProps) {
  const disableLiquidRefraction = usePerformanceSettings((s) => s.disableLiquidRefraction);

  if (disableLiquidRefraction) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "focus-aura relative inline-flex items-center justify-center rounded-pill border border-line-soft bg-panel/90 font-medium text-ink shadow-[0_1px_0_var(--glass-highlight)] outline-none transition-transform duration-150 active:scale-[0.985]",
          "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/80",
          className,
        )}
        style={{ borderRadius: radius, padding }}
        {...props}
      >
        {children}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative inline-flex rounded-pill outline-none transition-transform duration-150 active:scale-[0.985]",
        "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/80",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none invisible inline-flex items-center whitespace-nowrap"
        style={{ padding }}
      >
        {children}
      </span>
      <LiquidGlass
        aberrationIntensity={aberrationIntensity}
        blurAmount={blurAmount}
        borderRadius={radius}
        displacementScale={displacementScale}
        elasticity={LIQUID_GLASS_STANDARD.elasticity}
        mode={mode}
        onClick={() => undefined}
        overLight={overLight}
        padding={padding}
        saturation={saturation}
        style={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0 }}
      >
        {children}
      </LiquidGlass>
    </button>
  );
}
