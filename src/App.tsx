import { lazy, Suspense, useEffect, useRef, useState } from "react";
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

const DesignShowcase = lazy(() =>
  import("./components/showcase/DesignShowcase").then((module) => ({
    default: module.DesignShowcase,
  })),
);

const AUTO_TIER_PRESET_KEYS: Partial<Record<string, TranslationKey>> = {
  modest: "settings.performance.presetLight",
  weak: "settings.performance.presetBalanced",
  veryWeak: "settings.performance.presetMax",
};

export default function App() {
  const [designRoute, setDesignRoute] = useState(() =>
    typeof window !== "undefined" ? window.location.hash.startsWith("#/design") : false,
  );
  const onboardingCompleted = useProfileStore((s) => s.onboardingCompleted);
  const language = useProfileStore((s) => s.language);
  const autoTuneNoticePending = usePerformanceSettings((s) => s.autoTuneNoticePending);
  const autoTuneTier = usePerformanceSettings((s) => s.autoTuneTier);
  const dismissAutoTuneNotice = usePerformanceSettings((s) => s.dismissAutoTuneNotice);
  const resolved = useResolvedTheme();
  const { t } = useI18n();
  const noticeShownRef = useRef(false);

  useTypingGlow();
  useThickCaret();

  useEffect(() => {
    const onHash = () => setDesignRoute(window.location.hash.startsWith("#/design"));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    document.documentElement.lang = htmlLang(language);
  }, [language]);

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
          requestSettingsTab("performance");
        },
      },
      cancel: {
        label: t("settings.performance.autoToastUndo"),
        onClick: () => usePerformanceSettings.getState().reset(),
      },
    });
  }, [onboardingCompleted, autoTuneNoticePending, autoTuneTier, dismissAutoTuneNotice, t]);

  // Primeiro arranque → onboarding; depois → app real. O showcase vive em #/design.
  return (
    <TooltipProvider delayDuration={220} skipDelayDuration={140}>
      <LiquidOpticsDefs />
      <ReceiptDefs />
      {designRoute ? (
        <Suspense fallback={<div aria-hidden="true" className="min-h-dvh bg-canvas" />}>
          <DesignShowcase />
        </Suspense>
      ) : onboardingCompleted ? (
        <DesktopApp />
      ) : (
        <Onboarding />
      )}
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
