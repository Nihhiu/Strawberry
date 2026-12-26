import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useReducedMotion } from "motion/react";
import { Menu, PanelLeftOpen } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { usePerformanceSettings } from "../../lib/performanceSettings";
import { IconButton } from "../ui/Button";

/** 9 stops of the Strawberry Aurora, driven by the theme tokens. */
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

/** The seven seed punch-outs of the Berry Bubble mask. */
const BERRY_SEEDS = [
  { cx: 26.000000000000114, cy: 17.98333333333335, rx: 1.3541666666666288, ry: 2.0583333333331666 },
  {
    cx: 21.34166666666664,
    cy: 21.937500000000085,
    rx: 1.2458333333333371,
    ry: 1.9499999999999034,
    transform: "matrix(0.927184, -0.374607, 0.374607, 0.927184, -6.663914, 9.592133)",
  },
  {
    cx: 30.65833333333336,
    cy: 21.937500000000114,
    rx: 1.2458333333332234,
    ry: 1.9499999999999318,
    transform: "matrix(0.927184, 0.374607, -0.374607, 0.927184, 10.450354, -9.887410)",
  },
  { cx: 26, cy: 26.433333333333167, rx: 1.408333333333303, ry: 2.2208333333335304 },
  {
    cx: 21.016666666666822,
    cy: 30.550000000000153,
    rx: 1.1374999999999886,
    ry: 1.8416666666666686,
    transform: "matrix(0.927184, -0.374607, 0.374607, 0.927184, -9.913879, 10.097515)",
  },
  {
    cx: 30.98333333333352,
    cy: 30.550000000000153,
    rx: 1.1374999999999886,
    ry: 1.8416666666666686,
    transform: "matrix(0.927184, 0.374607, -0.374607, 0.927184, 13.700318, -9.382028)",
  },
  { cx: 25.999999999999886, cy: 33.96249999999941, rx: 1.0833333333333712, ry: 1.7333333333333485 },
];

const MARK_SIZE = 112;
const VIEW_ORIGIN = 8;
const VIEW_SPAN = 36;
const AGITATION_MS = 1400;
const REST_TIME = 1.3;
const REST_GRADIENT_ANGLE = Math.sin(REST_TIME * 0.24) * 16 + Math.sin(REST_TIME * 0.57) * 3.5;
const STATIC_FILTER =
  "drop-shadow(0 8px 22px color-mix(in srgb, var(--aurora-1) 20%, transparent))";

/** Soft, radial token veils. Radial falloff keeps them feathered without a
 *  per-frame blur; the displacement filter gives their edges the liquid sway. */
const SOFT_BLOBS = [
  {
    key: "berry",
    color: "var(--aurora-1)",
    alpha: 0.9,
    rx: 10.5,
    ry: 14.5,
    orbitX: 7.2,
    orbitY: 8.4,
    speed: 0.42,
    phase: 2.5,
    lean: 22,
  },
  {
    key: "rose",
    color: "var(--aurora-8)",
    alpha: 0.8,
    rx: 8.8,
    ry: 12.5,
    orbitX: 7.8,
    orbitY: 8.2,
    speed: -0.35,
    phase: 5.2,
    lean: 20,
  },
  {
    key: "cream",
    color: "var(--aurora-6)",
    alpha: 0.87,
    rx: 5.8,
    ry: 8.4,
    orbitX: 6.4,
    orbitY: 6.6,
    speed: 0.5,
    phase: 0.6,
    lean: 16,
  },
  {
    key: "blush",
    color: "var(--aurora-4)",
    alpha: 0.78,
    rx: 7.6,
    ry: 11,
    orbitX: 6.8,
    orbitY: 7.4,
    speed: -0.3,
    phase: 3.7,
    lean: 24,
  },
] as const;

/** Two cream / rose gloss wisps that curl through the surface. */
const WISPS = [
  {
    key: "cream",
    d: "M-23 9 C-16 -17 3 17 10 -5 S23 -15 27 -6",
    stroke: "var(--aurora-6)",
    width: 1.2,
    alpha: 0.42,
    speed: 0.28,
    phase: 0.4,
    orbitX: 4.2,
    orbitY: 3.6,
  },
  {
    key: "rose",
    d: "M-19 13 C-11 -9 -3 -13 5 -5 S18 8 24 -9",
    stroke: "var(--aurora-8)",
    width: 1,
    alpha: 0.32,
    speed: -0.24,
    phase: 2.8,
    orbitX: 3.6,
    orbitY: 3.2,
  },
] as const;

/** Two hairline ripples; thin enough to read as liquid rings, not sonar. */
const RINGS = [
  { key: "cream", stroke: "var(--aurora-6)", reach: 24, width: 0.72, opacity: 0.68 },
  { key: "blush", stroke: "var(--aurora-4)", reach: 18, width: 0.58, opacity: 0.52 },
] as const;

/** One light seed per punched seed hole: the signature of a click. */
const LIGHT_SEEDS = [
  { angleJitter: 0.08, distance: 26, size: 0.86, delay: 0, alpha: 0.95, color: "var(--aurora-6)" },
  { angleJitter: -0.14, distance: 19, size: 0.7, delay: 0.03, alpha: 0.82, color: "var(--aurora-5)" },
  { angleJitter: 0.12, distance: 23, size: 0.78, delay: 0.05, alpha: 0.9, color: "var(--aurora-6)" },
  { angleJitter: -0.06, distance: 17, size: 0.72, delay: 0.02, alpha: 0.86, color: "var(--aurora-4)" },
  { angleJitter: 0.1, distance: 21, size: 0.76, delay: 0.06, alpha: 0.84, color: "var(--aurora-6)" },
  { angleJitter: -0.12, distance: 25, size: 0.68, delay: 0.04, alpha: 0.8, color: "var(--aurora-5)" },
  { angleJitter: 0.04, distance: 18, size: 0.66, delay: 0.07, alpha: 0.82, color: "var(--aurora-4)" },
].map(({ angleJitter, ...seed }, index) => ({
  ...seed,
  angle: (index / 7) * Math.PI * 2 - Math.PI / 2 + angleJitter,
  swirl: index % 2 === 0 ? 0.22 : -0.18,
}));

const clamp = (min: number, max: number, value: number) =>
  Math.min(max, Math.max(min, value));

const toViewPoint = (clientX: number, clientY: number, rect: DOMRect) => ({
  x: VIEW_ORIGIN + ((clientX - rect.left) / rect.width) * VIEW_SPAN,
  y: VIEW_ORIGIN + ((clientY - rect.top) / rect.height) * VIEW_SPAN,
});

function poseBlob(index: number, t: number, heat: number, px: number, py: number, pulse: number) {
  const blob = SOFT_BLOBS[index];
  const angle = t * blob.speed + blob.phase;
  const reach = 1 + pulse * 0.55;
  const x = 26 + Math.cos(angle) * blob.orbitX * reach + (px - 26) * heat * 0.34;
  const y = 26 + Math.sin(angle) * blob.orbitY * reach + (py - 26) * heat * 0.34;
  const rotation =
    Math.sin(angle * 0.9 + blob.phase) * blob.lean + pulse * (index % 2 === 0 ? 95 : -95);
  const scale = 1 + pulse * 0.18 + heat * 0.03;
  return `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rotation.toFixed(1)}) scale(${scale.toFixed(3)})`;
}

function poseWisp(index: number, t: number, heat: number, px: number, py: number, pulse: number) {
  const wisp = WISPS[index];
  const angle = t * wisp.speed + wisp.phase;
  const x = 26 + Math.sin(angle) * wisp.orbitX + (px - 26) * heat * 0.18;
  const y = 26 + Math.cos(angle) * wisp.orbitY + (py - 26) * heat * 0.18;
  const rotation = angle * 57.3 + Math.sin(t * 0.3 + index) * 14 + pulse * (index === 0 ? -85 : 70);
  const scale = 1 + pulse * 0.07;
  return `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rotation.toFixed(1)}) scale(${scale.toFixed(3)})`;
}

type MarkNodes = {
  gradient: SVGLinearGradientElement | null;
  noise: SVGFETurbulenceElement | null;
  warp: SVGFEDisplacementMapElement | null;
  blobs: Array<SVGGElement | null>;
  wisps: Array<SVGGElement | null>;
  follow: SVGGElement | null;
  burst: SVGGElement | null;
  bloom: SVGCircleElement | null;
  rings: Array<SVGCircleElement | null>;
  lightSeeds: Array<SVGEllipseElement | null>;
};

/**
 * Living Berry Bubble. Every moving layer — Aurora, veils, gloss, ripples and
 * light seeds — sits under the bubble mask, so nothing ever animates outside
 * the silhouette. Hover stirs the liquid; press / click blooms it.
 */
function LivingBerry({ label }: { label: string }) {
  const rawId = useId().replace(/:/g, "");
  const id = (name: string) => `empty-berry-${name}-${rawId}`;
  const reduceMotion = useReducedMotion() === true;
  const disableAmbientAnimations = usePerformanceSettings((s) => s.disableAmbientAnimations);
  const still = reduceMotion || disableAmbientAnimations;
  const rootRef = useRef<HTMLButtonElement>(null);

  const nodes = useRef<MarkNodes>({
    gradient: null,
    noise: null,
    warp: null,
    blobs: SOFT_BLOBS.map(() => null),
    wisps: WISPS.map(() => null),
    follow: null,
    burst: null,
    bloom: null,
    rings: RINGS.map(() => null),
    lightSeeds: LIGHT_SEEDS.map(() => null),
  });

  const pointer = useRef({ x: 26, y: 27, active: false });
  const position = useRef({ x: 26, y: 27, heat: 0 });
  const click = useRef({ start: -Infinity, x: 26, y: 27 });
  const keyboardFocus = useRef(false);
  const pulseTimer = useRef<number | undefined>(undefined);
  const [pulse, setPulse] = useState(false);

  useEffect(
    () => () => {
      if (pulseTimer.current !== undefined) window.clearTimeout(pulseTimer.current);
    },
    [],
  );

  useEffect(() => {
    const mark = nodes.current;
    let frame = 0;
    let lastNoise = -Infinity;
    let previous = performance.now();
    let clock = 0;

    const paint = (
      t: number,
      heat: number,
      px: number,
      py: number,
      progress: number,
      now: number,
    ) => {
      const visible = progress < 1;
      const pulseProgress = visible ? Math.sin(progress * Math.PI) : 0;
      const decay = visible ? (1 - progress) * (1 - progress) : 0;
      const eased = 1 - Math.pow(1 - progress, 3);

      const gradientAngle =
        Math.sin(t * 0.24) * 16 + Math.sin(t * 0.57) * 3.5 - pulseProgress * 11;
      mark.gradient?.setAttribute(
        "gradientTransform",
        `rotate(${gradientAngle.toFixed(2)} 26 26)`,
      );

      // feTurbulence is the expensive node: let the noise sea breathe at ~12 Hz
      // instead of recomputing it on every animation frame.
      if (now - lastNoise > 80) {
        lastNoise = now;
        const freqX = 0.032 + Math.sin(t * 0.37) * 0.006;
        const freqY = 0.044 + Math.cos(t * 0.29) * 0.007;
        mark.noise?.setAttribute("baseFrequency", `${freqX.toFixed(4)} ${freqY.toFixed(4)}`);
      }

      const warp = 4.6 + Math.sin(t * 0.58) * 1.3 + heat * 3.8 + decay * 19 + pulseProgress * 2.5;
      mark.warp?.setAttribute("scale", warp.toFixed(2));

      SOFT_BLOBS.forEach((_, index) => {
        mark.blobs[index]?.setAttribute(
          "transform",
          poseBlob(index, t, heat, px, py, pulseProgress),
        );
      });

      WISPS.forEach((_, index) => {
        mark.wisps[index]?.setAttribute(
          "transform",
          poseWisp(index, t, heat, px, py, pulseProgress),
        );
      });

      if (mark.follow) {
        mark.follow.setAttribute(
          "transform",
          `translate(${px.toFixed(2)} ${py.toFixed(2)}) rotate(${(t * 12).toFixed(1)})`,
        );
        const gloss = heat * (0.82 + Math.sin(t * 1.2) * 0.08) * (1 + pulseProgress * 0.15);
        mark.follow.setAttribute("opacity", clamp(0, 0.9, gloss).toFixed(3));
      }

      if (!mark.burst) return;
      if (!visible) {
        mark.burst.setAttribute("opacity", "0");
        return;
      }

      mark.burst.setAttribute("opacity", "1");
      mark.burst.setAttribute(
        "transform",
        `translate(${click.current.x.toFixed(2)} ${click.current.y.toFixed(2)})`,
      );

      if (mark.bloom) {
        mark.bloom.setAttribute("r", (1.2 + eased * 19).toFixed(2));
        mark.bloom.setAttribute("opacity", (Math.pow(1 - progress, 1.5) * 0.88).toFixed(3));
      }

      RINGS.forEach((ring, index) => {
        const node = mark.rings[index];
        if (!node) return;
        const q = clamp(0, 1, (progress - index * 0.07) / 0.86);
        const radius = 1.4 + (1 - Math.pow(1 - q, 3)) * ring.reach;
        node.setAttribute("r", radius.toFixed(2));
        node.setAttribute("opacity", q <= 0 ? "0" : (Math.pow(1 - q, 2) * ring.opacity).toFixed(3));
        node.setAttribute("stroke-width", (ring.width * (1 - q) + 0.1).toFixed(2));
      });

      LIGHT_SEEDS.forEach((seed, index) => {
        const node = mark.lightSeeds[index];
        if (!node) return;
        const q = clamp(0, 1, (progress - seed.delay) / 0.82);
        const travel = (1 - Math.pow(1 - q, 3)) * seed.distance;
        const angle = seed.angle + q * seed.swirl;
        const x = Math.cos(angle) * travel;
        const y = Math.sin(angle) * travel;
        const fade = q <= 0 ? 0 : Math.pow(1 - q, 1.7) * seed.alpha;
        const squash = 0.62 + fade * 0.38;
        node.setAttribute(
          "transform",
          `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${(angle * 57.3 + 90).toFixed(1)})`,
        );
        node.setAttribute("rx", (seed.size * 0.74 * squash).toFixed(2));
        node.setAttribute("ry", (seed.size * 1.25 * squash).toFixed(2));
        node.setAttribute("opacity", fade.toFixed(3));
      });
    };

    if (still) {
      // Static frame: keep lastNoise at 0 so feTurbulence is never mutated.
      lastNoise = 0;
      paint(REST_TIME, 0, 26, 27, 1, 0);
      return;
    }

    let onScreen = true;

    const canRun = () => !document.hidden && onScreen;

    const draw = (now: number) => {
      if (!canRun()) {
        frame = 0;
        return;
      }
      const dt = clamp(0, 0.05, Math.max(0, (now - previous) / 1000));
      previous = now;

      const pos = position.current;
      const target = pointer.current;
      const ease = 1 - Math.exp(-dt * 7.5);
      pos.x += ((target.active ? target.x : 26) - pos.x) * ease;
      pos.y += ((target.active ? target.y : 27) - pos.y) * ease;
      pos.heat += ((target.active ? 1 : 0) - pos.heat) * ease;
      clock += dt * (1 + pos.heat * 1.15);

      const age = now - click.current.start;
      const progress = age >= 0 && age < AGITATION_MS ? age / AGITATION_MS : 1;
      paint(clock, pos.heat, pos.x, pos.y, progress, now);
      frame = requestAnimationFrame(draw);
    };

    const wake = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!canRun()) return;
      previous = performance.now();
      draw(previous);
    };

    const observer =
      typeof IntersectionObserver !== "undefined" && rootRef.current
        ? new IntersectionObserver((entries) => {
            const entry = entries[entries.length - 1];
            const next = entry ? entry.isIntersecting : true;
            if (next === onScreen) return;
            onScreen = next;
            wake();
          })
        : null;
    if (observer && rootRef.current) observer.observe(rootRef.current);

    wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelAnimationFrame(frame);
      frame = 0;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [still]);

  const aimAt = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "touch") return;
    keyboardFocus.current = false;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = toViewPoint(event.clientX, event.clientY, rect);
    pointer.current = {
      x: clamp(16, 36, point.x),
      y: clamp(17, 38, point.y),
      active: true,
    };
  };

  const releasePointer = () => {
    if (!keyboardFocus.current) pointer.current.active = false;
  };

  const handleFocus = (event: ReactFocusEvent<HTMLButtonElement>) => {
    if (!event.currentTarget.matches(":focus-visible")) return;
    keyboardFocus.current = true;
    pointer.current = { x: 26, y: 27, active: true };
  };

  const handleBlur = () => {
    keyboardFocus.current = false;
    pointer.current.active = false;
  };

  const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (still) {
      setPulse(true);
      if (pulseTimer.current !== undefined) window.clearTimeout(pulseTimer.current);
      pulseTimer.current = window.setTimeout(() => {
        setPulse(false);
        pulseTimer.current = undefined;
      }, 160);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const point =
      event.detail === 0
        ? { x: 26, y: 27 }
        : toViewPoint(event.clientX, event.clientY, rect);
    click.current = {
      start: performance.now(),
      x: clamp(15, 37, point.x),
      y: clamp(16, 39, point.y),
    };
  };

  return (
    <button
      ref={rootRef}
      type="button"
      aria-label={label}
      className="focus-aura inline-flex size-40 shrink-0 cursor-pointer touch-manipulation select-none items-center justify-center rounded-full border-0 bg-transparent p-0 outline-none"
      onPointerEnter={aimAt}
      onPointerMove={aimAt}
      onPointerLeave={releasePointer}
      onPointerCancel={releasePointer}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onClick={handleClick}
    >
      <svg
        viewBox="8 8 36 36"
        width={MARK_SIZE}
        height={MARK_SIZE}
        aria-hidden="true"
        focusable="false"
        className="pointer-events-none block shrink-0"
        style={{ width: MARK_SIZE, height: MARK_SIZE, filter: STATIC_FILTER }}
      >
        <defs>
          <mask id={id("bubble")} maskUnits="userSpaceOnUse" x="0" y="0" width="52" height="52">
            <path
              d="M26,11.375C17.495849609375,11.375,10.8333740234375,17.279052734375,10.8333740234375,24.916748046875C10.8333740234375,29.1416015625,13.05419921875,32.770751953125,16.629150390625,35.0458984375L14.3541259765625,42.791748046875L22.8582763671875,38.783447265625C23.887451171875,38.94580078125,24.9166259765625,39,26,39C34.504150390625,39,41.1666259765625,33.095947265625,41.1666259765625,24.916748046875C41.1666259765625,17.279052734375,34.504150390625,11.375,26,11.375Z"
              fill="#fff"
            />
            <g fill="#000">
              {BERRY_SEEDS.map((seed, index) => (
                <ellipse
                  key={index}
                  cx={seed.cx}
                  cy={seed.cy}
                  rx={seed.rx}
                  ry={seed.ry}
                  transform={"transform" in seed ? seed.transform : undefined}
                />
              ))}
            </g>
          </mask>

          <linearGradient
            ref={(node) => {
              nodes.current.gradient = node;
            }}
            id={id("aurora")}
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="3.12"
            x2="52"
            y2="48.88"
            gradientTransform={`rotate(${REST_GRADIENT_ANGLE.toFixed(2)} 26 26)`}
          >
            {AURORA_STOPS.map(({ offset, token }) => (
              <stop key={offset} offset={offset} style={{ stopColor: token }} />
            ))}
          </linearGradient>

          {SOFT_BLOBS.map(({ key, color, alpha }) => (
            <radialGradient key={key} id={id(`blob-${key}`)}>
              <stop offset="0%" style={{ stopColor: color, stopOpacity: alpha }} />
              <stop offset="48%" style={{ stopColor: color, stopOpacity: alpha * 0.46 }} />
              <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
            </radialGradient>
          ))}

          <radialGradient id={id("gloss")}>
            <stop offset="0%" style={{ stopColor: "var(--aurora-6)", stopOpacity: 0.95 }} />
            <stop offset="54%" style={{ stopColor: "var(--aurora-5)", stopOpacity: 0.34 }} />
            <stop offset="100%" style={{ stopColor: "var(--aurora-5)", stopOpacity: 0 }} />
          </radialGradient>

          <radialGradient id={id("bloom")}>
            <stop offset="0%" style={{ stopColor: "var(--aurora-6)", stopOpacity: 0.95 }} />
            <stop offset="42%" style={{ stopColor: "var(--aurora-5)", stopOpacity: 0.55 }} />
            <stop offset="72%" style={{ stopColor: "var(--aurora-4)", stopOpacity: 0.28 }} />
            <stop offset="100%" style={{ stopColor: "var(--aurora-4)", stopOpacity: 0 }} />
          </radialGradient>

          <filter
            id={id("liquid")}
            filterUnits="userSpaceOnUse"
            x="-16"
            y="-16"
            width="84"
            height="84"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              ref={(node) => {
                nodes.current.noise = node;
              }}
              type="fractalNoise"
              baseFrequency="0.032 0.044"
              numOctaves="2"
              seed="7"
              result="noise"
            />
            <feDisplacementMap
              ref={(node) => {
                nodes.current.warp = node;
              }}
              in="SourceGraphic"
              in2="noise"
              scale="4.6"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>

          <filter id={id("mist")} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="0.55" />
          </filter>
        </defs>

        <g mask={`url(#${id("bubble")})`}>
          <g style={{ filter: pulse ? "brightness(1.1) saturate(1.05)" : undefined }}>
            <g filter={`url(#${id("liquid")})`}>
              <rect x="-14" y="-14" width="80" height="80" fill={`url(#${id("aurora")})`} />

              {SOFT_BLOBS.map((blob, index) => (
                <g
                  key={blob.key}
                  ref={(node) => {
                    nodes.current.blobs[index] = node;
                  }}
                  transform={poseBlob(index, REST_TIME, 0, 26, 27, 0)}
                >
                  <ellipse
                    rx={blob.rx}
                    ry={blob.ry}
                    fill={`url(#${id(`blob-${blob.key}`)})`}
                  />
                </g>
              ))}

              {WISPS.map((wisp, index) => (
                <g
                  key={wisp.key}
                  ref={(node) => {
                    nodes.current.wisps[index] = node;
                  }}
                  transform={poseWisp(index, REST_TIME, 0, 26, 27, 0)}
                >
                  <path
                    d={wisp.d}
                    fill="none"
                    stroke={wisp.stroke}
                    strokeWidth={wisp.width}
                    strokeLinecap="round"
                    opacity={wisp.alpha}
                    filter={`url(#${id("mist")})`}
                  />
                </g>
              ))}

              <g
                ref={(node) => {
                  nodes.current.follow = node;
                }}
                opacity="0"
              >
                <ellipse rx="6.8" ry="4.4" fill={`url(#${id("gloss")})`} />
                <ellipse
                  cx="-1.2"
                  cy="-0.9"
                  rx="3.2"
                  ry="1.7"
                  fill="var(--aurora-6)"
                  fillOpacity="0.7"
                />
              </g>
            </g>

            <g
              ref={(node) => {
                nodes.current.burst = node;
              }}
              opacity="0"
              transform="translate(26 27)"
            >
              <circle
                ref={(node) => {
                  nodes.current.bloom = node;
                }}
                r="1"
                fill={`url(#${id("bloom")})`}
              />

              {RINGS.map((ring, index) => (
                <circle
                  key={ring.key}
                  ref={(node) => {
                    nodes.current.rings[index] = node;
                  }}
                  r="1"
                  fill="none"
                  stroke={ring.stroke}
                  opacity="0"
                />
              ))}

              {LIGHT_SEEDS.map((seed, index) => (
                <ellipse
                  key={index}
                  ref={(node) => {
                    nodes.current.lightSeeds[index] = node;
                  }}
                  rx="0.5"
                  ry="0.8"
                  fill={seed.color}
                  opacity="0"
                />
              ))}
            </g>
          </g>
        </g>
      </svg>
    </button>
  );
}

/**
 * Quiet empty state — a living Berry Bubble over a calm canvas. No copy,
 * prompts or actions: the mark is the only thing here besides shell chrome.
 */
export function EmptyState({
  onOpenMobile,
  showExpandSidebar = false,
  onExpandSidebar,
}: {
  onOpenMobile?: () => void;
  showExpandSidebar?: boolean;
  onExpandSidebar?: () => void;
}) {
  const { t } = useI18n();

  return (
    <main
      aria-label={t("chat.emptyTitle")}
      className="relative flex min-w-0 flex-1 items-center justify-center bg-canvas p-8"
    >
      {/* Shell controls only — aligned with the conversation header buttons */}
      <div className="absolute left-4 top-[18px] flex items-center gap-2 md:left-6 md:top-[26px]">
        {onOpenMobile && (
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.openConversations")}
            tooltip={t("chat.openConversations")}
            onClick={onOpenMobile}
            className="md:hidden"
          >
            <Menu />
          </IconButton>
        )}
        {showExpandSidebar && onExpandSidebar && (
          <IconButton
            variant="panel"
            size="action"
            aria-label={t("chat.expandSidebar")}
            tooltip={t("chat.expandSidebar")}
            data-sidebar-toggle="expand"
            onClick={onExpandSidebar}
            className="hidden md:inline-flex"
          >
            <PanelLeftOpen />
          </IconButton>
        )}
      </div>

      <LivingBerry label={t("empty.markLabel")} />
    </main>
  );
}
