import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { GLASS_MODES, useThemeStore, type GlassMode } from "../../lib/theme";
import { AuroraFrame } from "./AppearanceThumbnail";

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

/** Lightweight, static (no backdrop-filter/SVG filter) preview surfaces that
 *  approximate each material's tint without mounting heavy live glass. */
export const LIGHT_GLASS_PREVIEW_STYLE: Record<GlassMode, CSSProperties> = {
  frost: {
    background:
      "linear-gradient(135deg, color-mix(in srgb, var(--surface-panel) 82%, transparent), color-mix(in srgb, var(--surface-panel) 68%, transparent))",
    border: "1px solid color-mix(in srgb, #ffffff 70%, transparent)",
    boxShadow: "inset 0 1px 0 color-mix(in srgb, #ffffff 72%, transparent)",
  },
  mica: {
    background:
      "linear-gradient(180deg, color-mix(in srgb, var(--surface-panel) 94%, transparent), color-mix(in srgb, var(--surface-inset) 86%, transparent))",
    border: "1px solid color-mix(in srgb, #ffffff 55%, transparent)",
    boxShadow:
      "inset 0 1px 0 color-mix(in srgb, #ffffff 58%, transparent), 0 4px 12px color-mix(in srgb, #2b0f18 12%, transparent)",
  },
  liquid: {
    background:
      "linear-gradient(135deg, color-mix(in srgb, #ffffff 28%, transparent) 0%, color-mix(in srgb, var(--surface-panel) 24%, transparent) 42%, color-mix(in srgb, var(--surface-panel) 34%, transparent) 100%)",
    border: "1px solid color-mix(in srgb, #ffffff 40%, transparent)",
    boxShadow:
      "inset 0 1px 0 color-mix(in srgb, #ffffff 60%, transparent), inset 0 -1px 0 color-mix(in srgb, #ffffff 10%, transparent)",
  },
  clear: {
    background:
      "linear-gradient(135deg, color-mix(in srgb, #ffffff 34%, transparent) 0%, color-mix(in srgb, var(--surface-panel) 12%, transparent) 46%)",
    border: "1px solid color-mix(in srgb, #ffffff 58%, transparent)",
    boxShadow: "inset 0 1px 0 color-mix(in srgb, #ffffff 84%, transparent)",
  },
  tinted: {
    background:
      "linear-gradient(135deg, color-mix(in srgb, var(--brand) 34%, color-mix(in srgb, var(--surface-panel) 52%, transparent)) 0%, color-mix(in srgb, var(--brand) 12%, transparent) 100%)",
    border: "1px solid color-mix(in srgb, var(--brand) 46%, #ffffff 32%)",
    boxShadow:
      "inset 0 1px 0 color-mix(in srgb, #ffffff 68%, transparent), 0 4px 12px color-mix(in srgb, var(--brand) 20%, transparent)",
  },
  smoked: {
    background: "linear-gradient(180deg, rgb(38 27 33 / 0.94), rgb(20 14 18 / 0.9))",
    border: "1px solid rgb(255 255 255 / 0.22)",
    boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.28)",
  },
  prism: {
    background:
      "linear-gradient(115deg, color-mix(in srgb, var(--brand) 34%, transparent) 0%, color-mix(in srgb, var(--surface-panel) 28%, transparent) 30%, color-mix(in srgb, #6ee7ff 28%, transparent) 54%, color-mix(in srgb, #ffd166 32%, transparent) 74%, color-mix(in srgb, #b07cff 30%, transparent) 100%)",
    border: "1px solid color-mix(in srgb, #ffffff 42%, transparent)",
    boxShadow:
      "inset 0 0 10px color-mix(in srgb, #ffffff 16%, transparent), 0 0 12px color-mix(in srgb, var(--brand) 14%, transparent)",
  },
};

/** Sete miniaturas compactas com amostra visual sobre fundo colorido. */
export function GlassPicker({ hideLabel = false }: { hideLabel?: boolean }) {
  const { t } = useI18n();
  const glass = useThemeStore((s) => s.glass);
  const setGlass = useThemeStore((s) => s.setGlass);

  return (
    <div className="space-y-2">
      {!hideLabel && <p className="text-[13px] font-semibold text-ink">{t("prefs.glassLabel")}</p>}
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
                  <span
                    className="absolute -left-3 bottom-0 size-8 rounded-full"
                    style={{
                      background: "radial-gradient(circle, var(--accent-milk), transparent 70%)",
                    }}
                  />
                  <span
                    className="absolute -right-2 top-0 size-8 rounded-full"
                    style={{
                      background: "radial-gradient(circle, var(--accent-pink), transparent 70%)",
                    }}
                  />
                  <span
                    className="absolute inset-x-1.5 top-1/2 h-5 -translate-y-1/2 rounded-[8px]"
                    style={LIGHT_GLASS_PREVIEW_STYLE[mode.id]}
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
