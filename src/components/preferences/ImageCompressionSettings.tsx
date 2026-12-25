import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { IMAGE_COMPRESSION_MODES, IMAGE_COMPRESSION_PRESETS } from "../../lib/media/imagePolicy";
import { useMediaSettings } from "../../lib/media/mediaSettings";

const MODE_OPTIONS = [
  {
    id: "limit",
    label: "settings.mediaModeLimit",
    desc: "settings.mediaModeLimitDesc",
  },
  {
    id: "always",
    label: "settings.mediaModeAlways",
    desc: "settings.mediaModeAlwaysDesc",
  },
  {
    id: "never",
    label: "settings.mediaModeNever",
    desc: "settings.mediaModeNeverDesc",
  },
] as const satisfies readonly { id: (typeof IMAGE_COMPRESSION_MODES)[number]; label: string; desc: string }[];

const PRESET_OPTIONS = [
  {
    id: "smaller",
    label: "settings.mediaPresetSmaller",
    desc: "settings.mediaPresetSmallerDesc",
  },
  {
    id: "balanced",
    label: "settings.mediaPresetBalanced",
    desc: "settings.mediaPresetBalancedDesc",
  },
  {
    id: "sharper",
    label: "settings.mediaPresetSharper",
    desc: "settings.mediaPresetSharperDesc",
  },
] as const satisfies readonly { id: (typeof IMAGE_COMPRESSION_PRESETS)[number]; label: string; desc: string }[];

/**
 * Settings → Funcionalidades → Imagens: modo global (só acima do limite /
 * sempre / nunca) e preset de qualidade. A checkbox por imagem no composer
 * continua a mandar em cada anexo; estas opções só definem o início e a força
 * da compressão. Alterações aplicam-se a novos anexos.
 */
export function ImageCompressionSettings() {
  const { t } = useI18n();
  const imageMode = useMediaSettings((s) => s.imageMode);
  const setImageMode = useMediaSettings((s) => s.setImageMode);
  const imagePreset = useMediaSettings((s) => s.imagePreset);
  const setImagePreset = useMediaSettings((s) => s.setImagePreset);

  return (
    <div data-setting-id="setting-images" className="scroll-mt-4 border-t border-line py-4">
      <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-secondary">
        {t("settings.mediaSection")}
      </p>

      <div data-setting-id="setting-images-mode" className="mt-2.5 scroll-mt-4">
        <p className="text-[13px] font-semibold text-ink">{t("settings.mediaModeLabel")}</p>
        <fieldset className="mt-2 min-w-0">
          <legend className="sr-only">{t("settings.mediaModeLabel")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {MODE_OPTIONS.map((item) => {
              const active = imageMode === item.id;
              return (
                <label
                  key={item.id}
                  className={cn(
                    "relative flex cursor-pointer items-start gap-2.5 rounded-[14px] border px-3 py-2.5 transition-all duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-berry/50",
                    active
                      ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                      : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
                  )}
                >
                  <input
                    type="radio"
                    name="image-compression-mode"
                    value={item.id}
                    checked={active}
                    onChange={() => setImageMode(item.id)}
                    className="sr-only"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="text-[13px] font-semibold leading-snug text-ink">
                        {t(item.label)}
                      </span>
                      {active && (
                        <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink-secondary">
                      {t(item.desc)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div data-setting-id="setting-images-quality" className="mt-4 scroll-mt-4">
        <p className="text-[13px] font-semibold text-ink">{t("settings.mediaQualityLabel")}</p>
        <fieldset className="mt-2 min-w-0">
          <legend className="sr-only">{t("settings.mediaQualityLabel")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {PRESET_OPTIONS.map((item) => {
              const active = imagePreset === item.id;
              return (
                <label
                  key={item.id}
                  className={cn(
                    "relative flex cursor-pointer items-start gap-2.5 rounded-[14px] border px-3 py-2.5 transition-all duration-150 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-berry/50",
                    active
                      ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                      : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
                  )}
                >
                  <input
                    type="radio"
                    name="image-compression-quality"
                    value={item.id}
                    checked={active}
                    onChange={() => setImagePreset(item.id)}
                    className="sr-only"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="text-[13px] font-semibold leading-snug text-ink">
                        {t(item.label)}
                      </span>
                      {active && (
                        <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />
                      )}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink-secondary">
                      {t(item.desc)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      <p className="mt-3 text-[11.5px] leading-relaxed text-ink-secondary">
        {t("settings.mediaHelper")}
      </p>
    </div>
  );
}
