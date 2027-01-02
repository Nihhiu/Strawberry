import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { usePerformanceSettings } from "../../lib/performanceSettings";

const LETTER_STAGGER = 0.05;
const STEP_MS = 2800;

/** Ecrã de abertura do onboarding: só a saudação, letra a letra. Avança
 *  sozinho passado algum tempo ou assim que o utilizador clicar. */
export function WelcomeIntro({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion() ?? false;
  const disableAmbientAnimations = usePerformanceSettings((s) => s.disableAmbientAnimations);
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);
  const [leaving, setLeaving] = useState(false);
  const text = t("onboarding.welcome");

  let letterIndex = 0;
  const words = text.split(" ").map((word) => {
    const chars = word.split("").map((char) => ({ char, index: letterIndex++ }));
    return { word, chars };
  });

  const leave = useCallback(() => setLeaving(true), []);

  useEffect(() => {
    const timer = window.setTimeout(leave, reduced ? 1400 : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [leave, reduced]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Enter" || event.key === " " || event.key === "Escape") {
        event.preventDefault();
        leave();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [leave]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(onDone, reduced ? 30 : 240);
    return () => window.clearTimeout(timer);
  }, [leaving, onDone, reduced]);

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ duration: reduced ? 0.01 : leaving ? 0.22 : 0.4, ease: "easeOut" }}
      className="grain relative flex h-dvh w-full overflow-hidden bg-canvas pb-[var(--safe-bottom)] pt-[var(--safe-top)] text-ink"
    >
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

      <button
        type="button"
        onClick={leave}
        aria-label={text}
        className="relative z-10 flex h-full w-full cursor-pointer items-center justify-center bg-transparent px-6 text-center focus-visible:outline-2 focus-visible:outline-offset-[-8px] focus-visible:outline-berry/50"
      >
        <span
          role="heading"
          aria-level={1}
          aria-hidden="true"
          className="flex flex-wrap items-baseline justify-center gap-x-[0.24em] gap-y-1 font-display text-[clamp(2.5rem,7.5vw,5.75rem)] leading-[1.05] tracking-[-0.025em] text-ink"
        >
          {words.map(({ word, chars }, wordIndex) => (
            <span
              key={`${word}-${wordIndex}`}
              className={
                word.toLowerCase() === "strawberry"
                  ? "inline-flex whitespace-nowrap text-berry"
                  : "inline-flex whitespace-nowrap"
              }
            >
              {chars.map(({ char, index }) => (
                <motion.span
                  key={`${char}-${index}`}
                  initial={
                    reduced
                      ? false
                      : { opacity: 0, y: "0.16em", filter: "blur(6px)" }
                  }
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  transition={{
                    delay: reduced ? 0 : 0.12 + index * LETTER_STAGGER,
                    duration: reduced ? 0 : 0.42,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="inline-block will-change-transform"
                >
                  {char}
                </motion.span>
              ))}
            </span>
          ))}
        </span>
      </button>
    </motion.div>
  );
}
