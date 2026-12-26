import { Check } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { reassessPerformance } from "../../lib/performanceAutoTune";
import {
  PERFORMANCE_PRESET_IDS,
  selectPerformancePreset,
  usePerformanceSettings,
  type PerformanceFlags,
  type PerformancePresetId,
} from "../../lib/performanceSettings";
import { Button } from "../ui/Button";
import { Switch } from "../ui/Switch";

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-secondary">
      {children}
    </p>
  );
}

type PerformanceSettingKey = keyof PerformanceFlags;

type PerformanceRowConfig = {
  settingKey: PerformanceSettingKey;
  settingId: string;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  warningKey?: TranslationKey;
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

const SYSTEM_ROWS: readonly PerformanceRowConfig[] = [
  {
    settingKey: "spellcheckUiLanguageOnly",
    settingId: "setting-performance-spellcheck-ui",
    titleKey: "settings.performance.spellcheckUiLanguage",
    descKey: "settings.performance.spellcheckUiLanguageDesc",
  },
  {
    settingKey: "suspendBridgesInBackground",
    settingId: "setting-performance-suspend-background",
    titleKey: "settings.performance.suspendBackground",
    descKey: "settings.performance.suspendBackgroundDesc",
    warningKey: "settings.performance.suspendBackgroundWarning",
  },
  {
    settingKey: "limitSignalMemory",
    settingId: "setting-performance-limit-signal-memory",
    titleKey: "settings.performance.limitSignalMemory",
    descKey: "settings.performance.limitSignalMemoryDesc",
  },
];

const PRESET_META: Record<
  PerformancePresetId,
  { titleKey: TranslationKey; descKey: TranslationKey }
> = {
  off: {
    titleKey: "settings.performance.presetOff",
    descKey: "settings.performance.presetOffDesc",
  },
  light: {
    titleKey: "settings.performance.presetLight",
    descKey: "settings.performance.presetLightDesc",
  },
  balanced: {
    titleKey: "settings.performance.presetBalanced",
    descKey: "settings.performance.presetBalancedDesc",
  },
  max: {
    titleKey: "settings.performance.presetMax",
    descKey: "settings.performance.presetMaxDesc",
  },
};

const TIER_PRESET: Record<string, PerformancePresetId> = {
  capable: "off",
  modest: "light",
  weak: "balanced",
  veryWeak: "max",
};

function PerformanceRow({ row }: { row: PerformanceRowConfig }) {
  const { t } = useI18n();
  const checked = usePerformanceSettings((s) => s[row.settingKey]);
  const setSetting = usePerformanceSettings((s) => s.setSetting);

  return (
    <div
      data-setting-id={row.settingId}
      className="flex scroll-mt-4 items-start justify-between gap-4 border-t border-line py-4"
    >
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-ink">{t(row.titleKey)}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{t(row.descKey)}</p>
        {row.warningKey && (
          <p className="mt-1.5 text-[11.5px] leading-snug text-warning">
            {t(row.warningKey)}
          </p>
        )}
      </div>
      <Switch
        checked={checked}
        onCheckedChange={(value) => setSetting(row.settingKey, value)}
        aria-label={t(row.titleKey)}
      />
    </div>
  );
}

/**
 * Settings → Desempenho: presets com diferentes campos ativos e interruptores
 * individuais. Por omissão tudo fica no preset Padrão (aparência original).
 */
export function PerformanceSettings() {
  const { t } = useI18n();
  const preset = usePerformanceSettings(selectPerformancePreset);
  const setPreset = usePerformanceSettings((s) => s.setPreset);
  const autoTuneTier = usePerformanceSettings((s) => s.autoTuneTier);

  function handleReassess() {
    const assessment = reassessPerformance();
    const suggested = TIER_PRESET[assessment.tier] ?? "off";
    toast(
      t("settings.performance.autoReevaluateToast", {
        preset: t(PRESET_META[suggested].titleKey),
      }),
    );
  }

  const recommendedPreset =
    autoTuneTier === "unassessed" ? null : (TIER_PRESET[autoTuneTier] ?? "off");

  return (
    <section data-setting-id="setting-performance" className="scroll-mt-4">
      <div className="border-b border-line pb-3">
        <h3 className="font-display text-[24px] leading-none text-ink">
          {t("settings.tabPerformance")}
        </h3>
      </div>

      <p className="mt-4 text-[12px] leading-relaxed text-ink-secondary">
        {t("settings.performance.intro")}
      </p>

      <div data-setting-id="setting-performance-mode" className="mt-4 scroll-mt-4 border-t border-line pt-4">
        <p className="text-[13px] font-semibold text-ink">{t("settings.performance.master")}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
          {t("settings.performance.masterDesc")}
        </p>
        <div
          role="group"
          aria-label={t("settings.performance.master")}
          className="mt-3 grid gap-2 sm:grid-cols-2"
        >
          {PERFORMANCE_PRESET_IDS.map((id) => {
            const meta = PRESET_META[id];
            const active = preset === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setPreset(id)}
                className={cn(
                  "focus-aura flex items-start justify-between gap-2 rounded-[14px] border px-3 py-2.5 text-left transition-all duration-150",
                  active
                    ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                    : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
                )}
              >
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-snug text-ink">
                    {t(meta.titleKey)}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-secondary">
                    {t(meta.descKey)}
                  </span>
                </span>
                {active && (
                  <Check className="mt-0.5 size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />
                )}
              </button>
            );
          })}
        </div>
        {preset === "custom" && (
          <p className="mt-2 text-[11.5px] font-medium text-ink-secondary">
            {t("settings.performance.presetCustom")}
          </p>
        )}
        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
          {t("settings.performance.presetHint")}
        </p>
      </div>

      <div className="mt-4 rounded-[14px] border border-line-soft bg-inset/40 p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-semibold text-ink">{t("settings.performance.autoTitle")}</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-secondary">
              {recommendedPreset === null
                ? t("settings.performance.autoUnassessed")
                : recommendedPreset === "off"
                  ? t("settings.performance.autoCapable")
                  : t("settings.performance.autoStatus", {
                      preset: t(PRESET_META[recommendedPreset].titleKey),
                    })}
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={handleReassess}>
            {t("settings.performance.autoReevaluate")}
          </Button>
        </div>
      </div>

      <div className="pt-4">
        <SectionLabel>{t("settings.performance.visualSection")}</SectionLabel>
      </div>
      {VISUAL_ROWS.map((row) => (
        <PerformanceRow key={row.settingKey} row={row} />
      ))}

      <div className="pt-4">
        <SectionLabel>{t("settings.performance.systemSection")}</SectionLabel>
      </div>
      <p className="pt-1.5 text-[11.5px] leading-relaxed text-ink-muted">
        {t("settings.performance.systemHint")}
      </p>
      {SYSTEM_ROWS.map((row) => (
        <PerformanceRow key={row.settingKey} row={row} />
      ))}
    </section>
  );
}
