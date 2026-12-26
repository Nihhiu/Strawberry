import { supportsBackdropRefraction } from "./liquidOptics";
import { usePerformanceSettings } from "./performanceSettings";

/** Interruptor rápido da Aurora Lens (Phase 2). Pôr a false (ou
 *  `data-aurora-lens="off"` no <html>) degrada para o fallback CSS limpo
 *  sem tocar nas componentes. */
export const AURORA_LENS_ENABLED = true;

export type AuroraLensMode = "refract" | "fallback" | "off";

export function auroraLensMode(reduceMotion: boolean): AuroraLensMode {
  if (!AURORA_LENS_ENABLED || reduceMotion) return "off";
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (root.dataset.auroraLens === "off") return "off";
    if (
      root.dataset.perfRefraction === "off" ||
      usePerformanceSettings.getState().disableLiquidRefraction
    ) {
      return "fallback";
    }
  } else if (usePerformanceSettings.getState().disableLiquidRefraction) {
    return "fallback";
  }
  return supportsBackdropRefraction() ? "refract" : "fallback";
}
