import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { useThemeStore, type ThemeMode } from "../../lib/theme";
import { ThemeThumbnail } from "./AppearanceThumbnail";

const MODES: { id: ThemeMode; labelKey: "prefs.themeLight" | "prefs.themeDark" | "prefs.themeSystem"; noteKey: "prefs.themeLightNote" | "prefs.themeDarkNote" | "prefs.themeSystemNote" }[] = [
  { id: "light", labelKey: "prefs.themeLight", noteKey: "prefs.themeLightNote" },
  { id: "dark", labelKey: "prefs.themeDark", noteKey: "prefs.themeDarkNote" },
  { id: "system", labelKey: "prefs.themeSystem", noteKey: "prefs.themeSystemNote" },
];

/** Light / Dark / System em 3 miniaturas — usado no onboarding e em Settings. */
export function ThemePicker({ hideLabel = false }: { hideLabel?: boolean }) {
  const { t } = useI18n();
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);

  return (
    <div className="space-y-2">
      {!hideLabel && <p className="text-[13px] font-semibold text-ink">{t("prefs.themeLabel")}</p>}
      <div role="group" aria-label={t("prefs.themeLabel")} className="grid grid-cols-3 gap-2">
        {MODES.map(({ id, labelKey, noteKey }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              title={t(noteKey)}
              aria-pressed={active}
              onClick={() => setMode(id)}
              className="focus-aura flex flex-col items-center gap-2 rounded-[14px] py-1.5 transition-colors hover:bg-panel/60"
            >
              <ThemeThumbnail mode={id} active={active} />
              <span
                className={cn(
                  "flex items-center gap-1 text-[12px] font-medium",
                  active ? "text-ink" : "text-ink-muted",
                )}
              >
                {t(labelKey)}
                {active && <Check className="size-3 text-berry" strokeWidth={2.5} aria-hidden />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
