import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Lock, Sparkles } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { defaultName, detectLanguage, useProfileStore } from "../../lib/profile";
import { useThemeStore, type GlassMode } from "../../lib/theme";
import { useResolvedTheme } from "../../lib/theme-provider";
import { AccountConnectCard } from "../preferences/AccountConnectCard";
import { GlassPicker } from "../preferences/GlassPicker";
import { LanguagePicker } from "../preferences/LanguagePicker";
import { NameField } from "../preferences/NameField";
import { SidebarLayoutPicker } from "../preferences/SidebarLayoutPicker";
import { ThemePicker } from "../preferences/ThemePicker";
import { BrandMark } from "../ui/BrandMark";
import { Button } from "../ui/Button";

const STEPS = [1, 2, 3] as const;
type Step = (typeof STEPS)[number];

const PREVIEW_GLASS: Record<GlassMode, string> = {
  frost: "glass-frost",
  mica: "glass-mica",
  liquid: "glass-liquid",
  clear: "glass-clear",
  tinted: "glass-tinted",
  smoked: "glass-smoked",
  prism: "glass-prism",
};

/** Mini-shell que reage em tempo real ao tema e ao material de vidro escolhidos.
 *  Usa classe `.glass-*` autónoma sobre um fundo colorido, sem antepassados
 *  com `z-*`, `isolate`, `opacity` ou `transform` entre o vidro e o backdrop. */
function LivePreview({ glass, resolved }: { glass: GlassMode; resolved: "light" | "dark" }) {
  const { t } = useI18n();
  const name = useProfileStore((s) => s.name);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
          {t("onboarding.previewLabel")}
        </p>
        <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-ink-secondary">
          {resolved} · {glass}
        </span>
      </div>
      <div
        className="relative flex h-[104px] w-full items-center justify-center overflow-hidden rounded-[16px] border border-line"
        style={{
          backgroundImage:
            "linear-gradient(120deg, var(--accent-peach) 0%, var(--accent-blush) 38%, var(--accent-milk) 68%, var(--accent-pink) 100%)",
        }}
      >
        <span className="absolute -left-6 -top-8 size-32 rounded-full bg-[var(--accent-berry)]/35 blur-[36px]" />
        <span className="absolute -bottom-10 right-0 size-36 rounded-full bg-[var(--accent-peach)] blur-[36px]" />
        <div
          className={cn(
            "relative flex w-[min(88%,360px)] items-center gap-3 rounded-[14px] px-4 py-3",
            PREVIEW_GLASS[glass],
          )}
        >
          <BrandMark size={24} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-[color:var(--glass-label-ink)]">
              {name.trim() || defaultName(useProfileStore.getState().language)}
            </p>
            <p className="truncate font-mono text-[9px] uppercase tracking-[0.08em] text-[color:var(--glass-label-muted)]">
              {t("prefs.sidebarLayoutName")} · {resolved} · {glass}
            </p>
          </div>
          <Sparkles className="size-4 shrink-0 text-[color:var(--glass-label-muted)]" aria-hidden />
        </div>
      </div>
    </div>
  );
}

export function Onboarding() {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [step, setStep] = useState<Step>(1);
  const [exiting, setExiting] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const resolved = useResolvedTheme();
  const glass = useThemeStore((s) => s.glass);
  const completeOnboarding = useProfileStore((s) => s.completeOnboarding);
  const setName = useProfileStore((s) => s.setName);
  const setLanguage = useProfileStore((s) => s.setLanguage);
  const setSidebarLayout = useProfileStore((s) => s.setSidebarLayout);
  const setMode = useThemeStore((s) => s.setMode);
  const setGlass = useThemeStore((s) => s.setGlass);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [step]);

  function applyDefaultsAndSkip() {
    const language = detectLanguage();
    setName(defaultName(language));
    setLanguage(language);
    setMode("system");
    setGlass("liquid");
    setSidebarLayout("strawberry");
    setExiting(true);
  }

  function finish() {
    setExiting(true);
  }

  const stepTitles = {
    1: t("onboarding.step1Title"),
    2: t("onboarding.step2Title"),
    3: t("onboarding.step3Title"),
  } as const;

  const stepEyebrows = {
    1: t("onboarding.step1Eyebrow"),
    2: t("onboarding.step2Eyebrow"),
    3: t("onboarding.step3Eyebrow"),
  } as const;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={
        exiting
          ? { opacity: 0, transition: { duration: reduced ? 0.01 : 0.22, ease: "easeOut" } }
          : { opacity: 1, transition: { duration: reduced ? 0.01 : 0.28, ease: "easeOut" } }
      }
      onAnimationComplete={() => {
        if (exiting) completeOnboarding();
      }}
      className="grain relative flex min-h-dvh w-full overflow-hidden bg-canvas text-ink"
    >
      {/* Dois blooms difusos atrás dos painéis */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -left-24 top-[-14%] size-[520px] animate-float-slow rounded-full opacity-45 blur-[120px]"
          style={{ background: "radial-gradient(circle, var(--accent-pink), transparent 65%)" }}
        />
        <div
          className="absolute -right-20 bottom-[-18%] size-[560px] animate-float-slow rounded-full opacity-35 blur-[130px]"
          style={{
            background: "radial-gradient(circle, var(--accent-peach), transparent 65%)",
            animationDelay: "-6s",
          }}
        />
      </div>

      {/* Coluna esquerda: marca, progresso e nota de privacidade (>=1024px) */}
      <aside className="relative hidden w-[44%] shrink-0 flex-col justify-between px-10 py-12 lg:flex xl:px-16 xl:py-16">
        <div>
          <div className="flex items-center gap-2.5">
            <BrandMark size={32} />
            <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-secondary">
              {t("onboarding.eyebrow")}
            </span>
          </div>
          <h1 className="mt-14 max-w-[460px] font-display text-[54px] leading-[1.05] tracking-[-0.015em] text-ink xl:text-[62px]">
            {t("onboarding.headline")}
          </h1>
          <p className="mt-6 max-w-[380px] text-[14.5px] leading-relaxed text-ink-secondary">
            {t("onboarding.subtitle")}
          </p>
        </div>

        <div>
          <div className="flex gap-2" aria-hidden>
            {STEPS.map((item) => (
              <div key={item} className="h-[3px] flex-1 overflow-hidden rounded-pill bg-line-soft">
                <div
                  className={cn(
                    "h-full rounded-pill transition-[width,opacity] duration-300 ease-out",
                    item <= step ? "aurora-bar w-full" : "w-0 opacity-0",
                  )}
                />
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
            <span>
              {t("onboarding.stepOf", { current: String(step).padStart(2, "0"), total: "03" })}
            </span>
            <span>{stepEyebrows[step]}</span>
          </div>
          <p className="mt-8 flex items-center gap-2 text-[11.5px] text-ink-muted">
            <Lock className="size-3.5 shrink-0 text-berry" aria-hidden />
            {t("onboarding.privacy")}
          </p>
        </div>
      </aside>

      {/* Coluna direita: cartão dos 3 passos */}
      <main className="relative flex min-h-dvh flex-1 flex-col items-center justify-center px-4 py-4 sm:px-8 lg:w-[56%] lg:py-8 lg:pl-2 lg:pr-10">
        <div className="flex h-dvh w-full max-w-[660px] flex-col rounded-[28px] border border-line bg-panel text-ink shadow-float lg:h-auto lg:max-h-[calc(100dvh-48px)]">
          {/* Cabeçalho compacto em mobile */}
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-9 lg:hidden">
            <div className="flex items-center gap-2">
              <BrandMark size={24} />
              <span className="font-display text-[20px] leading-none text-ink">strawberry</span>
            </div>
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
              {t("onboarding.stepOf", { current: String(step).padStart(2, "0"), total: "03" })}
            </span>
          </div>

          <header className="flex shrink-0 items-start justify-between gap-3 px-5 pb-4 pt-6 sm:px-9 sm:pt-8">
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-berry">
                {t("onboarding.stepOf", { current: String(step).padStart(2, "0"), total: "03" })}
                <span className="mx-2 text-ink-muted/50">·</span>
                <span className="text-ink-muted">{stepEyebrows[step]}</span>
              </p>
              <h2 className="mt-3 font-display text-[30px] leading-[1.06] tracking-[-0.01em] text-ink sm:text-[38px]">
                {stepTitles[step]}
              </h2>
              <p className="mt-2 max-w-[520px] text-[12.5px] leading-relaxed text-ink-secondary">
                {step === 1
                  ? t("onboarding.step1Desc")
                  : step === 2
                    ? t("onboarding.step2Desc")
                    : t("onboarding.step3Desc")}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 text-[11.5px] text-ink-muted"
              onClick={applyDefaultsAndSkip}
            >
              {t("onboarding.skip")}
            </Button>
          </header>

          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-2 sm:px-9">
            <div aria-live="polite" aria-atomic="true">
              <AnimatePresence mode="wait" initial={false}>
                <motion.section
                  key={step}
                  // No passo 2, nenhum opacity/transform no ancestral dos swatches
                  // `.glass-*`: o Chromium não amostra o fundo através deles.
                  initial={step === 2 || reduced ? false : { opacity: 0, y: 12 }}
                  animate={step === 2 ? { opacity: 1 } : { opacity: 1, y: 0 }}
                  exit={step === 2 || reduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
                  transition={{ duration: reduced ? 0.01 : 0.26, ease: "easeOut" }}
                  className="space-y-6"
                >
                  {step === 1 && (
                    <>
                      <NameField autoFocus onEnter={() => setStep(2)} />
                      <LanguagePicker />
                    </>
                  )}
                  {step === 2 && (
                    <>
                      <motion.div
                        initial={reduced ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reduced ? 0.01 : 0.28, ease: "easeOut" }}
                      >
                        <ThemePicker />
                      </motion.div>
                      <GlassPicker />
                      <motion.div
                        initial={reduced ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reduced ? 0.01 : 0.28, delay: reduced ? 0 : 0.04, ease: "easeOut" }}
                      >
                        <SidebarLayoutPicker />
                      </motion.div>
                      <LivePreview glass={glass} resolved={resolved} />
                    </>
                  )}
                  {step === 3 && (
                    <>
                      <AccountConnectCard />
                      <p className="flex items-center gap-2 rounded-[14px] border border-line bg-inset/60 px-3.5 py-3 text-[11.5px] text-ink-secondary">
                        <Lock className="size-3.5 shrink-0 text-berry" aria-hidden />
                        {t("onboarding.accountNote")}
                      </p>
                    </>
                  )}
                </motion.section>
              </AnimatePresence>
            </div>
          </div>

          {/* Ações fixas no fundo em mobile, rodapé do cartão no desktop */}
          <footer className="sticky bottom-0 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-5 py-4 sm:px-9">
            <div className="flex items-center gap-2">
              {step > 1 && (
                <Button
                  variant="ghost"
                  size="md"
                  onClick={() => setStep((s) => (s - 1) as Step)}
                >
                  <ArrowLeft className="size-4" aria-hidden />
                  {t("onboarding.back")}
                </Button>
              )}
              {step === 3 && (
                <Button variant="ghost" size="md" className="text-ink-muted" onClick={finish}>
                  {t("onboarding.notNow")}
                </Button>
              )}
            </div>
            {step < 3 ? (
              <Button variant="primary" size="md" onClick={() => setStep((s) => (s + 1) as Step)}>
                {t("onboarding.continue")}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            ) : (
              <Button variant="primary" size="md" onClick={finish}>
                {t("onboarding.start")}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            )}
          </footer>
        </div>
      </main>
    </motion.div>
  );
}
