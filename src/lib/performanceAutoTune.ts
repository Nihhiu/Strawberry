import {
  PERFORMANCE_SETTINGS_STORAGE_KEY,
  applyPerformanceToDocument,
  usePerformanceSettings,
  type PerformancePresetId,
  type PerformanceTier,
} from "./performanceSettings";

/** Incrementar quando a heurística de deteção mudar para reavaliar instalações novas. */
export const AUTO_TUNE_VERSION = 1;

export type DeviceAssessment = {
  tier: PerformanceTier;
  preset: PerformancePresetId;
  cores: number | null;
  memoryGb: number | null;
  gpuRenderer: string | null;
  softwareGpu: boolean;
  reducedMotion: boolean;
};

const TIER_PRESET: Record<PerformanceTier, PerformancePresetId> = {
  unassessed: "off",
  capable: "off",
  modest: "light",
  weak: "balanced",
  veryWeak: "max",
};

const SOFTWARE_GPU_PATTERN =
  /swiftshader|llvmpipe|softpipe|software\s*(rasterizer|renderer)|basic\s*render|microsoft\s*basic/i;

function detectSoftwareGpu(): { renderer: string | null; software: boolean } {
  if (typeof document === "undefined") return { renderer: null, software: false };
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = document.createElement("canvas");
    const gl =
      (canvas.getContext("webgl") as WebGLRenderingContext | null) ??
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
    if (!gl) return { renderer: null, software: true };
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = debugInfo
      ? (gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) as string | null)
      : (gl.getParameter(gl.RENDERER) as string | null);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return {
      renderer: typeof renderer === "string" ? renderer : null,
      software: typeof renderer === "string" && SOFTWARE_GPU_PATTERN.test(renderer),
    };
  } catch {
    return { renderer: null, software: false };
  } finally {
    canvas?.remove();
  }
}

/**
 * Avalia o computador por escalões, começando pelas reduções menos visíveis:
 * leve → animações ambiente; equilibrado → + brilho de digitação e refração;
 * máximo → + desfoques de fundo. Só o desempenho visual é ajustado.
 */
export function assessDevice(): DeviceAssessment {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const cores = nav && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : null;
  const deviceMemory = (nav as (Navigator & { deviceMemory?: number }) | null)
    ?.deviceMemory;
  const memoryGb =
    typeof deviceMemory === "number" && Number.isFinite(deviceMemory)
      ? deviceMemory
      : null;
  const reducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { renderer, software } = detectSoftwareGpu();

  let tier: PerformanceTier = "capable";
  if (software || (cores !== null && cores <= 2) || (memoryGb !== null && memoryGb <= 2)) {
    tier = "veryWeak";
  } else if (
    (cores !== null && cores <= 4) ||
    (memoryGb !== null && memoryGb <= 4)
  ) {
    tier = "weak";
  } else if ((cores !== null && cores <= 6) || reducedMotion) {
    tier = "modest";
  }

  return {
    tier,
    preset: TIER_PRESET[tier],
    cores,
    memoryGb,
    gpuRenderer: renderer,
    softwareGpu: software,
    reducedMotion,
  };
}

function applyAssessment(assessment: DeviceAssessment, noticePending: boolean) {
  const store = usePerformanceSettings.getState();
  store.setPreset(assessment.preset);
  usePerformanceSettings.getState().markAutoTune({
    version: AUTO_TUNE_VERSION,
    tier: assessment.tier,
    noticePending: noticePending && assessment.tier !== "capable",
  });
  applyPerformanceToDocument(usePerformanceSettings.getState());
  return assessment;
}

function readSavedPerformanceState(): Record<string, unknown> | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(PERFORMANCE_SETTINGS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: unknown } | null;
    if (!parsed || typeof parsed.state !== "object" || parsed.state === null) return null;
    return parsed.state as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Corre uma única vez antes do primeiro render. Instalações novas recebem o
 * preset adequado ao computador; instalações anteriores mantêm as escolhas do
 * utilizador e só ganham o marcador de versão.
 */
export function initPerformanceAutoTune(): DeviceAssessment | null {
  const state = usePerformanceSettings.getState();
  if (state.autoTuneVersion >= AUTO_TUNE_VERSION) {
    applyPerformanceToDocument(state);
    return null;
  }

  const saved = readSavedPerformanceState();
  if (saved) {
    // Instalação anterior a esta versão: nunca sobrepor escolhas manuais.
    usePerformanceSettings.getState().markAutoTune({
      version: AUTO_TUNE_VERSION,
      tier: "unassessed",
      noticePending: false,
    });
    applyPerformanceToDocument(usePerformanceSettings.getState());
    return null;
  }

  return applyAssessment(assessDevice(), true);
}

/** Reavaliação explícita em Settings → Aparência → Desempenho visual; substitui o preset atual. */
export function reassessPerformance(): DeviceAssessment {
  return applyAssessment(assessDevice(), false);
}
