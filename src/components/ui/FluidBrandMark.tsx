import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "../../lib/cn";

/** 9 stops of the official Strawberry Aurora, driven by the theme tokens so
 *  the mark follows the Theme Studio's brand colour. */
const AURORA_STOPS = [
  { offset: "0%", token: "var(--aurora-1)" },
  { offset: "12%", token: "var(--aurora-2)" },
  { offset: "28%", token: "var(--aurora-3)" },
  { offset: "44%", token: "var(--aurora-4)" },
  { offset: "58%", token: "var(--aurora-5)" },
  { offset: "68%", token: "var(--aurora-6)" },
  { offset: "80%", token: "var(--aurora-7)" },
  { offset: "92%", token: "var(--aurora-8)" },
  { offset: "100%", token: "var(--aurora-9)" },
];

/** Livelier wave gradient used only while the click / Enter / Space surge
 *  plays inside the mask. Aurora tokens only. */
const SURGE_STOPS = [
  { offset: "0%", token: "var(--aurora-4)" },
  { offset: "14%", token: "var(--aurora-1)" },
  { offset: "30%", token: "var(--aurora-3)" },
  { offset: "46%", token: "var(--aurora-6)" },
  { offset: "60%", token: "var(--aurora-2)" },
  { offset: "76%", token: "var(--aurora-5)" },
  { offset: "90%", token: "var(--aurora-1)" },
  { offset: "100%", token: "var(--aurora-3)" },
];

/**
 * The monochrome Berry Bubble (`/strawberry_mono.svg`) used as a mask over
 * a living Aurora: a 9-stop current, four blurred veils, two defined blobs
 * and a slow SVG turbulence displacement drift like liquid inside the bubble
 * while the seven seed holes stay true punch-outs. A second, faster "stirred"
 * layer fades in while the parent `.fluid-mark-btn` is hovered or focused.
 * `agitation > 0` mounts a keyed, one-shot internal surge (stronger turbulence
 * warp, wave gradient, swirling blobs and shimmer sweeps) that settles back
 * to the idle liquid. Outer shape / size / position never change.
 */
export function FluidBrandMark({
  size = 112,
  className,
  style,
  agitation = 0,
  reducedMotion,
}: {
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** Increment to replay the internal click surge (ignored in reduced motion). */
  agitation?: number;
  /** Optional override so the interactive hero can share one reduced-motion flag. */
  reducedMotion?: boolean;
}) {
  const rawId = useId().replace(/:/g, "");
  const id = (name: string) => `fluid-mark-${name}-${rawId}`;
  const hookReduced = useReducedMotion();
  const reduce = reducedMotion ?? Boolean(hookReduced);
  const surge = agitation > 0 && !reduce;

  return (
    <svg
      viewBox="8 8 36 36"
      width={size}
      height={size}
      aria-hidden
      className={cn("fluid-brand-mark block shrink-0", className)}
      style={{ width: size, height: size, ...style }}
    >
      <defs>
        {/* Exact Berry Bubble silhouette with the seven seeds punched out. */}
        <mask id={id("bubble")} maskUnits="userSpaceOnUse" x="0" y="0" width="52" height="52">
          <path
            d="M26,11.375C17.495849609375,11.375,10.8333740234375,17.279052734375,10.8333740234375,24.916748046875C10.8333740234375,29.1416015625,13.05419921875,32.770751953125,16.629150390625,35.0458984375L14.3541259765625,42.791748046875L22.8582763671875,38.783447265625C23.887451171875,38.94580078125,24.9166259765625,39,26,39C34.504150390625,39,41.1666259765625,33.095947265625,41.1666259765625,24.916748046875C41.1666259765625,17.279052734375,34.504150390625,11.375,26,11.375Z"
            fill="#fff"
          />
          <g fill="#000">
            <ellipse cx="26.000000000000114" cy="17.98333333333335" rx="1.3541666666666288" ry="2.0583333333331666" />
            <ellipse
              cx="21.34166666666664"
              cy="21.937500000000085"
              rx="1.2458333333333371"
              ry="1.9499999999999034"
              transform="matrix(0.927184, -0.374607, 0.374607, 0.927184, -6.663914, 9.592133)"
            />
            <ellipse
              cx="30.65833333333336"
              cy="21.937500000000114"
              rx="1.2458333333332234"
              ry="1.9499999999999318"
              transform="matrix(0.927184, 0.374607, -0.374607, 0.927184, 10.450354, -9.887410)"
            />
            <ellipse cx="26" cy="26.433333333333167" rx="1.408333333333303" ry="2.2208333333335304" />
            <ellipse
              cx="21.016666666666822"
              cy="30.550000000000153"
              rx="1.1374999999999886"
              ry="1.8416666666666686"
              transform="matrix(0.927184, -0.374607, 0.374607, 0.927184, -9.913879, 10.097515)"
            />
            <ellipse
              cx="30.98333333333352"
              cy="30.550000000000153"
              rx="1.1374999999999886"
              ry="1.8416666666666686"
              transform="matrix(0.927184, 0.374607, -0.374607, 0.927184, 13.700318, -9.382028)"
            />
            <ellipse cx="25.999999999999886" cy="33.96249999999941" rx="1.0833333333333712" ry="1.7333333333333485" />
          </g>
        </mask>

        {/* Idle Aurora current: slow diagonal drift of the 9 stops. */}
        <linearGradient id={id("aurora")} gradientUnits="userSpaceOnUse" x1="0" y1="3.12" x2="52" y2="48.88">
          {AURORA_STOPS.map(({ offset, token }) => (
            <stop key={offset} offset={offset} style={{ stopColor: token }} />
          ))}
          {!reduce && (
            <animateTransform
              attributeName="gradientTransform"
              type="translate"
              values="0 0; 2 -2.6; -1.8 2; 0 0"
              keyTimes="0; 0.34; 0.7; 1"
              calcMode="spline"
              keySplines="0.42 0 0.58 1; 0.42 0 0.58 1; 0.42 0 0.58 1"
              dur="13s"
              repeatCount="indefinite"
            />
          )}
        </linearGradient>

        {/* Stirred Aurora current: reversed stops crossing the other diagonal,
            faster. Only visible while hovered / focus-visible. */}
        <linearGradient id={id("aurora-stir")} gradientUnits="userSpaceOnUse" x1="46" y1="2" x2="6" y2="50">
          {[...AURORA_STOPS].reverse().map(({ offset, token }) => (
            <stop key={offset} offset={offset} style={{ stopColor: token }} />
          ))}
          {!reduce && (
            <animateTransform
              attributeName="gradientTransform"
              type="translate"
              values="0 0; -2.6 2.8; 2.4 -2.4; 0 0"
              keyTimes="0; 0.34; 0.7; 1"
              calcMode="spline"
              keySplines="0.42 0 0.58 1; 0.42 0 0.58 1; 0.42 0 0.58 1"
              dur="6.5s"
              repeatCount="indefinite"
            />
          )}
        </linearGradient>

        {/* Surge wave current: mounted with the click surge, sweeps fast. */}
        <linearGradient id={id("aurora-surge")} gradientUnits="userSpaceOnUse" x1="0" y1="44" x2="50" y2="8">
          {SURGE_STOPS.map(({ offset, token }) => (
            <stop key={offset} offset={offset} style={{ stopColor: token }} />
          ))}
          {surge && (
            <animateTransform
              attributeName="gradientTransform"
              type="translate"
              values="0 0; -3 3.2; 3 -2.8; 0 0"
              keyTimes="0; 0.3; 0.68; 1"
              calcMode="spline"
              keySplines="0.35 0 0.5 1; 0.35 0 0.5 1; 0.35 0 0.5 1"
              dur="3.2s"
              repeatCount="indefinite"
            />
          )}
        </linearGradient>

        {/* Liquid wobble: turbulence displaces the masked Aurora content, not
            the mask itself, so the Berry Bubble silhouette stays crisp. */}
        <filter
          id={id("liquid")}
          filterUnits="userSpaceOnUse"
          x="-2"
          y="-2"
          width="56"
          height="56"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence type="fractalNoise" baseFrequency="0.014 0.024" numOctaves="2" seed="7" result="noise">
            {!reduce && (
              <animate
                attributeName="baseFrequency"
                values="0.014 0.022; 0.019 0.015; 0.012 0.026; 0.014 0.022"
                keyTimes="0; 0.33; 0.66; 1"
                calcMode="spline"
                keySplines="0.4 0 0.6 1; 0.4 0 0.6 1; 0.4 0 0.6 1"
                dur="13s"
                repeatCount="indefinite"
              />
            )}
          </feTurbulence>
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="9" xChannelSelector="R" yChannelSelector="G">
            {!reduce && (
              <animate
                attributeName="scale"
                values="7; 12; 8; 7"
                keyTimes="0; 0.35; 0.7; 1"
                calcMode="spline"
                keySplines="0.42 0 0.58 1; 0.42 0 0.58 1; 0.42 0 0.58 1"
                dur="9s"
                repeatCount="indefinite"
              />
            )}
          </feDisplacementMap>
        </filter>

        {/* Click surge warp: a stronger, fast-settling turbulence displacement
            that only exists while the surge layer is mounted. */}
        {surge && (
          <filter
            id={id("surge-warp")}
            filterUnits="userSpaceOnUse"
            x="-4"
            y="-4"
            width="60"
            height="60"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence type="fractalNoise" baseFrequency="0.03 0.042" numOctaves="2" seed="11" result="surgeNoise">
              <animate
                attributeName="baseFrequency"
                values="0.03 0.042; 0.02 0.03; 0.015 0.025"
                keyTimes="0; 0.45; 1"
                calcMode="spline"
                keySplines="0.3 0 0.4 1; 0.3 0 0.5 1"
                dur="1.5s"
                fill="freeze"
              />
            </feTurbulence>
            <feDisplacementMap in="SourceGraphic" in2="surgeNoise" scale="26" xChannelSelector="R" yChannelSelector="G">
              <animate
                attributeName="scale"
                values="26; 10; 14"
                keyTimes="0; 0.5; 1"
                calcMode="spline"
                keySplines="0.25 0 0.4 1; 0.4 0 0.6 1"
                dur="1.5s"
                fill="freeze"
              />
            </feDisplacementMap>
          </filter>
        )}

        <filter
          id={id("blur-coral")}
          x="-0.9863547758284626"
          y="-0.38640702558228346"
          width="2.9727095516569255"
          height="1.772814051164567"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="23" />
        </filter>
        <filter
          id={id("blur-lilac")}
          x="-1.4550264550264498"
          y="-0.515705578996718"
          width="3.910052910052899"
          height="2.031411157993436"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="25" />
        </filter>
        <filter
          id={id("blur-cream")}
          x="-0.9675925925925987"
          y="-0.6071645415907732"
          width="2.9351851851851975"
          height="2.2143290831816543"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="19" />
        </filter>
        <filter
          id={id("blur-gold")}
          x="-2.108932461873626"
          y="-0.5432098765432098"
          width="5.217864923747252"
          height="2.0864197530864197"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="22" />
        </filter>
        <filter
          id={id("blur-gloss")}
          x="-1.8"
          y="-1.8"
          width="4.6"
          height="4.6"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="4.2" />
        </filter>
        <filter
          id={id("blur-deep")}
          x="-1.8"
          y="-1.8"
          width="4.6"
          height="4.6"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <filter
          id={id("blur-stir-a")}
          x="-1.8"
          y="-1.8"
          width="4.6"
          height="4.6"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter
          id={id("blur-stir-b")}
          x="-1.8"
          y="-1.8"
          width="4.6"
          height="4.6"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="8" />
        </filter>
        <filter
          id={id("blur-surge-a")}
          x="-2"
          y="-2"
          width="5"
          height="5"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="7.5" />
        </filter>
        <filter
          id={id("blur-surge-b")}
          x="-2"
          y="-2"
          width="5"
          height="5"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="8.5" />
        </filter>
        <filter
          id={id("blur-shimmer")}
          x="-2"
          y="-0.1"
          width="5"
          height="1.2"
          filterUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>

      <g mask={`url(#${id("bubble")})`}>
        <g filter={`url(#${id("liquid")})`}>
          {/* Oversized so the drifting gradient never exposes an edge. */}
          <rect x="-10" y="-10" width="72" height="72" fill={`url(#${id("aurora")})`} />

          <g className="fluid-veil fluid-veil--coral" filter={`url(#${id("blur-coral")})`}>
            <ellipse cx="51.306" cy="26.587" rx="22.457" ry="57.314" fill="#ff7a59" fillOpacity="0.58" />
          </g>
          <g className="fluid-veil fluid-veil--lilac" filter={`url(#${id("blur-lilac")})`}>
            <ellipse cx="54.633" cy="25.405" rx="16.548" ry="46.684" fill="#f472b6" fillOpacity="0.5" />
          </g>
          <g className="fluid-veil fluid-veil--cream" filter={`url(#${id("blur-cream")})`}>
            <ellipse cx="41.238" cy="27.795" rx="18.907" ry="30.134" fill="#fff6f2" fillOpacity="0.85" />
          </g>
          <g className="fluid-veil fluid-veil--gold" filter={`url(#${id("blur-gold")})`}>
            <ellipse cx="53.702" cy="26" rx="10.046" ry="39" fill="#ffb86b" fillOpacity="0.36" />
          </g>

          {/* Defined gloss + deep blobs: give the displacement something with
              an edge to bend, so the liquid reads as liquid. Token colours. */}
          <g className="fluid-veil fluid-veil--gloss" filter={`url(#${id("blur-gloss")})`}>
            <ellipse cx="19.6" cy="18.6" rx="7.2" ry="10.4" fill="var(--aurora-6)" fillOpacity="0.72" />
          </g>
          <g className="fluid-veil fluid-veil--deep" filter={`url(#${id("blur-deep")})`}>
            <ellipse cx="31.2" cy="34.2" rx="8.4" ry="10.6" fill="var(--aurora-1)" fillOpacity="0.44" />
          </g>

          {/* Stirred layer: hidden at rest, fades in on hover / focus-visible. */}
          <g className="fluid-stir">
            <rect x="-10" y="-10" width="72" height="72" fill={`url(#${id("aurora-stir")})`} />
            <g className="fluid-veil fluid-veil--stir-a" filter={`url(#${id("blur-stir-a")})`}>
              <ellipse cx="17.5" cy="33" rx="11" ry="15" fill="var(--aurora-6)" fillOpacity="0.58" />
            </g>
            <g className="fluid-veil fluid-veil--stir-b" filter={`url(#${id("blur-stir-b")})`}>
              <ellipse cx="35" cy="17" rx="10" ry="14" fill="var(--aurora-1)" fillOpacity="0.4" />
            </g>
          </g>
        </g>

        {/* Click / Enter / Space surge: keyed so every activation restarts it
            cleanly; everything stays clipped inside the bubble mask. */}
        {surge && (
          <g key={agitation} className="fluid-surge" filter={`url(#${id("surge-warp")})`}>
            <rect x="-10" y="-10" width="72" height="72" fill={`url(#${id("aurora-surge")})`} />
            <g className="fluid-veil fluid-veil--surge-a" filter={`url(#${id("blur-surge-a")})`}>
              <ellipse cx="16" cy="30" rx="12" ry="16" fill="var(--aurora-6)" fillOpacity="0.58" />
            </g>
            <g className="fluid-veil fluid-veil--surge-b" filter={`url(#${id("blur-surge-b")})`}>
              <ellipse cx="36" cy="22" rx="10.5" ry="15" fill="var(--aurora-1)" fillOpacity="0.44" />
            </g>
            <g transform="rotate(24 26 26)">
              <rect
                className="fluid-shimmer"
                x="2"
                y="-18"
                width="7"
                height="88"
                fill="var(--aurora-6)"
                fillOpacity="0.92"
                filter={`url(#${id("blur-shimmer")})`}
              />
              <rect
                className="fluid-shimmer fluid-shimmer--late"
                x="2"
                y="-18"
                width="4"
                height="88"
                fill="var(--aurora-5)"
                fillOpacity="0.8"
                filter={`url(#${id("blur-shimmer")})`}
              />
            </g>
          </g>
        )}
      </g>
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Interactive hero                                                          */
/* -------------------------------------------------------------------------- */

const STEAM_CALM = [0, 1, 2, 3];
const STEAM_STIR = [0, 1, 2];
const STEAM_SURGE = [0, 1, 2, 3];

/** Must match the CSS surge / steam-window animations (1400ms). */
const AGITATION_MS = 1400;

/** Tracks the compact breakpoint (< 640px) so the hero mark can scale down. */
function useCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 639px)").matches
      : false,
  );
  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const onChange = () => setCompact(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return compact;
}

/**
 * Accessible hero button around the living Berry Bubble (Quiet Aurora).
 * The mark's outer shape, size and position never change:
 * - hover / focus-visible (CSS only): the liquid inside stirs — a faster aurora
 *   current and stir veils fade in, steam gets faster and denser, the halo and
 *   liquid brighten. No transform, lift or scale.
 * - click (pointer) or Enter / Space (native button activation): a keyed
 *   1.4s internal surge (turbulence warp + wave gradient + swirling blobs +
 *   in-mask shimmer), a short steam wave and a soft glow flash, settling back
 *   to idle. Rapid clicks restart it cleanly; the timer is cleaned up.
 * - reduced motion: no surge, no steam wave; click only flashes a brief
 *   brightness pulse (`data-pulse`). Hover/focus only gently brighten.
 */
export function FluidMarkButton({
  size = 188,
  compactSize = 148,
  label,
  className,
  style,
}: {
  size?: number;
  compactSize?: number;
  label: string;
  className?: string;
  style?: CSSProperties;
}) {
  const reduceMotion = useReducedMotion() === true;
  const compact = useCompactViewport();
  const markSize = compact ? compactSize : size;

  const [agitation, setAgitation] = useState(0);
  const [agitating, setAgitating] = useState(false);
  const [pulse, setPulse] = useState(false);
  const surgeTimerRef = useRef<number | undefined>(undefined);
  const pulseTimerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      if (surgeTimerRef.current !== undefined) window.clearTimeout(surgeTimerRef.current);
      if (pulseTimerRef.current !== undefined) window.clearTimeout(pulseTimerRef.current);
    },
    [],
  );

  function handleClick() {
    if (reduceMotion) {
      setPulse(true);
      if (pulseTimerRef.current !== undefined) window.clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = window.setTimeout(() => {
        setPulse(false);
        pulseTimerRef.current = undefined;
      }, 180);
      return;
    }
    setAgitation((n) => n + 1);
    setAgitating(true);
    if (surgeTimerRef.current !== undefined) window.clearTimeout(surgeTimerRef.current);
    surgeTimerRef.current = window.setTimeout(() => {
      setAgitating(false);
      surgeTimerRef.current = undefined;
    }, AGITATION_MS);
  }

  const surging = agitating && agitation > 0 && !reduceMotion;

  return (
    <button
      type="button"
      aria-label={label}
      data-agitating={surging ? "true" : undefined}
      data-pulse={pulse ? "true" : undefined}
      className={cn(
        "fluid-mark-btn focus-aura relative inline-flex shrink-0 items-center justify-center rounded-full outline-none",
        className,
      )}
      style={{ touchAction: "manipulation", ...style }}
      onClick={handleClick}
    >
      <span
        aria-hidden="true"
        className="fluid-mark-stage"
        style={{ width: markSize, height: markSize, fontSize: markSize }}
      >
        <span className="fluid-mark-halo" />

        {/* Soft glow flash behind the mark while the click surge plays (opacity only). */}
        {surging && <span key={`burst-${agitation}`} className="fluid-mark-burst" />}

        <span className="fluid-mark-steam fluid-mark-steam--calm">
          {STEAM_CALM.map((i) => (
            <i key={i} />
          ))}
        </span>
        <span className="fluid-mark-steam fluid-mark-steam--stir">
          {STEAM_STIR.map((i) => (
            <i key={i} />
          ))}
        </span>
        {surging && (
          <span key={`steam-${agitation}`} className="fluid-mark-steam fluid-mark-steam--surge">
            {STEAM_SURGE.map((i) => (
              <i key={i} />
            ))}
          </span>
        )}

        <span className="fluid-mark-body">
          <span className="fluid-mark-liquid">
            <FluidBrandMark
              size={markSize}
              agitation={surging ? agitation : 0}
              reducedMotion={reduceMotion}
            />
          </span>
        </span>
      </span>
    </button>
  );
}
