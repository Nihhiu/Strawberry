import {
  useCallback, useEffect, useRef, useState,
  type JSX, type MutableRefObject,
} from "react";

/**
 * VoiceWave — fixed dot-grid wave filling the voice recording bar. Columns are
 * fixed in space (~8px); the phase of a sine envelope travels instead, so no
 * history buffer. Height = smoothedLevel × travellingWave(u,t) × edgeWindow(u).
 * Silence draws only the dim baseline row; paused freezes phase and decays to
 * baseline. Reduced motion polls at 150ms with a fixed phase (no rAF loop).
 * `data-perf-typing="off"` on the root suppresses all drawing.
 */
const COLUMN_SPACING_PX = 8;
const ROW_SPACING_PX = 6.5;
const BASELINE_INSET_PX = 7;
const MAX_FIELD_HEIGHT_FRACTION = 0.65;
const MIN_DOT_RADIUS_PX = 1.4;
const MAX_DOT_RADIUS_PX = 2.3;
const MAX_DPR = 2;
const FIXED_PHASE = 1.3;
const REDUCED_POLL_MS = 150;
const REDUCED_LEVEL_EPSILON = 0.02;
const TWO_PI = Math.PI * 2;

interface RgbColor { r: number; g: number; b: number }
interface GridState { cssW: number; cssH: number; xs: number[]; us: number[]; colors: RgbColor[] }

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}
function lerp(a: number, b: number, f: number): number { return a + (b - a) * f; }
function smoothstep(start: number, end: number, x: number): number {
  const t = clamp01((x - start) / (end - start));
  return t * t * (3 - 2 * t);
}
/** Edge taper: up over [0.06, 0.22], down over [0.78, 0.94], floored at 0.15. */
function windowFn(u: number): number {
  const taper = smoothstep(0.06, 0.22, u) * (1 - smoothstep(0.78, 0.94, u));
  return 0.15 + 0.85 * taper;
}
/** Travelling wave in ~[-1, 1]; weights sum to 1.0, so already normalised. */
function waveHeight(u: number, t: number): number {
  return Math.sin(u * 5.2 - t * 2.6) * 0.5
    + Math.sin(u * 11.7 - t * 4.1 + 1.7) * 0.3
    + Math.sin(u * 23.9 - t * 6.3) * 0.2;
}
function parseChannel(token: string): number | null {
  const isPercent = token.endsWith("%");
  const value = Number.parseFloat(isPercent ? token.slice(0, -1) : token);
  if (!Number.isFinite(value)) return null;
  const scaled = isPercent ? (value / 100) * 255 : value;
  return Math.round(Math.min(255, Math.max(0, scaled)));
}
/** #rgb/#rrggbb and rgb()/rgba() only (alpha ignored; applied per dot later).
 *  Anything else (var(...), color-mix(), oklch(), named) returns null. */
function parseColor(raw: string): RgbColor | null {
  const value = raw.trim().toLowerCase();
  if (!value || value.includes("var(")) return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex) {
    const body = hex[1] ?? "";
    const full = body.length === 3 ? body.replace(/./g, (c) => c + c) : body;
    const int = Number.parseInt(full, 16);
    return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 };
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(value);
  if (!fn) return null;
  const parts = (fn[1] ?? "").replace("/", " ").split(/[\s,]+/).filter(Boolean);
  const r = parseChannel(parts[0] ?? "");
  const g = parseChannel(parts[1] ?? "");
  const b = parseChannel(parts[2] ?? "");
  return r === null || g === null || b === null ? null : { r, g, b };
}
function lerpColor(a: RgbColor, b: RgbColor, f: number): RgbColor {
  return { r: Math.round(lerp(a.r, b.r, f)), g: Math.round(lerp(a.g, b.g, f)), b: Math.round(lerp(a.b, b.b, f)) };
}
function colorAt(stops: readonly RgbColor[], u: number): RgbColor | null {
  const first = stops[0];
  if (!first) return null;
  if (stops.length === 1) return first;
  const pos = clamp01(u) * (stops.length - 1);
  const lo = Math.floor(pos);
  const loColor = stops[lo];
  const hiColor = stops[lo + 1];
  if (!loColor || !hiColor) return stops[stops.length - 1] ?? first;
  return lerpColor(loColor, hiColor, pos - lo);
}
/** --aurora-1..8 via the canvas, falling back once to documentElement when a
 *  value is empty or still contains var(. Unparseable stops drop out; if none
 *  survive, a single --accent-berry stop is used. Empty => skip drawing. */
function resolveStopColors(canvas: HTMLCanvasElement): RgbColor[] {
  const canvasStyle = getComputedStyle(canvas);
  const rootStyle = getComputedStyle(document.documentElement);
  const readVar = (name: string): string => {
    const own = canvasStyle.getPropertyValue(name).trim();
    return own && !own.includes("var(") ? own : rootStyle.getPropertyValue(name).trim();
  };
  const stops: RgbColor[] = [];
  for (let i = 1; i <= 8; i++) {
    const parsed = parseColor(readVar(`--aurora-${i}`));
    if (parsed) stops.push(parsed);
  }
  if (stops.length === 0) {
    const accent = parseColor(readVar("--accent-berry"));
    if (accent) stops.push(accent);
  }
  return stops;
}
function isPerfTypingOff(): boolean {
  return document.documentElement.getAttribute("data-perf-typing") === "off";
}
function clearCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
}

export function VoiceWave(props: {
  levelRef: MutableRefObject<number>;
  paused: boolean;
  active: boolean;
}): JSX.Element {
  const { active } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  const gridRef = useRef<GridState>({ cssW: 0, cssH: 0, xs: [], us: [], colors: [] });
  const smoothedRef = useRef(0);
  const phaseRef = useRef(0);
  const lastTimeRef = useRef(0);
  const lastRenderedRef = useRef(-1);
  const perfClearedRef = useRef(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    typeof window === "undefined" || typeof window.matchMedia !== "function"
      ? false
      : window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Latest-props mirror (declared first, commits first): loops read
  // paused/levelRef through this ref instead of stale render closures.
  useEffect(() => { propsRef.current = props; });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    setReducedMotion(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const readTargetLevel = useCallback((): number => {
    const { levelRef, paused } = propsRef.current;
    return paused ? 0 : clamp01(levelRef.current);
  }, []);

  const drawFrame = useCallback((level: number, t: number): void => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const grid = gridRef.current;
    ctx.clearRect(0, 0, grid.cssW, grid.cssH);
    perfClearedRef.current = false;
    if (grid.cssW <= 0 || grid.cssH <= 0 || grid.xs.length === 0) return;
    const yBase = grid.cssH - BASELINE_INSET_PX;
    const maxRows = Math.max(1, Math.floor((grid.cssH * MAX_FIELD_HEIGHT_FRACTION) / ROW_SPACING_PX));
    const safeLevel = clamp01(level);
    for (let i = 0; i < grid.xs.length; i++) {
      const x = grid.xs[i] ?? 0;
      const u = grid.us[i] ?? 0;
      const color = grid.colors[i];
      if (!color) continue;
      const hFrac = clamp01(safeLevel * (0.55 + 0.45 * waveHeight(u, t)) * windowFn(u));
      const dotCount = Math.max(1, Math.round(hFrac * maxRows));
      for (let j = 0; j < dotCount; j++) {
        const f = j / maxRows;
        // Base dot (incl. silence) alpha 0.3, rising to 1.0 at the field top.
        const alpha = 0.3 + 0.7 * Math.pow(f, 0.8);
        const radius = lerp(MIN_DOT_RADIUS_PX, MAX_DOT_RADIUS_PX, f);
        ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, yBase - j * ROW_SPACING_PX, radius, 0, TWO_PI);
        ctx.fill();
      }
    }
  }, []);

  const resizeCanvas = useCallback((): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { width: cssW, height: cssH } = rect;
    if (!(cssW > 0) || !(cssH > 0)) {
      gridRef.current = { cssW: 0, cssH: 0, xs: [], us: [], colors: [] };
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
    const stops = resolveStopColors(canvas);
    const xs: number[] = [];
    const us: number[] = [];
    const colors: RgbColor[] = [];
    for (let x = COLUMN_SPACING_PX / 2; x < cssW; x += COLUMN_SPACING_PX) {
      const color = colorAt(stops, x / cssW);
      if (!color) continue;
      xs.push(x);
      us.push(x / cssW);
      colors.push(color);
    }
    if (xs.length === 0 && stops.length > 0) {
      const color = colorAt(stops, 0.5);
      if (color) { xs.push(cssW / 2); us.push(0.5); colors.push(color); }
    }
    gridRef.current = { cssW, cssH, xs, us, colors };
  }, []);

  // Sizing + stop colors refresh on mount/resize. Theme switches without a
  // resize are picked up on the next resize/remount (accepted caveat).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sync = () => {
      resizeCanvas();
      if (!propsRef.current.active || isPerfTypingOff()) {
        clearCanvas(canvas);
        perfClearedRef.current = true;
        return;
      }
      if (reducedMotion) {
        const target = readTargetLevel();
        smoothedRef.current = target;
        drawFrame(target, FIXED_PHASE);
        lastRenderedRef.current = target;
      } else {
        drawFrame(smoothedRef.current, phaseRef.current);
      }
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [drawFrame, readTargetLevel, reducedMotion, resizeCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!active) {
      clearCanvas(canvas);
      perfClearedRef.current = true;
      return;
    }
    if (reducedMotion) {
      // No rAF: poll sparsely, redraw fixed-phase only on material change.
      // Smoothing is instant per poll (a sparse poll has no frames to ease).
      lastRenderedRef.current = -1;
      const poll = () => {
        if (isPerfTypingOff()) {
          if (!perfClearedRef.current) { clearCanvas(canvas); perfClearedRef.current = true; }
          return;
        }
        const wasCleared = perfClearedRef.current;
        const target = readTargetLevel();
        smoothedRef.current = target;
        if (!wasCleared && Math.abs(target - lastRenderedRef.current) <= REDUCED_LEVEL_EPSILON) return;
        drawFrame(target, FIXED_PHASE);
        lastRenderedRef.current = target;
      };
      poll();
      const interval = window.setInterval(poll, REDUCED_POLL_MS);
      return () => window.clearInterval(interval);
    }
    let rafId = 0;
    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      if (isPerfTypingOff()) {
        if (!perfClearedRef.current) { clearCanvas(canvas); perfClearedRef.current = true; }
        lastTimeRef.current = now;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;
      if (!propsRef.current.paused) phaseRef.current += dt;
      const target = readTargetLevel();
      const smoothed = smoothedRef.current;
      const rate = target > smoothed ? 0.35 : 0.07;
      smoothedRef.current = smoothed + (target - smoothed) * rate;
      drawFrame(smoothedRef.current, phaseRef.current);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, drawFrame, readTargetLevel, reducedMotion]);

  return (
    <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
  );
}
