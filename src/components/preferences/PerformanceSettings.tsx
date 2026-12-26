import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { reassessPerformance } from "../../lib/performanceAutoTune";
import {
  PERFORMANCE_PRESET_IDS,
  selectPerformancePreset,
  usePerformanceSettings,
  type PerformanceFlags,
  type PerformancePresetId,
} from "../../lib/performanceSettings";
import { AccordionChevron, AccordionCollapse } from "../ui/AccordionCard";
import { Button } from "../ui/Button";
import {
  Dropdown,
  DropdownContent,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownTrigger,
} from "../ui/Dropdown";
import { Switch } from "../ui/Switch";
import { SettingsRow } from "./SettingsLayout";

/**
 * Nota de estilo: esta app não usa eyebrows (micro-labels em maiúsculas,
 * monospace e tracking largo). Os títulos são texto normal em caixa de frase.
 */

type PerformanceSettingKey = keyof PerformanceFlags;

type PerformanceRowConfig = {
  settingKey: PerformanceSettingKey;
  settingId: string;
  titleKey: TranslationKey;
  descKey: TranslationKey;
};

const VISUAL_ROWS: readonly PerformanceRowConfig[] = [
  {
    settingKey: "disableLiquidRefraction",
    settingId: "setting-performance-refraction",
    titleKey: "settings.performance.refraction",
    descKey: "settings.performance.refractionDesc",
  },
  {
    settingKey: "disableBackdropBlur",
    settingId: "setting-performance-backdrop-blur",
    titleKey: "settings.performance.backdropBlur",
    descKey: "settings.performance.backdropBlurDesc",
  },
  {
    settingKey: "disableAmbientAnimations",
    settingId: "setting-performance-ambient-animations",
    titleKey: "settings.performance.ambientAnimations",
    descKey: "settings.performance.ambientAnimationsDesc",
  },
  {
    settingKey: "disableTypingGlow",
    settingId: "setting-performance-typing-glow",
    titleKey: "settings.performance.typingGlow",
    descKey: "settings.performance.typingGlowDesc",
  },
];

const PRESET_TITLE: Record<PerformancePresetId, TranslationKey> = {
  off: "settings.performance.presetOff",
  light: "settings.performance.presetLight",
  balanced: "settings.performance.presetBalanced",
  max: "settings.performance.presetMax",
};

const TIER_PRESET: Record<string, PerformancePresetId> = {
  capable: "off",
  modest: "light",
  weak: "balanced",
  veryWeak: "max",
};

/**
 * Resultados da pesquisa podem apontar para interruptores dentro do acordião
 * fechado. Pedimos a abertura antes de saltar para o `data-setting-id`.
 */
const PERFORMANCE_ADVANCED_EVENT = "strawberry:performance-advanced-open";
let advancedOpenRequested = false;

export function requestPerformanceAdvancedOpen() {
  advancedOpenRequested = true;
  window.dispatchEvent(new Event(PERFORMANCE_ADVANCED_EVENT));
}

function useAdvancedOpen() {
  const [open, setOpen] = useState(() => {
    if (!advancedOpenRequested) return false;
    advancedOpenRequested = false;
    return true;
  });

  useEffect(() => {
    const onRequest = () => {
      advancedOpenRequested = false;
      setOpen(true);
    };
    window.addEventListener(PERFORMANCE_ADVANCED_EVENT, onRequest);
    return () => window.removeEventListener(PERFORMANCE_ADVANCED_EVENT, onRequest);
  }, []);

  return [open, setOpen] as const;
}

function PerformanceRow({ row }: { row: PerformanceRowConfig }) {
  const { t } = useI18n();
  const checked = usePerformanceSettings((s) => s[row.settingKey]);
  const setSetting = usePerformanceSettings((s) => s.setSetting);

  return (
    <SettingsRow
      settingId={row.settingId}
      title={t(row.titleKey)}
      description={t(row.descKey)}
      trailing={
        <Switch
          checked={checked}
          onCheckedChange={(value) => setSetting(row.settingKey, value)}
          aria-label={t(row.titleKey)}
        />
      }
    />
  );
}

/** Spellcheck restrito ao idioma da interface — vive na secção Escrita. */
export function SpellcheckUiLanguageSetting() {
  const { t } = useI18n();
  const checked = usePerformanceSettings((s) => s.spellcheckUiLanguageOnly);
  const setSetting = usePerformanceSettings((s) => s.setSetting);

  return (
    <SettingsRow
      settingId="setting-performance-spellcheck-ui"
      title={t("settings.performance.spellcheckUiLanguage")}
      trailing={
        <Switch
          checked={checked}
          onCheckedChange={(value) => setSetting("spellcheckUiLanguageOnly", value)}
          aria-label={t("settings.performance.spellcheckUiLanguage")}
        />
      }
    />
  );
}

/** Opções não visuais de desempenho — vivem em Funcionalidades → Aplicação. */
export function PerformanceSystemSettings() {
  const { t } = useI18n();
  const checked = usePerformanceSettings((s) => s.suspendBridgesInBackground);
  const setSetting = usePerformanceSettings((s) => s.setSetting);

  return (
    <SettingsRow
      settingId="setting-performance-suspend-background"
      title={t("settings.performance.suspendBackground")}
      trailing={
        <Switch
          checked={checked}
          onCheckedChange={(value) => setSetting("suspendBridgesInBackground", value)}
          aria-label={t("settings.performance.suspendBackground")}
        />
      }
    >
      {checked && (
        <p className="mt-1.5 text-[11.5px] leading-snug text-warning">
          {t("settings.performance.suspendBackgroundWarning")}
        </p>
      )}
    </SettingsRow>
  );
}

/**
 * Settings → Aparência → Desempenho visual: preset em dropdown e um acordião
 * com os interruptores individuais e a deteção automática.
 */
export function PerformanceAppearanceSettings() {
  const { t } = useI18n();
  const [advancedOpen, setAdvancedOpen] = useAdvancedOpen();
  const preset = usePerformanceSettings(selectPerformancePreset);
  const setPreset = usePerformanceSettings((s) => s.setPreset);
  const autoTuneTier = usePerformanceSettings((s) => s.autoTuneTier);

  const currentTitle =
    preset === "custom"
      ? t("settings.performance.presetCustom")
      : t(PRESET_TITLE[preset]);

  function handleReassess() {
    const assessment = reassessPerformance();
    const suggested = TIER_PRESET[assessment.tier] ?? "off";
    toast(
      t("settings.performance.autoReevaluateToast", {
        preset: t(PRESET_TITLE[suggested]),
      }),
    );
  }

  const recommendedPreset =
    autoTuneTier === "unassessed" ? null : (TIER_PRESET[autoTuneTier] ?? "off");

  return (
    <div>
      <p className="text-[12px] leading-snug text-ink-muted">
        {t("settings.performance.masterDesc")}
      </p>

      <div className="mt-2.5 max-w-[280px]">
        <Dropdown>
          <DropdownTrigger className="w-full" aria-label={t("settings.performance.master")}>
            <span className="truncate">{currentTitle}</span>
          </DropdownTrigger>
          <DropdownContent aria-label={t("settings.performance.master")}>
            <DropdownRadioGroup
              value={preset === "custom" ? "" : preset}
              onValueChange={(value) => setPreset(value as PerformancePresetId)}
            >
              {PERFORMANCE_PRESET_IDS.map((id) => (
                <DropdownRadioItem key={id} value={id}>
                  {t(PRESET_TITLE[id])}
                </DropdownRadioItem>
              ))}
            </DropdownRadioGroup>
          </DropdownContent>
        </Dropdown>
      </div>

      <div className="mt-4">
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((open) => !open)}
          className="focus-aura flex w-full items-center justify-between gap-2 rounded-[8px] py-1 text-left text-[12.5px] font-semibold text-ink-secondary transition-colors hover:text-ink"
        >
          {t("settings.performance.advanced")}
          <AccordionChevron open={advancedOpen} className="size-4" />
        </button>
        <AccordionCollapse open={advancedOpen}>
          <div className="pt-2">
            {VISUAL_ROWS.map((row) => (
              <PerformanceRow key={row.settingKey} row={row} />
            ))}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-semibold text-ink">
                  {t("settings.performance.autoTitle")}
                </p>
                <p className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">
                  {recommendedPreset === null
                    ? t("settings.performance.autoUnassessed")
                    : recommendedPreset === "off"
                      ? t("settings.performance.autoCapable")
                      : t("settings.performance.autoStatus", {
                          preset: t(PRESET_TITLE[recommendedPreset]),
                        })}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={handleReassess}>
                {t("settings.performance.autoReevaluate")}
              </Button>
            </div>
          </div>
        </AccordionCollapse>
      </div>
    </div>
  );
}
