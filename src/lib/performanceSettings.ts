import { create } from "zustand";
import { persist } from "zustand/middleware";

export const PERFORMANCE_SETTINGS_STORAGE_KEY = "strawberry-performance-v1";

export type PerformancePresetId = "off" | "light" | "balanced" | "max";
export type PerformanceProfile = PerformancePresetId | "custom";
export type PerformanceTier = "unassessed" | "capable" | "modest" | "weak" | "veryWeak";

export type PerformanceSettingsState = {
  /** Desliga o filtro SVG de refração do vidro líquido. */
  disableLiquidRefraction: boolean;
  /** Remove backdrop-filter e troca grandes blurs por gradientes leves. */
  disableBackdropBlur: boolean;
  /** Para animações decorativas contínuas (EmptyState, blobs, loops). */
  disableAmbientAnimations: boolean;
  /** Remove o brilho animado dos campos de texto. */
  disableTypingGlow: boolean;
  /** Mantém apenas o dicionário do idioma da interface no spellcheck. */
  spellcheckUiLanguageOnly: boolean;
  /** Suspende os processos dos bridges quando a app está oculta/minimizada. */
  suspendBridgesInBackground: boolean;
  /** Arranca o signal-cli com limites conservadores de memória JVM. */
  limitSignalMemory: boolean;
  /** Versão da última avaliação automática do computador. */
  autoTuneVersion: number;
  /** Perfil escolhido pela última avaliação automática. */
  autoTuneTier: PerformanceTier;
  /** Aviso pós-onboarding ainda por mostrar. */
  autoTuneNoticePending: boolean;
  setSetting: <K extends keyof PerformanceFlags>(key: K, value: PerformanceFlags[K]) => void;
  /** Aplica um preset (define os campos geridos por presets e preserva os restantes). */
  setPreset: (preset: PerformancePresetId) => void;
  /** Repõe a aparência original sem perder o registo da avaliação automática. */
  reset: () => void;
  markAutoTune: (input: {
    version: number;
    tier: PerformanceTier;
    noticePending: boolean;
  }) => void;
  dismissAutoTuneNotice: () => void;
};

export type PerformanceFlags = Pick<
  PerformanceSettingsState,
  | "disableLiquidRefraction"
  | "disableBackdropBlur"
  | "disableAmbientAnimations"
  | "disableTypingGlow"
  | "spellcheckUiLanguageOnly"
  | "suspendBridgesInBackground"
  | "limitSignalMemory"
>;

export const VISUAL_PERFORMANCE_KEYS = [
  "disableLiquidRefraction",
  "disableBackdropBlur",
  "disableAmbientAnimations",
  "disableTypingGlow",
] as const;

export type VisualPerformanceKey = (typeof VISUAL_PERFORMANCE_KEYS)[number];

export const PERFORMANCE_PRESET_IDS: readonly PerformancePresetId[] = [
  "off",
  "light",
  "balanced",
  "max",
] as const;

/** Campos controlados pelos presets; spellcheck e suspensão ficam manuais. */
export const PRESET_MANAGED_KEYS = [
  ...VISUAL_PERFORMANCE_KEYS,
  "limitSignalMemory",
] as const;

export type PresetManagedKey = (typeof PRESET_MANAGED_KEYS)[number];

export const PERFORMANCE_PRESETS: Record<
  PerformancePresetId,
  Partial<Record<PresetManagedKey, true>>
> = {
  off: {},
  light: {
    disableAmbientAnimations: true,
    limitSignalMemory: true,
  },
  balanced: {
    disableAmbientAnimations: true,
    disableTypingGlow: true,
    disableLiquidRefraction: true,
    limitSignalMemory: true,
  },
  max: {
    disableAmbientAnimations: true,
    disableTypingGlow: true,
    disableLiquidRefraction: true,
    disableBackdropBlur: true,
    limitSignalMemory: true,
  },
};

export const PERFORMANCE_DEFAULTS: PerformanceFlags = {
  disableLiquidRefraction: false,
  disableBackdropBlur: false,
  disableAmbientAnimations: false,
  disableTypingGlow: false,
  spellcheckUiLanguageOnly: false,
  suspendBridgesInBackground: false,
  limitSignalMemory: false,
};

const AUTO_TUNE_DEFAULTS = {
  autoTuneVersion: 0,
  autoTuneTier: "unassessed" as PerformanceTier,
  autoTuneNoticePending: false,
};

export function isPerformanceTier(value: unknown): value is PerformanceTier {
  return (
    value === "unassessed" ||
    value === "capable" ||
    value === "modest" ||
    value === "weak" ||
    value === "veryWeak"
  );
}

export const usePerformanceSettings = create<PerformanceSettingsState>()(
  persist(
    (set) => ({
      ...PERFORMANCE_DEFAULTS,
      ...AUTO_TUNE_DEFAULTS,
      setSetting: (key, value) =>
        set({
          [key]: value,
          autoTuneNoticePending: false,
        } as Partial<PerformanceSettingsState>),
      setPreset: (preset) => {
        const enabled = PERFORMANCE_PRESETS[preset];
        const updates = {} as Record<PresetManagedKey, boolean>;
        for (const key of PRESET_MANAGED_KEYS) {
          updates[key] = enabled[key] === true;
        }
        set({
          ...updates,
          autoTuneNoticePending: false,
        } as Partial<PerformanceSettingsState>);
      },
      reset: () =>
        set({
          ...PERFORMANCE_DEFAULTS,
          autoTuneNoticePending: false,
        }),
      markAutoTune: ({ version, tier, noticePending }) =>
        set({
          autoTuneVersion: version,
          autoTuneTier: tier,
          autoTuneNoticePending: noticePending,
        }),
      dismissAutoTuneNotice: () => set({ autoTuneNoticePending: false }),
    }),
    {
      name: PERFORMANCE_SETTINGS_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({
        disableLiquidRefraction: state.disableLiquidRefraction,
        disableBackdropBlur: state.disableBackdropBlur,
        disableAmbientAnimations: state.disableAmbientAnimations,
        disableTypingGlow: state.disableTypingGlow,
        spellcheckUiLanguageOnly: state.spellcheckUiLanguageOnly,
        suspendBridgesInBackground: state.suspendBridgesInBackground,
        limitSignalMemory: state.limitSignalMemory,
        autoTuneVersion: state.autoTuneVersion,
        autoTuneTier: state.autoTuneTier,
        autoTuneNoticePending: state.autoTuneNoticePending,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Record<string, unknown>;
        const flags = { ...PERFORMANCE_DEFAULTS };
        for (const key of Object.keys(PERFORMANCE_DEFAULTS) as (keyof PerformanceFlags)[]) {
          if (typeof saved[key] === "boolean") flags[key] = saved[key] as never;
        }
        return {
          ...current,
          ...flags,
          autoTuneVersion:
            typeof saved.autoTuneVersion === "number" ? saved.autoTuneVersion : 0,
          autoTuneTier: isPerformanceTier(saved.autoTuneTier)
            ? saved.autoTuneTier
            : "unassessed",
          autoTuneNoticePending: saved.autoTuneNoticePending === true,
        };
      },
    },
  ),
);

/** Preset atualmente ativo, ou "custom" quando os interruptores não coincidem. */
export function selectPerformancePreset(state: PerformanceFlags): PerformanceProfile {
  for (const id of PERFORMANCE_PRESET_IDS) {
    const preset = PERFORMANCE_PRESETS[id];
    if (
      PRESET_MANAGED_KEYS.every((key) => Boolean(state[key]) === Boolean(preset[key]))
    ) {
      return id;
    }
  }
  return "custom";
}

/** True quando algum campo gerido pelos presets já difere do padrão. */
export function hasManagedPerformanceChanges(state: PerformanceFlags) {
  return PRESET_MANAGED_KEYS.some((key) => state[key] !== PERFORMANCE_DEFAULTS[key]);
}

export function applyPerformanceToDocument(
  flags: Pick<PerformanceFlags, VisualPerformanceKey>,
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.perfRefraction = flags.disableLiquidRefraction ? "off" : "on";
  root.dataset.perfBackdrop = flags.disableBackdropBlur ? "off" : "on";
  root.dataset.perfAmbient = flags.disableAmbientAnimations ? "off" : "on";
  root.dataset.perfTyping = flags.disableTypingGlow ? "off" : "on";
}
