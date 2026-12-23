import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type GlassMode =
  | "frost"
  | "mica"
  | "liquid"
  | "clear"
  | "tinted"
  | "smoked"
  | "prism";

export const ACCENTS = [
  { id: "berry", label: "Strawberry", hex: "#FF2D55", note: "Aurora original" },
  { id: "rose", label: "Rose", hex: "#F43F72", note: "Rosé profundo" },
  { id: "peach", label: "Peach", hex: "#FF7A59", note: "Coral quente" },
  { id: "gold", label: "Gold", hex: "#F0A33A", note: "Luz dourada" },
  { id: "lilac", label: "Lilac", hex: "#B07CFF", note: "Malva suave" },
  { id: "sky", label: "Sky", hex: "#4A9EFF", note: "Azul calmo" },
  { id: "mint", label: "Mint", hex: "#24C28F", note: "Verde fresco" },
] as const;

export type AccentPreset = (typeof ACCENTS)[number]["id"];
export type AccentId = AccentPreset | "custom";

export const GLASS_MODES: {
  id: GlassMode;
  label: string;
  description: string;
  note: string;
}[] = [
  { id: "frost", label: "Frosted", description: "Blur 24 px · saturação 165%", note: "Vidro fosco clássico" },
  { id: "mica", label: "Mica", description: "Blur 38 px · tinta densa", note: "Superfície desktop densa" },
  { id: "liquid", label: "Liquid", description: "Blur 10 px · Standard refraction", note: "Preset Standard · displacement 84" },
  { id: "clear", label: "Clear", description: "Blur 2 px · rim nítido", note: "Vidro ótico quase transparente" },
  { id: "tinted", label: "Tinted", description: "Blur 20 px · cor da marca", note: "Acento difundido no vidro" },
  { id: "smoked", label: "Smoked", description: "Blur 32 px · overlay escuro", note: "Para media, modais e overlays" },
  { id: "prism", label: "Prism", description: "Blur 16 px · sheen iridescente", note: "Rim prismático com cor" },
];

export const STORAGE_KEY = "strawberry-theme";

type ThemeState = {
  mode: ThemeMode;
  accent: AccentId;
  customColor: string;
  glass: GlassMode;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
  setCustomColor: (hex: string) => void;
  setGlass: (glass: GlassMode) => void;
  reset: () => void;
};

const DEFAULTS = {
  mode: "system" as ThemeMode,
  accent: "berry" as AccentId,
  customColor: "#C026D3",
  glass: "liquid" as GlassMode,
};

export function isValidHex(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setMode: (mode) => set({ mode }),
      setAccent: (accent) => set({ accent }),
      setCustomColor: (customColor) => set({ customColor, accent: "custom" }),
      setGlass: (glass) => set({ glass }),
      reset: () => set({ ...DEFAULTS }),
    }),
    {
      name: STORAGE_KEY,
      version: 2,
      // v1 shipped with Frosted as default. Liquid (Standard) is now the
      // platform default, so upgrade stored v1 themes once on first boot.
      migrate: (persistedState) => {
        const state = (persistedState ?? {}) as Partial<
          Pick<ThemeState, "mode" | "accent" | "customColor" | "glass">
        >;
        return {
          mode: state.mode ?? DEFAULTS.mode,
          accent: state.accent ?? DEFAULTS.accent,
          customColor:
            state.customColor && isValidHex(state.customColor)
              ? state.customColor
              : DEFAULTS.customColor,
          glass: "liquid" as GlassMode,
        };
      },
      partialize: ({ mode, accent, customColor, glass }) => ({ mode, accent, customColor, glass }),
    },
  ),
);

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
  if (mode === "system") return prefersDark ? "dark" : "light";
  return mode;
}

export function accentHex(accent: AccentId, customColor: string) {
  if (accent === "custom") return customColor;
  return ACCENTS.find((item) => item.id === accent)?.hex ?? "#FF2D55";
}

export function applyThemeToDocument({
  mode,
  accent,
  customColor,
  glass,
  prefersDark,
}: {
  mode: ThemeMode;
  accent: AccentId;
  customColor: string;
  glass: GlassMode;
  prefersDark: boolean;
}) {
  const root = document.documentElement;
  const resolved = resolveTheme(mode, prefersDark);
  root.dataset.theme = resolved;
  root.dataset.accent = accent;
  root.dataset.glass = glass;
  if (accent === "custom" && isValidHex(customColor)) {
    root.style.setProperty("--brand", customColor);
  } else {
    root.style.removeProperty("--brand");
  }
  return resolved;
}
