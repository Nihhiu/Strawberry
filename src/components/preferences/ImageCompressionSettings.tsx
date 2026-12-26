import { useI18n, type TranslationKey } from "../../lib/i18n";
import {
  IMAGE_COMPRESSION_MODES,
  IMAGE_COMPRESSION_PRESETS,
} from "../../lib/media/imagePolicy";
import { useMediaSettings } from "../../lib/media/mediaSettings";
import { Dropdown, DropdownContent, DropdownRadioGroup, DropdownRadioItem, DropdownTrigger } from "../ui/Dropdown";

type ImageMode = (typeof IMAGE_COMPRESSION_MODES)[number];
type ImagePreset = (typeof IMAGE_COMPRESSION_PRESETS)[number];

const MODE_OPTIONS: readonly { id: ImageMode; label: TranslationKey }[] = [
  { id: "limit", label: "settings.mediaModeLimit" },
  { id: "always", label: "settings.mediaModeAlways" },
  { id: "never", label: "settings.mediaModeNever" },
];

const PRESET_OPTIONS: readonly { id: ImagePreset; label: TranslationKey }[] = [
  { id: "smaller", label: "settings.mediaPresetSmaller" },
  { id: "balanced", label: "settings.mediaPresetBalanced" },
  { id: "sharper", label: "settings.mediaPresetSharper" },
];

/**
 * Settings → Funcionalidades → Imagens: modo global e qualidade em dropdowns.
 * A checkbox por imagem no composer continua a mandar em cada anexo.
 */
export function ImageCompressionSettings() {
  const { t } = useI18n();
  const imageMode = useMediaSettings((s) => s.imageMode);
  const setImageMode = useMediaSettings((s) => s.setImageMode);
  const imagePreset = useMediaSettings((s) => s.imagePreset);
  const setImagePreset = useMediaSettings((s) => s.setImagePreset);

  const modeLabel =
    MODE_OPTIONS.find((item) => item.id === imageMode)?.label ?? MODE_OPTIONS[0].label;
  const presetLabel =
    PRESET_OPTIONS.find((item) => item.id === imagePreset)?.label ?? PRESET_OPTIONS[0].label;

  return (
    <div>
      <div data-setting-id="setting-images-mode" className="scroll-mt-4">
        <p className="text-[13px] font-semibold text-ink">{t("settings.mediaModeLabel")}</p>
        <div className="mt-2.5 max-w-[280px]">
          <Dropdown>
            <DropdownTrigger className="w-full" aria-label={t("settings.mediaModeLabel")}>
              <span className="truncate">{t(modeLabel)}</span>
            </DropdownTrigger>
            <DropdownContent aria-label={t("settings.mediaModeLabel")}>
              <DropdownRadioGroup
                value={imageMode}
                onValueChange={(value) => setImageMode(value as ImageMode)}
              >
                {MODE_OPTIONS.map((item) => (
                  <DropdownRadioItem key={item.id} value={item.id}>
                    {t(item.label)}
                  </DropdownRadioItem>
                ))}
              </DropdownRadioGroup>
            </DropdownContent>
          </Dropdown>
        </div>
      </div>

      <div
        data-setting-id="setting-images-quality"
        className="mt-4 scroll-mt-4 border-t border-line pt-4"
      >
        <p className="text-[13px] font-semibold text-ink">{t("settings.mediaQualityLabel")}</p>
        <div className="mt-2.5 max-w-[280px]">
          <Dropdown>
            <DropdownTrigger className="w-full" aria-label={t("settings.mediaQualityLabel")}>
              <span className="truncate">{t(presetLabel)}</span>
            </DropdownTrigger>
            <DropdownContent aria-label={t("settings.mediaQualityLabel")}>
              <DropdownRadioGroup
                value={imagePreset}
                onValueChange={(value) => setImagePreset(value as ImagePreset)}
              >
                {PRESET_OPTIONS.map((item) => (
                  <DropdownRadioItem key={item.id} value={item.id}>
                    {t(item.label)}
                  </DropdownRadioItem>
                ))}
              </DropdownRadioGroup>
            </DropdownContent>
          </Dropdown>
        </div>
      </div>

      <p className="mt-3 text-[11.5px] leading-snug text-ink-muted">
        {t("settings.mediaHelper")}
      </p>
    </div>
  );
}
