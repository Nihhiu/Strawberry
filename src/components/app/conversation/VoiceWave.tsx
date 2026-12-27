import { useEffect, useRef, type JSX, type MutableRefObject } from "react";

/**
 * VoiceWave — aurora de vapor reativa ao nível de voz.
 * Mantém a API original: levelRef, paused e active.
 * As cores vêm de --aurora-1..8, com --accent-berry como alternativa.
 * Com movimento reduzido, a composição é fixa e atualizada por polling.
 */
const MAX_DPR = 2;
const REDUCED_POLL_MS = 150;
const REDUCED_LEVEL_EPSILON = 0.02;
const FIXED_PHASE = 1.3;
type RGB = { r: number; g: number; b: number };
type Props = { levelRef: MutableRefObject<number>; paused: boolean; active: boolean };

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}
function parseColor(raw: string): RGB | null {
  const value = raw.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex) {
    const s = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
    const n = parseInt(s, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
  if (!rgb) return null;
  const parts = rgb[1].replace("/", " ").split(/[\s,]+/).filter(Boolean);
  const channels = parts.slice(0, 3).map(s => {
    const n = parseFloat(s);
    return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(255, s.endsWith("%") ? n * 2.55 : n))) : NaN;
  });
  return channels.length === 3 && channels.every(Number.isFinite)
    ? { r: channels[0], g: channels[1], b: channels[2] } : null;
}
function resolveColors(canvas: HTMLCanvasElement): RGB[] {
  const own = getComputedStyle(canvas);
  const root = getComputedStyle(document.documentElement);
  const read = (name: string) => {
    const value = own.getPropertyValue(name).trim();
    return value && !value.includes("var(") ? value : root.getPropertyValue(name).trim();
  };
  const colors: RGB[] = [];
  for (let i = 1; i <= 8; i++) {
    const color = parseColor(read(`--aurora-${i}`));
    if (color) colors.push(color);
  }
  if (!colors.length) {
    const accent = parseColor(read("--accent-berry"));
    if (accent) colors.push(accent);
  }
  return colors;
}
function colorAt(colors: RGB[], u: number): RGB {
  const pos = clamp01(u) * (colors.length - 1);
  const i = Math.floor(pos);
  const a = colors[i];
  const b = colors[Math.min(i + 1, colors.length - 1)];
  const f = pos - i;
  return {
    r: Math.round(a.r + (b.r - a.r) * f),
    g: Math.round(a.g + (b.g - a.g) * f),
    b: Math.round(a.b + (b.b - a.b) * f),
  };
}
function perfOff(): boolean {
  return document.documentElement.getAttribute("data-perf-typing") === "off";
}

export function VoiceWave(props: Props): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  useEffect(() => { propsRef.current = props; });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const motionQuery = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduced = motionQuery?.matches ?? false;
    let width = 0;
    let height = 0;
    let colors: RGB[] = [];
    let level = 0;
    let phase = 0;
    let previous = 0;
    let lastReducedLevel = -1;
    let cleared = false;
    let raf = 0;
    let timer = 0;
    let stopped = false;

    function clear() {
      ctx!.clearRect(0, 0, width, height);
      cleared = true;
    }
    function target(): number {
      return propsRef.current.paused ? 0 : clamp01(propsRef.current.levelRef.current);
    }
    function draw(value: number, t: number) {
      clear();
      if (!width || !height || !colors.length) return;
      cleared = false;
      const strength = clamp01(value);
      // Em silêncio permanece uma névoa discreta. A voz expande o vapor,
      // sobretudo na vertical; o brilho varia menos do que a sua forma.
      const baseline = height * 0.79;
      const horizontalRadius = Math.max(24, width * 0.28);
      const verticalRadius = Math.max(5, height * (0.09 + strength * 0.30));
      ctx!.save();
      for (let i = 0; i < 4; i++) {
        const offset = i * 2.1;
        const u = 0.18 + i * 0.21;
        const driftX = reduced ? 0 : Math.sin(t * (0.24 + i * 0.025) + offset) * width * 0.065;
        const driftY = reduced ? 0 : Math.sin(t * (0.34 + i * 0.03) + offset) * height * 0.035;
        const x = width * u + driftX;
        const y = baseline - strength * height * 0.12 + driftY;
        const color = colorAt(colors, u);
        const rgba = (alpha: number) => `rgba(${color.r},${color.g},${color.b},${alpha})`;
        ctx!.save();
        ctx!.translate(x, y);
        ctx!.scale(1, verticalRadius / horizontalRadius);
        const gradient = ctx!.createRadialGradient(0, 0, 0, 0, 0, horizontalRadius);
        gradient.addColorStop(0, rgba(0.19 + strength * 0.10));
        gradient.addColorStop(0.42, rgba(0.12 + strength * 0.07));
        gradient.addColorStop(1, rgba(0));
        ctx!.fillStyle = gradient;
        ctx!.fillRect(-horizontalRadius, -horizontalRadius, horizontalRadius * 2, horizontalRadius * 2);
        ctx!.restore();
      }
      ctx!.restore();
    }
    function resize() {
      const rect = canvas!.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const w = Math.max(1, Math.round(width * dpr));
      const h = Math.max(1, Math.round(height * dpr));
      if (canvas!.width !== w || canvas!.height !== h) {
        canvas!.width = w;
        canvas!.height = h;
      }
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      colors = resolveColors(canvas!);
      if (!propsRef.current.active || perfOff()) clear();
      else draw(reduced ? target() : level, reduced ? FIXED_PHASE : phase);
      lastReducedLevel = -1;
    }
    function tick(now: number) {
      raf = 0;
      if (stopped || reduced || document.hidden) return;
      if (perfOff() || !propsRef.current.active) {
        if (!cleared) clear();
        previous = now;
      } else {
        const dt = previous ? Math.min(0.05, Math.max(0, (now - previous) / 1000)) : 0;
        previous = now;
        if (!propsRef.current.paused) phase += dt;
        const next = target();
        // Ataque rápido, libertação mais lenta; independente dos FPS.
        const tau = next > level ? 0.08 : 0.45;
        level += (next - level) * (1 - Math.exp(-dt / tau));
        draw(level, phase);
      }
      raf = requestAnimationFrame(tick);
    }
    function poll() {
      if (perfOff() || !propsRef.current.active) {
        if (!cleared) clear();
        return;
      }
      const next = target();
      if (!cleared && Math.abs(next - lastReducedLevel) <= REDUCED_LEVEL_EPSILON) return;
      level = next;
      draw(next, FIXED_PHASE);
      lastReducedLevel = next;
    }
    function stopLoops() {
      if (raf) cancelAnimationFrame(raf);
      if (timer) window.clearInterval(timer);
      raf = 0;
      timer = 0;
    }
    function start() {
      stopLoops();
      previous = 0;
      if (stopped || document.hidden || !propsRef.current.active) {
        if (!propsRef.current.active) clear();
        return;
      }
      if (reduced) {
        lastReducedLevel = -1;
        poll();
        timer = window.setInterval(poll, REDUCED_POLL_MS);
      } else {
        raf = requestAnimationFrame(tick);
      }
    }
    function onMotion() { reduced = motionQuery?.matches ?? false; start(); }
    function onVisibility() { start(); }
    resize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    if (!observer) window.addEventListener("resize", resize);
    motionQuery?.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      stopped = true;
      stopLoops();
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", resize);
      motionQuery?.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [props.active]);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
}