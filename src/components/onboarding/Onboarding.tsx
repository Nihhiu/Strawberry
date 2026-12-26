import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { cn } from "../../lib/cn";
import { BUILTIN_MANIFESTS, builtinInstalled } from "../../lib/extensions/manifest";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { usePerformanceSettings } from "../../lib/performanceSettings";
import { defaultName, useProfileStore } from "../../lib/profile";
import { useAppStore } from "../../lib/store";
import { useThemeStore, type GlassMode } from "../../lib/theme";
import { useResolvedTheme } from "../../lib/theme-provider";
import { GlassPicker, LIGHT_GLASS_PREVIEW_STYLE } from "../preferences/GlassPicker";
import { LanguagePicker } from "../preferences/LanguagePicker";
import { NameField } from "../preferences/NameField";
import { NotificationSoundControls } from "../preferences/NotificationSoundControls";
import { SidebarLayoutPicker } from "../preferences/SidebarLayoutPicker";
import { ThemePicker } from "../preferences/ThemePicker";
import { BrandMark } from "../ui/BrandMark";
import { Button } from "../ui/Button";
import { AccountsStep } from "./AccountsStep";
import { ExtensionsStep } from "./ExtensionsStep";
import { SettingsTourStep } from "./SettingsTourStep";
import { WelcomeIntro } from "./WelcomeIntro";

const STEPS = [1, 2, 3, 4, 5] as const;
type Step = (typeof STEPS)[number];

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const STEP_META: Record<Step, { title: TranslationKey; description: TranslationKey }> = {
  1: { title: "onboarding.step1Title", description: "onboarding.step1Desc" },
  2: { title: "onboarding.step2Title", description: "onboarding.step2Desc" },
  3: { title: "onboarding.step3Title", description: "onboarding.step3Desc" },
  4: { title: "onboarding.step4Title", description: "onboarding.step4Desc" },
  5: { title: "onboarding.step5Title", description: "onboarding.step5Desc" },
};

/** Mini-shell que reage em tempo real ao tema e ao material de vidro escolhidos.
 *  Usa superfícies leves estáticas (sem filtros SVG nem backdrop-filter) para
 *  mostrar o material sem montar vidro real pesado durante a configuração. */
function LivePreview({ glass, resolved }: { glass: GlassMode; resolved: "light" | "dark" }) {
  const { t } = useI18n();
  const name = useProfileStore((s) => s.name);
  const language = useProfileStore((s) => s.language);
  const displayName = name.trim() || defaultName(language);
  const themeLabel = resolved === "dark" ? t("prefs.themeDark") : t("prefs.themeLight");
  const smokedLabelVars =
    glass === "smoked"
      ? ({
          "--glass-label-ink": "#fbf7f4",
          "--glass-label-muted": "#c9bfc3",
        } as unknown as CSSProperties)
      : undefined;
  const lightSurfaceStyle = {
    ...LIGHT_GLASS_PREVIEW_STYLE[glass],
    ...(smokedLabelVars ?? {}),
  };

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold text-ink">{t("onboarding.previewLabel")}</p>
      <div
        role="img"
        aria-label={`${t("onboarding.previewLabel")}: ${displayName} · ${t("prefs.sidebarLayoutName")} · ${themeLabel}`}
        className="relative flex h-[104px] w-full items-center justify-center overflow-hidden rounded-[16px] border border-line"
        style={{
          backgroundImage:
            "linear-gradient(120deg, var(--accent-peach) 0%, var(--accent-blush) 38%, var(--accent-milk) 68%, var(--accent-pink) 100%)",
        }}
      >
        <span
          aria-hidden
          className="absolute -left-6 -top-8 size-32 rounded-full"
          style={{
            background:
              "radial-gradient(circle, color-mix(in srgb, var(--accent-berry) 35%, transparent), transparent 70%)",
          }}
        />
        <span
          aria-hidden
          className="absolute -bottom-10 right-0 size-36 rounded-full"
          style={{
            background: "radial-gradient(circle, var(--accent-peach), transparent 70%)",
          }}
        />
        <div
          className="relative flex w-[min(88%,360px)] items-center gap-3 rounded-[14px] px-4 py-3"
          style={lightSurfaceStyle}
        >
          <BrandMark size={24} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-[color:var(--glass-label-ink)]">
              {displayName}
            </p>
            <p className="truncate text-[11px] text-[color:var(--glass-label-muted)]">
              {t("prefs.sidebarLayoutName")} · {themeLabel}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Mede a altura do cartão logo que o passo entra (para o container poder
 *  esticar/encolher e repor o scroll no momento certo). */
function StepPresence({ onMount }: { onMount: () => void }) {
  useLayoutEffect(() => {
    onMount();
  }, [onMount]);
  return null;
}

export function Onboarding() {
  const [showWelcome, setShowWelcome] = useState(true);
  const finishWelcome = useCallback(() => setShowWelcome(false), []);

  if (showWelcome) return <WelcomeIntro onDone={finishWelcome} />;
  return <OnboardingFlow />;
}

function OnboardingFlow() {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [step, setStep] = useState<Step>(1);
  const [maxStep, setMaxStep] = useState<Step>(1);
  const [exiting, setExiting] = useState(false);
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  const [heightReady, setHeightReady] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const builtinIds = new Set(BUILTIN_MANIFESTS.map((m) => m.id));
    const installed = useAppStore.getState().extensions;
    return new Set(
      installed.map((e) => e.manifest.id).filter((id) => builtinIds.has(id)),
    );
  });
  const mainRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const resolved = useResolvedTheme();
  const glass = useThemeStore((s) => s.glass);
  const completeOnboarding = useProfileStore((s) => s.completeOnboarding);
  const disableAmbientAnimations = usePerformanceSettings((s) => s.disableAmbientAnimations);
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);

  const meta = STEP_META[step];
  const isLast = step === STEPS.length;

  const measureCard = useCallback(() => {
    const main = mainRef.current;
    if (!main) return;
    const styles = getComputedStyle(main);
    const available = Math.max(
      0,
      main.clientHeight -
        (parseFloat(styles.paddingTop) || 0) -
        (parseFloat(styles.paddingBottom) || 0),
    );

    let target = available;
    if (window.matchMedia("(min-width: 1024px)").matches) {
      const content = contentRef.current;
      // During AnimatePresence's exit gap there is no step mounted: keep the
      // previous height instead of collapsing the card to nothing.
      if (!content || !content.querySelector("[data-step-section]")) return;
      const natural =
        (headerRef.current?.offsetHeight ?? 0) +
        (titleRef.current?.offsetHeight ?? 0) +
        content.offsetHeight +
        (footerRef.current?.offsetHeight ?? 0) +
        2;
      target = Math.min(natural, available);
    }

    setCardHeight((prev) => (prev === target ? prev : target));
  }, []);

  const handleStepMount = useCallback(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    measureCard();
  }, [measureCard]);

  useLayoutEffect(() => {
    measureCard();

    const observer = new ResizeObserver(() => measureCard());
    for (const node of [
      mainRef.current,
      headerRef.current,
      titleRef.current,
      footerRef.current,
      contentRef.current,
    ]) {
      if (node) observer.observe(node);
    }

    const desktop = window.matchMedia("(min-width: 1024px)");
    const onBreakpoint = () => measureCard();
    desktop.addEventListener("change", onBreakpoint);

    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", onBreakpoint);
    };
  }, [measureCard]);

  useEffect(() => {
    setHeightReady(true);
  }, []);

  /** Instala as extensões base marcadas (nunca desinstala nada). */
  function commitSelectedExtensions() {
    const { extensions, installExtension } = useAppStore.getState();
    const installed = new Set(extensions.map((e) => e.manifest.id));
    for (const manifest of BUILTIN_MANIFESTS) {
      if (selectedIds.has(manifest.id) && !installed.has(manifest.id)) {
        installExtension(builtinInstalled(manifest));
      }
    }
  }

  function goToStep(target: Step) {
    if (target === step) return;
    if (target > step) {
      if (target > maxStep) return;
      if (step === 3) commitSelectedExtensions();
    }
    setStep(target);
  }

  function goNext() {
    if (isLast) return;
    if (step === 3) commitSelectedExtensions();
    const next = (step + 1) as Step;
    setStep(next);
    setMaxStep((prev) => (next > prev ? next : prev));
  }

  function toggleExtension(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Termina o onboarding (saltar ou concluir). O nome vazio recebe o valor
   *  por omissão em `completeOnboarding`; o resto do perfil fica como está. */
  function finish() {
    setExiting(true);
  }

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
      className="grain relative flex h-dvh w-full overflow-hidden bg-canvas text-ink"
    >
      {/* Dois blooms difusos atrás dos painéis */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className={cn(
            "absolute -left-24 top-[-14%] size-[520px] rounded-full opacity-45",
            !disableAmbientAnimations && "animate-float-slow",
            !disableBackdropBlur && "blur-[120px]",
          )}
          style={{ background: "radial-gradient(circle, var(--accent-pink), transparent 65%)" }}
        />
        <div
          className={cn(
            "absolute -right-20 bottom-[-18%] size-[560px] rounded-full opacity-35",
            !disableAmbientAnimations && "animate-float-slow",
            !disableBackdropBlur && "blur-[130px]",
          )}
          style={{
            background: "radial-gradient(circle, var(--accent-peach), transparent 65%)",
            animationDelay: "-6s",
          }}
        />
      </div>

      {/* Coluna esquerda (>=1024px): marca e passos com o título da secção atual */}
      <aside className="relative hidden w-[336px] shrink-0 flex-col justify-between px-10 py-12 lg:flex xl:w-[380px] xl:px-14">
        <div>
          <div className="flex items-center gap-2.5">
            <BrandMark size={30} />
            <span className="font-display text-[24px] leading-none text-ink">strawberry</span>
          </div>

          <nav aria-label={t("onboarding.stepsLabel")} className="mt-14">
            <motion.ol
              className="space-y-1.5"
              initial={reduced ? false : "hidden"}
              animate="show"
              variants={{
                hidden: {},
                show: { transition: { staggerChildren: 0.05, delayChildren: 0.08 } },
              }}
            >
              {STEPS.map((item) => {
                const itemMeta = STEP_META[item];
                const isCurrent = item === step;
                const reachable = item <= maxStep;

                return (
                  <motion.li
                    key={item}
                    layout={!reduced}
                    variants={{
                      hidden: { opacity: 0, x: -10 },
                      show: {
                        opacity: 1,
                        x: 0,
                        transition: { duration: reduced ? 0 : 0.3, ease: EASE_OUT },
                      },
                    }}
                    transition={{
                      layout: { duration: reduced ? 0 : 0.36, ease: EASE_OUT },
                    }}
                    className="relative"
                  >
                    {isCurrent && (
                      <motion.div
                        layoutId="onboarding-step-highlight"
                        aria-hidden
                        className="absolute inset-0 rounded-[16px] border border-line-soft bg-panel shadow-card"
                        transition={{ duration: reduced ? 0 : 0.36, ease: EASE_OUT }}
                      />
                    )}

                    {isCurrent ? (
                      <div aria-current="step" className="relative px-3.5 py-3">
                        <motion.div
                          initial={reduced ? false : { opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: reduced ? 0 : 0.26, ease: EASE_OUT }}
                          className="flex items-start gap-3"
                        >
                          <motion.span
                            initial={reduced ? false : { scale: 0.7, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ duration: reduced ? 0 : 0.3, ease: "backOut" }}
                            className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-berry font-mono text-[10px] font-semibold text-ink-on-accent"
                          >
                            {item}
                          </motion.span>
                          <div className="min-w-0">
                            <h1 className="font-display text-[23px] leading-[1.12] tracking-[-0.01em] text-ink">
                              {t(itemMeta.title)}
                            </h1>
                            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">
                              {t(itemMeta.description)}
                            </p>
                          </div>
                        </motion.div>
                      </div>
                    ) : reachable ? (
                      <button
                        type="button"
                        onClick={() => goToStep(item)}
                        className="focus-aura group relative flex w-full items-center gap-3 rounded-[16px] border border-transparent px-3.5 py-2.5 text-left text-ink-secondary transition-[background-color,border-color,box-shadow,color] duration-200 hover:border-line hover:bg-panel hover:text-ink hover:shadow-card"
                      >
                        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-panel font-mono text-[10px] font-semibold text-ink-secondary transition-colors duration-200 group-hover:border-berry/35 group-hover:bg-berry/10 group-hover:text-berry">
                          {item}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                          {t(itemMeta.title)}
                        </span>
                        <ArrowRight
                          aria-hidden
                          className="size-3.5 shrink-0 -translate-x-1 text-berry opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100"
                        />
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 border border-transparent px-3.5 py-2.5">
                        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line-soft font-mono text-[10px] font-semibold text-ink-muted">
                          {item}
                        </span>
                        <span className="min-w-0 truncate text-[13px] text-ink-muted">
                          {t(itemMeta.title)}
                        </span>
                      </div>
                    )}
                  </motion.li>
                );
              })}
            </motion.ol>
          </nav>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="-ml-3 self-start text-[12px] text-ink-muted"
          onClick={finish}
        >
          {t("onboarding.skip")}
        </Button>
      </aside>

      {/* Coluna direita: cartão do passo atual */}
      <main
        ref={mainRef}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center px-3 py-3 sm:px-8 sm:py-4 lg:px-10 lg:py-6"
      >
        <div
          style={{
            height: cardHeight ?? undefined,
            transition:
              reduced || !heightReady
                ? undefined
                : "height 380ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          className="flex h-full min-h-0 w-full max-w-[680px] flex-col overflow-hidden rounded-[24px] border border-line bg-panel text-ink shadow-float sm:rounded-[28px] lg:h-auto lg:max-h-[calc(100dvh-48px)]"
        >
          {/* Cabeçalho compacto em mobile */}
          <header
            ref={headerRef}
            className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 sm:px-8 lg:hidden"
          >
            <div className="flex items-center gap-2">
              <BrandMark size={22} />
              <span className="font-display text-[19px] leading-none text-ink">strawberry</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[11.5px] tabular-nums text-ink-muted">
                {t("onboarding.stepOf", { current: step, total: STEPS.length })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="px-2.5 text-[12px] text-ink-muted"
                onClick={finish}
              >
                {t("onboarding.skip")}
              </Button>
            </div>
          </header>

          {/* Título e progresso em mobile */}
          <div ref={titleRef} className="shrink-0 px-5 pb-4 pt-3 sm:px-8 lg:hidden">
            <h1 className="font-display text-[27px] leading-[1.08] tracking-[-0.01em] text-ink sm:text-[31px]">
              {t(meta.title)}
            </h1>
            <p className="mt-1.5 max-w-[520px] text-[12.5px] leading-relaxed text-ink-secondary">
              {t(meta.description)}
            </p>
            <div className="mt-4 flex gap-1.5" aria-hidden>
              {STEPS.map((item) => (
                <span
                  key={item}
                  className={cn(
                    "h-[3px] flex-1 rounded-pill transition-colors duration-300",
                    item <= step ? "bg-berry" : "bg-line-soft",
                  )}
                />
              ))}
            </div>
          </div>

          <div
            ref={bodyRef}
            className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
          >
            <div
              ref={contentRef}
              aria-live="polite"
              aria-atomic="true"
              className="min-w-0 px-5 pb-6 pt-1 sm:px-8 lg:px-9 lg:pb-8 lg:pt-9"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.section
                  key={step}
                  data-step-section
                  initial={reduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reduced ? { opacity: 1 } : { opacity: 0 }}
                  transition={{ duration: reduced ? 0 : 0.2, ease: "easeOut" }}
                  className="min-w-0 space-y-6"
                >
                  <StepPresence onMount={handleStepMount} />
                  {step === 1 && (
                    <>
                      <NameField autoFocus onEnter={goNext} />
                      <LanguagePicker />
                    </>
                  )}
                  {step === 2 && (
                    <>
                      <ThemePicker />
                      <GlassPicker />
                      <SidebarLayoutPicker />
                      <LivePreview glass={glass} resolved={resolved} />
                      <div className="space-y-2 border-t border-line-soft pt-5">
                        <div>
                          <p className="text-[13px] font-semibold text-ink">
                            {t("settings.notifSound")}
                          </p>
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
                            {t("settings.notifSoundDesc")}
                          </p>
                        </div>
                        <NotificationSoundControls className="mt-1" />
                      </div>
                    </>
                  )}
                  {step === 3 && (
                    <ExtensionsStep selectedIds={selectedIds} onToggle={toggleExtension} />
                  )}
                  {step === 4 && <AccountsStep selectedIds={selectedIds} />}
                  {step === 5 && (
                    <SettingsTourStep ambientDisabled={disableAmbientAnimations} />
                  )}
                </motion.section>
              </AnimatePresence>
            </div>
          </div>

          {/* Ações do cartão (o rodapé respeita os cantos arredondados pelo overflow-hidden) */}
          <footer
            ref={footerRef}
            className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-panel px-5 py-3.5 sm:px-8 lg:px-9"
          >
            <div>
              {step > 1 && (
                <Button
                  variant="ghost"
                  size="md"
                  className="-ml-2 sm:-ml-3"
                  onClick={() => goToStep((step - 1) as Step)}
                >
                  <ArrowLeft className="size-4" aria-hidden />
                  {t("onboarding.back")}
                </Button>
              )}
            </div>
            <Button
              variant="primary"
              size="md"
              className="min-w-[112px]"
              onClick={isLast ? finish : goNext}
            >
              {isLast ? t("onboarding.finish") : t("onboarding.continue")}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          </footer>
        </div>
      </main>
    </motion.div>
  );
}
