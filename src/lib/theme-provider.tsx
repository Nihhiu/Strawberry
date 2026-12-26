import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { applyThemeToDocument, resolveTheme, useThemeStore, type ResolvedTheme } from "./theme";
import {
  applyPerformanceToDocument,
  usePerformanceSettings,
} from "./performanceSettings";

const ResolvedThemeContext = createContext<ResolvedTheme>("light");

export function useResolvedTheme() {
  return useContext(ResolvedThemeContext);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const mode = useThemeStore((s) => s.mode);
  const accent = useThemeStore((s) => s.accent);
  const customColor = useThemeStore((s) => s.customColor);
  const glass = useThemeStore((s) => s.glass);
  const disableLiquidRefraction = usePerformanceSettings((s) => s.disableLiquidRefraction);
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);
  const disableAmbientAnimations = usePerformanceSettings((s) => s.disableAmbientAnimations);
  const disableTypingGlow = usePerformanceSettings((s) => s.disableTypingGlow);

  const [prefersDark, setPrefersDark] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    applyThemeToDocument({ mode, accent, customColor, glass, prefersDark });
  }, [mode, accent, customColor, glass, prefersDark]);

  useLayoutEffect(() => {
    applyPerformanceToDocument({
      disableLiquidRefraction,
      disableBackdropBlur,
      disableAmbientAnimations,
      disableTypingGlow,
    });
  }, [
    disableLiquidRefraction,
    disableBackdropBlur,
    disableAmbientAnimations,
    disableTypingGlow,
  ]);

  const resolved = useMemo(() => resolveTheme(mode, prefersDark), [mode, prefersDark]);

  return <ResolvedThemeContext.Provider value={resolved}>{children}</ResolvedThemeContext.Provider>;
}
