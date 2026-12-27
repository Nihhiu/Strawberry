import { useEffect, useRef } from "react";

const THEME_VARS = ["--aurora-1", "--aurora-3", "--aurora-8"] as const;
const EXTENT = 64;

/** Smoothstep C1: derivada zero nas pontas, sem bandas de Mach no fade. */
function smoothstep(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/**
 * Aurora à volta do host (.focus-gradient), só enquanto se escreve:
 * sem escrita recente a energia cai, o movimento abranda até parar e o
 * vapor desvanece (o rAF nem fica a correr). As cores vêm do tema
 * (--aurora-*) salvo se `colors` for passado. O anel é desvanecido no
 * canvas (feather interior/exterior) em vez de cortado por máscara, para
 * não se ver o limite do input. Decorativo (aria-hidden).
 */
export function FocusVapor({
  colors,
}: {
  colors?: readonly [string, string, string];
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    const canvas = canvasRef.current;
    const host = frame?.parentElement;
    const context = canvas?.getContext("2d");
    if (!frame || !canvas || !host || !context) return;

    // O canvas não resolve var(--x): usa-se a cor computada de um elemento
    // ligado ao DOM (o próprio canvas) para obter o valor resolvido do tema.
    function resolveThemeColors(): string[] {
      const resolved: string[] = [];
      for (const name of THEME_VARS) {
        canvas!.style.color = `var(${name})`;
        const value = window.getComputedStyle(canvas!).color.trim();
        if (value && !value.includes("var(")) resolved.push(value);
      }
      canvas!.style.color = "";
      if (resolved.length === THEME_VARS.length) return resolved;
      canvas!.style.color = "var(--brand)";
      const brand = window.getComputedStyle(canvas!).color.trim();
      canvas!.style.color = "";
      const fallback = brand && !brand.includes("var(") ? brand : "#ff2d55";
      while (resolved.length < THEME_VARS.length) resolved.push(fallback);
      return resolved;
    }

    let paintColors: readonly string[] = colors ?? resolveThemeColors();

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = preference.matches;
    let width = 1;
    let height = 1;
    let ratio = 1;
    let hostRadius = 22;
    let animation = 0;
    let previous = 0;
    let elapsed = 0;
    let focused = host.contains(document.activeElement);
    let lastInput = -Infinity;
    let energy = 0;
    let disposed = false;

    // Máscara de distância (SDF ao rect arredondado do host), pré-calculada
    // a cada resize e aplicada com destination-in: o alfa sobe de forma
    // C1 entre 12px dentro e 2px fora do host, fica cheio até 16px fora e
    // desce suavemente até zero a 44px — bem antes da borda do frame
    // (EXTENT 64), para o clip e o blur CSS junto à borda nunca cortarem
    // um fade ainda visível. Um fade curto demais (ex.: terminar a ~20px)
    // deixa um degrau/contorno percetível junto ao input.
    let maskCanvas: HTMLCanvasElement | null = null;
    function buildMask() {
      const maskWidth = Math.max(1, Math.round(width));
      const maskHeight = Math.max(1, Math.round(height));
      maskCanvas = document.createElement("canvas");
      maskCanvas.width = maskWidth;
      maskCanvas.height = maskHeight;
      const maskContext = maskCanvas.getContext("2d");
      if (!maskContext) return;
      const image = maskContext.createImageData(maskWidth, maskHeight);
      const centerX = width / 2;
      const centerY = height / 2;
      const halfWidth = Math.max(0, width / 2 - EXTENT);
      const halfHeight = Math.max(0, height / 2 - EXTENT);
      const radius = Math.min(hostRadius, halfWidth, halfHeight);
      const data = image.data;
      for (let y = 0; y < maskHeight; y++) {
        const qy = Math.abs(y - centerY) - (halfHeight - radius);
        for (let x = 0; x < maskWidth; x++) {
          const qx = Math.abs(x - centerX) - (halfWidth - radius);
          const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
          const distance = outside + Math.min(Math.max(qx, qy), 0) - radius;
          const alpha = smoothstep(-12, 2, distance)
            * (1 - smoothstep(16, 44, distance));
          const offset = (y * maskWidth + x) * 4;
          data[offset] = 255;
          data[offset + 1] = 255;
          data[offset + 2] = 255;
          data[offset + 3] = Math.round(alpha * 255);
        }
      }
      maskContext.putImageData(image, 0, 0);
    }

    function featherEdges() {
      if (!maskCanvas) return;
      context!.save();
      context!.globalCompositeOperation = "destination-in";
      context!.drawImage(maskCanvas, 0, 0, width, height);
      context!.restore();
    }

    // Três correntes independentes, sem pulsação global de opacidade.
    function paint() {
      context!.clearRect(0, 0, width, height);
      context!.globalCompositeOperation = "source-over";
      const time = reduced ? 0 : elapsed;
      for (let index = 0; index < 3; index++) {
        const phase = index * 2.094;
        const x = width * (0.5 + 0.32 * Math.sin(time * (0.18 + index * 0.023) + phase)
          + 0.07 * Math.sin(time * 0.113 + phase * 1.7));
        const y = height * (0.5 + 0.37 * Math.sin(time * (0.23 + index * 0.019) + phase + 1));
        const radius = Math.max(80, width * 0.36);
        const color = paintColors[index] ?? "#ff2d55";
        context!.save();
        context!.translate(x, y);
        context!.scale(1, Math.max(0.34, Math.min(0.7, height / width)));
        const gradient = context!.createRadialGradient(0, 0, 0, 0, 0, radius);
        gradient.addColorStop(0, color);
        gradient.addColorStop(0.34, color);
        gradient.addColorStop(1, "transparent");
        context!.globalAlpha = 0.5;
        context!.fillStyle = gradient;
        context!.fillRect(-radius, -radius, radius * 2, radius * 2);
        context!.restore();
      }
      featherEdges();
      frame!.style.opacity = String(reduced ? (focused ? 0.18 : 0) : energy * 0.6);
    }

    function resize() {
      const bounds = frame!.getBoundingClientRect();
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(width * ratio);
      canvas!.height = Math.round(height * ratio);
      context!.setTransform(ratio, 0, 0, ratio, 0, 0);
      const radius = Number.parseFloat(window.getComputedStyle(host!).borderTopLeftRadius);
      if (Number.isFinite(radius)) hostRadius = radius;
      buildMask();
      paint();
    }

    function tick(now: number) {
      animation = 0;
      if (disposed || reduced || document.hidden) return;
      const dt = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
      previous = now;
      // Desaparecimento rápido: a energia de escrita decai em ~650 ms (era
      // 1500 ms) e a inércia de descida é curta (0.65 s, era 1.7 s), pelo que
      // o vapor some em ~2 s após parar de escrever/perder o foco, em vez de
      // se arrastar por ~5 s. A subida mantém-se suave (0.45 s).
      const writing = focused ? Math.exp(-Math.max(0, now - lastInput) / 650) : 0;
      const target = writing;
      const inertia = target > energy ? 0.45 : 0.65;
      energy += (target - energy) * (1 - Math.exp(-dt / inertia));
      // A velocidade segue a energia: ao parar de escrever o fluxo abranda
      // até congelar, em vez de continuar a andar às voltas em idle.
      elapsed += dt * energy;
      paint();
      if (energy < 0.07 && writing < 0.12) {
        energy = 0;
        paint();
        return;
      }
      animation = window.requestAnimationFrame(tick);
    }

    function start() {
      if (!animation && !disposed && !reduced && !document.hidden) {
        previous = 0;
        animation = window.requestAnimationFrame(tick);
      }
    }
    function onInput(event: Event) {
      if (!(event.target instanceof HTMLElement)
        || !event.target.matches("textarea, input, [contenteditable]")) return;
      lastInput = performance.now();
      start();
    }
    function onFocus() {
      focused = true;
      if (reduced) paint();
      else start();
    }
    function onBlur(event: FocusEvent) {
      focused = event.relatedTarget instanceof Node && host!.contains(event.relatedTarget);
      if (reduced) paint();
    }
    function onPreference() {
      reduced = preference.matches;
      window.cancelAnimationFrame(animation);
      animation = 0;
      paint();
      start();
    }
    function onVisibility() {
      window.cancelAnimationFrame(animation);
      animation = 0;
      start();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(frame);
    const themeObserver = colors
      ? null
      : new MutationObserver(() => {
          paintColors = resolveThemeColors();
          paint();
        });
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-accent", "data-theme", "style"],
    });
    host.addEventListener("input", onInput);
    host.addEventListener("focusin", onFocus);
    host.addEventListener("focusout", onBlur);
    preference.addEventListener("change", onPreference);
    document.addEventListener("visibilitychange", onVisibility);
    resize();
    start();
    return () => {
      disposed = true;
      window.cancelAnimationFrame(animation);
      observer.disconnect();
      themeObserver?.disconnect();
      host.removeEventListener("input", onInput);
      host.removeEventListener("focusin", onFocus);
      host.removeEventListener("focusout", onBlur);
      preference.removeEventListener("change", onPreference);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [colors?.[0], colors?.[1], colors?.[2]]);

  return (
    <div
      ref={frameRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: -EXTENT,
        pointerEvents: "none",
        zIndex: 0,
        opacity: 0,
        overflow: "hidden",
        contain: "paint",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          filter: "blur(10px)",
        }}
      />
    </div>
  );
}
