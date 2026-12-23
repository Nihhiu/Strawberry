import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { GLASS_MODES, useThemeStore, type GlassMode } from "../../lib/theme";
import { AuroraFrame } from "./AppearanceThumbnail";

/** Classes standalone: não dependem de `data-glass` no <html>, para que a
 *  amostra de cada material seja fiel mesmo com outro material global ativo.
 *  Sem `z-*`/`isolate`/`opacity`/`transform` entre o vidro e o fundo colorido. */
const SWATCH_CLASS: Record<GlassMode, string> = {
  frost: "glass-frost",
  mica: "glass-mica",
  liquid: "glass-liquid",
  clear: "glass-clear",
  tinted: "glass-tinted",
  smoked: "glass-smoked",
  prism: "glass-prism",
};

const SWATCH_LABEL: Record<GlassMode, "prefs.glass.frost" | "prefs.glass.mica" | "prefs.glass.liquid" | "prefs.glass.clear" | "prefs.glass.tinted" | "prefs.glass.smoked" | "prefs.glass.prism"> = {
  frost: "prefs.glass.frost",
  mica: "prefs.glass.mica",
  liquid: "prefs.glass.liquid",
  clear: "prefs.glass.clear",
  tinted: "prefs.glass.tinted",
  smoked: "prefs.glass.smoked",
  prism: "prefs.glass.prism",
};

const SWATCH_DESC = {
  frost: "prefs.glass.frostDesc",
  mica: "prefs.glass.micaDesc",
  liquid: "prefs.glass.liquidDesc",
  clear: "prefs.glass.clearDesc",
  tinted: "prefs.glass.tintedDesc",
  smoked: "prefs.glass.smokedDesc",
  prism: "prefs.glass.prismDesc",
} as const;

/** Sete miniaturas compactas com amostra visual sobre fundo colorido. */
export function GlassPicker() {
  const { t } = useI18n();
  const glass = useThemeStore((s) => s.glass);
  const setGlass = useThemeStore((s) => s.setGlass);

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold text-ink">{t("prefs.glassLabel")}</p>
      <div
        role="group"
        aria-label={t("prefs.glassLabel")}
        className="grid grid-cols-4 gap-2 sm:grid-cols-7"
      >
        {GLASS_MODES.map((mode) => {
          const active = glass === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              title={t(SWATCH_DESC[mode.id])}
              aria-pressed={active}
              onClick={() => setGlass(mode.id)}
              className="focus-aura flex flex-col items-center gap-1.5 rounded-[14px] p-1 transition-colors hover:bg-panel/60"
            >
              <AuroraFrame active={active} className="h-[42px] w-full max-w-[84px]">
                <span
                  className="relative block h-full w-full"
                  style={{
                    backgroundImage:
                      "linear-gradient(125deg, var(--accent-berry) 0%, var(--accent-peach) 34%, var(--accent-blush) 62%, var(--accent-rose) 100%)",
                  }}
                >
                  <span className="absolute -left-3 bottom-0 size-8 rounded-full bg-[var(--accent-milk)] blur-[8px]" />
                  <span className="absolute -right-2 top-0 size-8 rounded-full bg-[var(--accent-pink)] blur-[8px]" />
                  <span
                    className={cn(
                      "absolute inset-x-1.5 top-1/2 h-5 -translate-y-1/2 rounded-[8px]",
                      SWATCH_CLASS[mode.id],
                    )}
                  />
                  {active && (
                    <span className="absolute right-1 top-1 inline-flex size-4 items-center justify-center rounded-full bg-panel text-berry shadow-card">
                      <Check className="size-2.5" strokeWidth={2.8} aria-hidden />
                    </span>
                  )}
                </span>
              </AuroraFrame>
              <span
                className={cn(
                  "text-[11px] font-medium",
                  active ? "text-ink" : "text-ink-muted",
                )}
              >
                {t(SWATCH_LABEL[mode.id])}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
