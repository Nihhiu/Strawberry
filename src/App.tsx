import { useEffect, useRef } from "react";
import { DesktopApp } from "./components/app/DesktopApp";
import { Onboarding } from "./components/onboarding/Onboarding";
import { Toaster, toast } from "sonner";
import { useI18n, type TranslationKey } from "./lib/i18n";
import { LiquidOpticsDefs } from "./lib/liquidOptics";
import { ReceiptDefs } from "./components/app/chat/ReceiptGlyph";
import { usePerformanceSettings } from "./lib/performanceSettings";
import { requestSettingsTab } from "./lib/settingsNavigation";
import { useAppStore } from "./lib/store";
import { TooltipProvider } from "./components/ui/Tooltip";
import { htmlLang, useProfileStore } from "./lib/profile";
import { useResolvedTheme } from "./lib/theme-provider";
import { useThickCaret } from "./lib/useThickCaret";
import { useTypingGlow } from "./lib/useTypingGlow";
import { isUpdaterSupported, runAutoUpdate } from "./lib/autoUpdate";

const AUTO_TIER_PRESET_KEYS: Partial<Record<string, TranslationKey>> = {
  modest: "settings.performance.presetLight",
  weak: "settings.performance.presetBalanced",
  veryWeak: "settings.performance.presetMax",
};

export default function App() {
  const onboardingCompleted = useProfileStore((s) => s.onboardingCompleted);
  const language = useProfileStore((s) => s.language);
  const autoTuneNoticePending = usePerformanceSettings((s) => s.autoTuneNoticePending);
  const autoTuneTier = usePerformanceSettings((s) => s.autoTuneTier);
  const dismissAutoTuneNotice = usePerformanceSettings((s) => s.dismissAutoTuneNotice);
  const resolved = useResolvedTheme();
  const { t } = useI18n();
  const noticeShownRef = useRef(false);
  const autoUpdateStartedRef = useRef(false);

  useTypingGlow();
  useThickCaret();

  useEffect(() => {
    document.documentElement.lang = htmlLang(language);
  }, [language]);

  // Actualização automática no arranque (desktop empacotado): verifica,
  // instala e reabre sozinha. Uma vez por sessão; falhas são silenciosas
  // (a aba Sobre permite verificar de novo à mão).
  useEffect(() => {
    if (autoUpdateStartedRef.current || !isUpdaterSupported()) return;
    autoUpdateStartedRef.current = true;
    let toastId: string | number | undefined;
    void runAutoUpdate({
      onPhase: (phase, version, progress) => {
        if (phase === "downloading") {
          const percent = progress?.total
            ? Math.floor((progress.downloaded / progress.total) * 100)
            : null;
          const message =
            percent !== null
              ? t("update.downloadingPercent", { version, percent })
              : t("update.downloading", { version });
          toastId =
            toastId === undefined
              ? toast.loading(message)
              : toast.loading(message, { id: toastId });
        } else {
          const message = t("update.installing", { version });
          toastId =
            toastId === undefined
              ? toast.loading(message, { duration: Infinity })
              : toast.loading(message, { id: toastId, duration: Infinity });
        }
      },
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Aviso único, depois do onboarding, quando a deteção automática aplicou um preset.
  useEffect(() => {
    if (!onboardingCompleted || !autoTuneNoticePending || noticeShownRef.current) return;
    noticeShownRef.current = true;
    dismissAutoTuneNotice();
    const presetKey = AUTO_TIER_PRESET_KEYS[autoTuneTier];
    if (!presetKey) return;
    toast(t("settings.performance.autoToastTitle"), {
      description: t("settings.performance.autoToastDesc", {
        preset: t(presetKey),
      }),
      duration: 12000,
      action: {
        label: t("settings.performance.autoToastOpen"),
        onClick: () => {
          useAppStore.getState().setExtensionsOpen(true);
          requestSettingsTab("appearance");
        },
      },
      cancel: {
        label: t("settings.performance.autoToastUndo"),
        onClick: () => usePerformanceSettings.getState().reset(),
      },
    });
  }, [onboardingCompleted, autoTuneNoticePending, autoTuneTier, dismissAutoTuneNotice, t]);

  // Primeiro arranque → onboarding; depois → app real.
  return (
    <TooltipProvider delayDuration={220} skipDelayDuration={140}>
      <LiquidOpticsDefs />
      <ReceiptDefs />
      {onboardingCompleted ? <DesktopApp /> : <Onboarding />}
      <Toaster
        theme={resolved}
        position="bottom-right"
        offset={{ top: 28, bottom: 112, right: 28, left: 28 }}
        mobileOffset={{ top: 72, bottom: 184, right: 12, left: 12 }}
        toastOptions={{
          style: {
            background: "var(--surface-panel)",
            border: "1px solid var(--border-soft)",
            color: "var(--text-primary)",
            borderRadius: "16px",
            boxShadow: "var(--shadow-float)",
            fontFamily: "var(--font-sans)",
          },
        }}
      />
    </TooltipProvider>
  );
}
