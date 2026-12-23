import LiquidGlass from "@nkzw/liquid-glass";
import { useEffect, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { STANDARD_DISPLACEMENT_MAP } from "../../lib/liquidGlassStandardMap";

export type LiquidGlassProps = ComponentProps<typeof LiquidGlass>;

/** Softened liquid glass lens used across the UI.
 *  The original Standard preset (displacement 124, blur 7.2 px, saturation
 *  175%, aberration 4.2) was too sharp/harsh on large surfaces, so the shared
 *  recipe is now gentler: displacement 84, blur ~10 px, saturation 145% and
 *  chromatic aberration 2.4. Buttons/panels still share one source of truth. */
export const LIQUID_GLASS_STANDARD = {
  mode: "standard",
  displacementScale: 84,
  blurAmount: 0.1875,
  saturation: 145,
  aberrationIntensity: 2.4,
  elasticity: 0.2,
} as const;

/** @nkzw computes backdrop blur as `4 + blurAmount * 32` px. */
export const LIQUID_GLASS_STANDARD_BLUR = 4 + LIQUID_GLASS_STANDARD.blurAmount * 32;

/** Chromium (WebView2 / Chrome / Edge / Android) supports SVG filters inside
 *  backdrop-filter, which is what @nkzw/liquid-glass uses for refraction.
 *  Safari / Firefox / WKWebView keep the CSS blur fallback. */
export function supportsBackdropRefraction() {
  if (typeof navigator === "undefined" || typeof CSS === "undefined") return false;
  const ua = navigator.userAgent;
  const chromium = /Chrome|Chromium|Edg|OPR/.test(ua) && !/Firefox/.test(ua);
  return chromium && CSS.supports("backdrop-filter", "url(#sg-liquid) blur(4px)");
}

/** Hidden SVG displacement filter used by Liquid CSS surfaces
 *  (`.glass-liquid` / `[data-glass="liquid"]`). Mount once at the app root.
 *  The filter chain mirrors @nkzw/liquid-glass's `GlassFilter` in Standard
 *  mode so transparent surfaces refract exactly like the Standard buttons. */
export function LiquidOpticsDefs() {
  const { aberrationIntensity, displacementScale } = LIQUID_GLASS_STANDARD;

  useEffect(() => {
    const root = document.documentElement;
    if (!supportsBackdropRefraction()) return;
    root.dataset.refract = "on";
    return () => {
      delete root.dataset.refract;
    };
  }, []);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="pointer-events-none absolute size-0 overflow-hidden"
    >
      <defs>
        <filter
          id="sg-liquid"
          x="-35%"
          y="-35%"
          width="170%"
          height="170%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={STANDARD_DISPLACEMENT_MAP}
            id="sg-liquid-map"
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="xMidYMid slice"
            result="DISPLACEMENT_MAP"
          />
          <feColorMatrix
            in="DISPLACEMENT_MAP"
            result="EDGE_INTENSITY"
            type="matrix"
            values="0.3 0.3 0.3 0 0
                    0.3 0.3 0.3 0 0
                    0.3 0.3 0.3 0 0
                    0 0 0 1 0"
          />
          <feComponentTransfer in="EDGE_INTENSITY" result="EDGE_MASK">
            <feFuncA type="discrete" tableValues={`0 ${aberrationIntensity * 0.05} 1`} />
          </feComponentTransfer>
          <feOffset dx="0" dy="0" in="SourceGraphic" result="CENTER_ORIGINAL" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="DISPLACEMENT_MAP"
            result="RED_DISPLACED"
            scale={-displacementScale}
            xChannelSelector="R"
            yChannelSelector="B"
          />
          <feColorMatrix
            in="RED_DISPLACED"
            result="RED_CHANNEL"
            type="matrix"
            values="1 0 0 0 0
                    0 0 0 0 0
                    0 0 0 0 0
                    0 0 0 1 0"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="DISPLACEMENT_MAP"
            result="GREEN_DISPLACED"
            scale={-displacementScale * (1 - aberrationIntensity * 0.05)}
            xChannelSelector="R"
            yChannelSelector="B"
          />
          <feColorMatrix
            in="GREEN_DISPLACED"
            result="GREEN_CHANNEL"
            type="matrix"
            values="0 0 0 0 0
                    0 1 0 0 0
                    0 0 0 0 0
                    0 0 0 1 0"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="DISPLACEMENT_MAP"
            result="BLUE_DISPLACED"
            scale={-displacementScale * (1 - aberrationIntensity * 0.1)}
            xChannelSelector="R"
            yChannelSelector="B"
          />
          <feColorMatrix
            in="BLUE_DISPLACED"
            result="BLUE_CHANNEL"
            type="matrix"
            values="0 0 0 0 0
                    0 0 0 0 0
                    0 0 1 0 0
                    0 0 0 1 0"
          />
          <feBlend in="GREEN_CHANNEL" in2="BLUE_CHANNEL" mode="screen" result="GB_COMBINED" />
          <feBlend in="RED_CHANNEL" in2="GB_COMBINED" mode="screen" result="RGB_COMBINED" />
          <feGaussianBlur
            in="RGB_COMBINED"
            result="ABERRATED_BLURRED"
            stdDeviation={Math.max(0.1, 0.5 - aberrationIntensity * 0.1)}
          />
          <feComposite in="ABERRATED_BLURRED" in2="EDGE_MASK" operator="in" result="EDGE_ABERRATION" />
          <feComponentTransfer in="EDGE_MASK" result="INVERTED_MASK">
            <feFuncA type="table" tableValues="1 0" />
          </feComponentTransfer>
          <feComposite
            in="CENTER_ORIGINAL"
            in2="INVERTED_MASK"
            operator="in"
            result="CENTER_CLEAN"
          />
          <feComposite in="EDGE_ABERRATION" in2="CENTER_CLEAN" operator="over" />
        </filter>
      </defs>
    </svg>
  );
}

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
  ...props
}: RefractiveGlassProps) {
  return (
    <LiquidGlass
      aberrationIntensity={aberrationIntensity}
      blurAmount={blurAmount}
      borderRadius={borderRadius}
      displacementScale={displacementScale}
      elasticity={elasticity}
      mode={mode}
      overLight={overLight}
      padding={padding}
      saturation={saturation}
      {...props}
    />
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
