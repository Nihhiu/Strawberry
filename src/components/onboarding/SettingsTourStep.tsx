import { useCallback, useLayoutEffect, useRef, useState, type Ref } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Settings } from "lucide-react";
import { useI18n } from "../../lib/i18n";

interface Point {
  x: number;
  y: number;
}

interface TourPoints {
  start: Point;
  mid1: Point;
  mid2: Point;
  target: Point;
}

const RING_TIMES = [0, 0.39, 0.42, 0.8, 0.86, 1];
const RING_OPACITY = [0, 0, 1, 1, 0, 0];

const PING_TIMES = [0, 0.39, 0.43, 0.56, 1];
const PING_OPACITY = [0, 0, 0.5, 0, 0];
const PING_SCALE = [0.5, 0.5, 0.9, 1.9, 1.9];

const GEAR_TIMES = [0, 0.38, 0.42, 0.5, 0.56, 0.78, 0.84, 1];
const GEAR_SCALE = [1, 1, 1.14, 1.05, 1.14, 1.04, 1, 1];

const LAYER_TIMES = [0, 0.39, 0.41, 0.45, 0.82, 0.86, 0.94, 1];
const CHAT_OPACITY = [1, 1, 1, 0, 0, 0, 1, 1];
const SETTINGS_OPACITY = [0, 0, 1, 1, 1, 1, 0, 0];

const TOUR_DURATION = 4.4;
const TOUR_REPEAT_DELAY = 0.55;
const TOUR_CYCLE = TOUR_DURATION + TOUR_REPEAT_DELAY;

function round(point: Point): Point {
  return { x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 };
}

function samePoints(a: TourPoints, b: TourPoints) {
  return (
    a.start.x === b.start.x &&
    a.start.y === b.start.y &&
    a.mid1.x === b.mid1.x &&
    a.mid1.y === b.mid1.y &&
    a.mid2.x === b.mid2.x &&
    a.mid2.y === b.mid2.y &&
    a.target.x === b.target.x &&
    a.target.y === b.target.y
  );
}

/** Ponteiro pontiagudo em (0,0) para o cursor da visita guiada. */
function CursorPointer() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 19 24"
      className="h-[20px] w-[16px] drop-shadow-[0_1px_2px_rgba(28,21,24,0.4)] sm:h-[24px] sm:w-[19px]"
    >
      <path
        d="M0.8 0.8 L0.8 18.5 L5.5 14 L8.8 21 L12 19.5 L8.7 12.7 L15.2 12.3 Z"
        fill="#FFFDFC"
        stroke="#1C1518"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Barra neutra que representa uma linha de conteúdo, sem texto. */
function Bar({ className }: { className?: string }) {
  return <span aria-hidden className={`block rounded-full bg-current ${className ?? ""}`} />;
}

/**
 * Um único conjunto de keyframes (posição + opacidade no mesmo frame) para o
 * cursor nunca aparecer com os eixos ou a opacidade desalinhados no reinício
 * do ciclo.
 */
function cursorKeyframes(points: TourPoints): Keyframe[] {
  const at = (fraction: number) => (fraction * TOUR_DURATION) / TOUR_CYCLE;
  const frame = (offset: number, point: Point, opacity: number, easing = "cubic-bezier(0.42, 0, 0.58, 1)"): Keyframe => ({
    offset,
    transform: `translate3d(${point.x}px, ${point.y}px, 0)`,
    opacity,
    easing,
  });

  return [
    frame(at(0), points.start, 0),
    frame(at(0.05), points.start, 1),
    frame(at(0.15), points.mid1, 1),
    frame(at(0.27), points.mid2, 1),
    frame(at(0.4), points.target, 1),
    frame(at(0.8), points.target, 1),
    frame(at(0.88), points.target, 0),
    frame(1, points.target, 0, "linear"),
  ];
}

function AnimatedCursor({ points }: { points: TourPoints }) {
  const cursorRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const cursor = cursorRef.current;
    if (!cursor || typeof cursor.animate !== "function") return;
    const animation = cursor.animate(cursorKeyframes(points), {
      duration: TOUR_CYCLE * 1000,
      iterations: Infinity,
    });
    return () => animation.cancel();
  }, [points]);

  return (
    <div
      ref={cursorRef}
      aria-hidden
      className="pointer-events-none absolute left-0 top-0 z-20 will-change-transform"
      style={{
        transform: `translate3d(${points.start.x}px, ${points.start.y}px, 0)`,
        opacity: 0,
      }}
    >
      <CursorPointer />
    </div>
  );
}

/** Sidebar em wireframe: marca, ação principal, pesquisa, navegação e conta. */
function SidebarWireframe({
  gearRef,
  points,
  reduced,
  loop,
}: {
  gearRef: Ref<HTMLSpanElement>;
  points: TourPoints | null;
  reduced: boolean;
  loop: { duration: number; repeat: number; repeatDelay: number };
}) {
  return (
    <div className="flex h-full w-[33%] min-w-[104px] max-w-[190px] shrink-0 flex-col bg-sidebar px-2 pb-2 pt-2.5 text-sidebar-ink sm:px-2.5 sm:pb-3 sm:pt-3">
      <div className="flex items-center gap-1.5 px-0.5">
        <span className="size-4 shrink-0 rounded-full bg-gradient-to-br from-[#FF8FA8] to-[#FF2D55] shadow-[0_0_0_1px_rgba(255,255,255,0.08)] sm:size-[18px]" />
        <span className="h-2 w-14 rounded-full bg-[#FBF7F4]/80 sm:h-2.5 sm:w-16" />
      </div>

      <div className="mt-2.5 flex h-7 items-center justify-center gap-1.5 rounded-[9px] bg-gradient-to-r from-[#FFB3C7] via-[#FF7F9E] to-[#FF3D67] sm:mt-3 sm:h-8 sm:rounded-[10px]">
        <span className="relative block size-2.5 shrink-0 sm:size-3">
          <span className="absolute left-1/2 top-0 h-full w-[1.5px] -translate-x-1/2 rounded-full bg-[#2B0F18]/45" />
          <span className="absolute left-0 top-1/2 h-[1.5px] w-full -translate-y-1/2 rounded-full bg-[#2B0F18]/45" />
        </span>
        <span className="h-1.5 w-10 rounded-full bg-[#2B0F18]/30 sm:h-2 sm:w-12" />
      </div>

      <div className="mt-2 flex h-6 items-center gap-1.5 rounded-[8px] border border-white/[0.08] bg-white/[0.04] px-2 sm:mt-2.5 sm:h-7">
        <span className="size-2.5 shrink-0 rounded-[3px] border border-sidebar-ink-muted/60 sm:size-3" />
        <span className="h-1.5 w-12 rounded-full bg-sidebar-ink-muted/35 sm:w-14" />
      </div>

      <div className="mt-2.5 flex flex-col gap-0.5 sm:mt-3">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className={
              index === 0
                ? "relative flex h-5 items-center gap-1.5 rounded-[7px] bg-sidebar-raised px-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] sm:h-[22px]"
                : "flex h-5 items-center gap-1.5 rounded-[7px] px-1.5 sm:h-[22px]"
            }
          >
            {index === 0 && (
              <span className="aurora-bar absolute left-0 top-1/2 h-2.5 w-[2px] -translate-y-1/2 rounded-[2px]" />
            )}
            <span
              className={
                index === 0
                  ? "size-2.5 shrink-0 rounded-[3px] bg-sidebar-ink/75 sm:size-3"
                  : "size-2.5 shrink-0 rounded-[3px] bg-sidebar-ink-muted/45 sm:size-3"
              }
            />
            <span
              className={
                index === 0
                  ? "h-1.5 rounded-full bg-sidebar-ink/75"
                  : "h-1.5 rounded-full bg-sidebar-ink-muted/35"
              }
              style={{ width: [46, 38, 44, 34][index] }}
            />
            {index === 0 && (
              <span className="ml-auto size-1.5 shrink-0 rounded-full bg-berry sm:size-2" />
            )}
          </div>
        ))}
      </div>

      {/* Pré-visualizações de conversas: só em ecrãs largos */}
      <div className="mt-2.5 hidden min-h-0 flex-1 flex-col gap-0.5 overflow-hidden lg:flex">
        {[0, 1].map((index) => (
          <div
            key={index}
            className="flex h-7 shrink-0 items-center gap-2 rounded-[9px] px-1.5"
          >
            <span
              className={
                index === 0
                  ? "size-5 shrink-0 rounded-full bg-gradient-to-br from-[#FFE0D2] to-[#FF8A73]"
                  : "size-5 shrink-0 rounded-full bg-gradient-to-br from-[#D6F0E2] to-[#8FD9B8]"
              }
            />
            <span className="min-w-0 flex-1 space-y-1">
              <Bar className="h-1.5 w-14 bg-sidebar-ink/60" />
              <Bar className="h-1 w-10 bg-sidebar-ink-muted/35" />
            </span>
            <span className="h-1 w-3 shrink-0 rounded-full bg-sidebar-ink-muted/30" />
          </div>
        ))}
      </div>

      {/* Cartão de conta no fundo — o alvo da visita */}
      <div className="mt-auto pt-2">
        <div className="flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-white/[0.07] bg-[#221A1E] p-1.5 sm:min-h-[40px] sm:gap-2 sm:rounded-[12px] sm:p-2 lg:min-h-[44px]">
          <span className="size-5 shrink-0 rounded-full bg-gradient-to-br from-[#FFE0D2] to-[#FF8A73] sm:size-6" />
          <span className="min-w-0 flex-1 space-y-1">
            <Bar className="h-1.5 w-full max-w-14 bg-[#FFF8F4]/80 sm:h-2" />
            <Bar className="hidden h-1 w-2/3 max-w-9 bg-sidebar-ink-muted/45 sm:block" />
          </span>
          <span
            ref={gearRef}
            className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-[7px] text-sidebar-ink-secondary sm:size-7"
          >
            {points && reduced && (
              <span className="pointer-events-none absolute -inset-1 rounded-[9px] border-2 border-berry bg-berry/15 shadow-[0_0_0_4px_rgba(255,45,85,0.14)]" />
            )}
            {points && !reduced && (
              <>
                <motion.span
                  className="pointer-events-none absolute -inset-1 rounded-[9px] border-2 border-berry bg-berry/15 shadow-[0_0_0_4px_rgba(255,45,85,0.14)]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: RING_OPACITY }}
                  transition={{ ...loop, times: RING_TIMES, ease: "easeInOut" }}
                />
                <motion.span
                  className="pointer-events-none absolute inset-0 rounded-[8px] border border-berry bg-berry/25"
                  initial={{ opacity: 0, scale: 0.5 }}
                  animate={{ opacity: PING_OPACITY, scale: PING_SCALE }}
                  transition={{ ...loop, times: PING_TIMES, ease: "easeOut" }}
                />
              </>
            )}
            <motion.span
              className="relative z-10 inline-flex"
              animate={points && !reduced ? { scale: GEAR_SCALE } : undefined}
              transition={
                points && !reduced
                  ? { ...loop, times: GEAR_TIMES, ease: "easeInOut" }
                  : undefined
              }
            >
              <Settings className="size-3 sm:size-3.5" strokeWidth={1.9} />
            </motion.span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Conversa em wireframe, apenas com contentores. */
function ChatWireframe() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex h-[34px] shrink-0 items-center gap-1.5 border-b border-line px-2.5 sm:h-[42px] sm:gap-2 sm:px-3.5">
        <span className="size-4 shrink-0 rounded-full bg-gradient-to-br from-[#FFE0D2] to-[#FF8A73] sm:size-5" />
        <span className="min-w-0 flex-1 space-y-1">
          <Bar className="h-1.5 w-16 bg-ink/55 sm:h-2" />
          <Bar className="h-1 w-9 bg-ink/20" />
        </span>
        <span className="size-3 shrink-0 rounded-[4px] bg-ink/15" />
        <span className="size-3 shrink-0 rounded-full border border-ink/20" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-2.5 py-2.5 sm:gap-2.5 sm:px-3.5 sm:py-3.5">
        <div className="flex items-end gap-1.5">
          <span className="size-4 shrink-0 rounded-full bg-gradient-to-br from-[#FFE0D2] to-[#FF8A73] sm:size-5" />
          <span className="flex h-7 w-[52%] max-w-[160px] items-center rounded-[10px] rounded-bl-[4px] border border-line bg-panel px-2.5 shadow-card sm:h-8">
            <Bar className="h-1.5 w-4/5 bg-ink/20" />
          </span>
        </div>
        <div className="flex justify-end">
          <span className="flex h-7 w-[44%] max-w-[140px] items-center justify-end rounded-[10px] rounded-br-[4px] bg-gradient-to-br from-[#FF6688] to-[#FF2D55] px-2.5 shadow-card sm:h-8">
            <Bar className="h-1.5 w-3/5 bg-[#2B0F18]/30" />
          </span>
        </div>

        <div className="mt-auto flex h-7 items-center gap-1.5 rounded-[10px] border border-line bg-panel px-2 shadow-card sm:h-8 sm:gap-2 sm:rounded-[12px] sm:px-2.5">
          <span className="size-3 shrink-0 rounded-full border border-ink/25 sm:size-3.5" />
          <Bar className="h-1.5 flex-1 bg-ink/15" />
          <span className="size-4 shrink-0 rounded-full bg-berry sm:size-[18px]" />
        </div>
      </div>
    </div>
  );
}

/** Definções em wireframe: opções e extensões, sem texto. */
function SettingsWireframe() {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex h-[34px] shrink-0 items-center gap-2 border-b border-line px-2.5 sm:h-[42px] sm:px-3.5">
        <Bar className="h-2 w-16 bg-ink/45 sm:h-2.5 sm:w-20" />
        <span className="ml-auto size-3 rounded-full border border-ink/20 sm:size-3.5" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-2.5 py-2.5 sm:gap-2.5 sm:px-4 sm:py-3.5">
        <div className="mx-auto flex w-full max-w-[300px] flex-1 flex-col justify-center gap-2 sm:gap-2.5">
          <div className="space-y-1.5">
            <Bar className="h-1.5 w-12 bg-ink/25" />
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className={
                    index === 0
                      ? "flex h-10 items-center justify-center rounded-[9px] border border-berry/25 bg-berry/[0.07] sm:h-12 sm:rounded-[11px]"
                      : "flex h-10 items-center justify-center rounded-[9px] border border-line bg-panel shadow-[0_1px_2px_rgba(28,21,24,0.04)] sm:h-12 sm:rounded-[11px]"
                  }
                >
                  <span
                    className={
                      index === 0
                        ? "size-4 rounded-[5px] bg-berry/45 sm:size-5"
                        : "size-4 rounded-[5px] bg-ink/12 sm:size-5"
                    }
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Bar className="h-1.5 w-10 bg-ink/25" />
            {[0, 1].map((index) => (
              <div
                key={index}
                className="flex h-8 items-center gap-2 rounded-[9px] border border-line bg-panel px-2 shadow-[0_1px_2px_rgba(28,21,24,0.04)] sm:h-9 sm:rounded-[10px] sm:px-2.5"
              >
                <span className="size-3 shrink-0 rounded-[4px] bg-ink/12 sm:size-3.5" />
                <Bar className="h-1.5 flex-1 max-w-[72px] bg-ink/15 sm:max-w-[96px]" />
                <span
                  className={
                    index === 0
                      ? "ml-auto flex h-3.5 w-6 shrink-0 items-center justify-end rounded-full bg-berry/85 p-0.5 sm:h-4 sm:w-7"
                      : "ml-auto flex h-3.5 w-6 shrink-0 items-center justify-start rounded-full bg-ink/10 p-0.5 sm:h-4 sm:w-7"
                  }
                >
                  <span
                    className={
                      index === 0
                        ? "size-2.5 rounded-full bg-white/95 sm:size-3"
                        : "size-2.5 rounded-full bg-ink/25 sm:size-3"
                    }
                  />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Último passo do onboarding: uma miniatura minimalista da app, feita só de
 * contentores. O cursor viaja até à engrenagem no fundo da sidebar, clica e a
 * área principal transforma-se nas definições (onde se personaliza a app e se
 * adicionam extensões). Em movimento reduzido tudo fica estático sobre o alvo.
 */
export function SettingsTourStep({ ambientDisabled = false }: { ambientDisabled?: boolean } = {}) {
  const { t } = useI18n();
  const reduced = useReducedMotion() ?? false;
  const still = reduced || ambientDisabled;
  const frameRef = useRef<HTMLDivElement>(null);
  const gearRef = useRef<HTMLSpanElement>(null);
  const [points, setPoints] = useState<TourPoints | null>(null);

  const measure = useCallback(() => {
    const frame = frameRef.current;
    const gear = gearRef.current;
    if (!frame || !gear) return;
    const frameRect = frame.getBoundingClientRect();
    const gearRect = gear.getBoundingClientRect();
    if (frameRect.width <= 0 || frameRect.height <= 0) return;

    const target = round({
      x: gearRect.left - frameRect.left + gearRect.width / 2,
      y: gearRect.top - frameRect.top + gearRect.height / 2,
    });
    const start = round({
      x: frameRect.width * 0.64,
      y: frameRect.height * 0.42,
    });
    const mid1 = round({
      x: frameRect.width * 0.5,
      y: frameRect.height * 0.3,
    });
    const mid2 = round({
      x: target.x + frameRect.width * 0.14,
      y: target.y - frameRect.height * 0.18,
    });
    const next = { start, mid1, mid2, target };
    setPoints((prev) => (prev && samePoints(prev, next) ? prev : next));
  }, []);

  useLayoutEffect(() => {
    measure();
    const frame = frameRef.current;
    const gear = gearRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    if (gear) observer.observe(gear);
    return () => observer.disconnect();
  }, [measure]);

  const loop = {
    duration: TOUR_DURATION,
    repeat: Infinity,
    repeatDelay: TOUR_REPEAT_DELAY,
  } as const;

  return (
    <div
      ref={frameRef}
      role="img"
      aria-label={t("onboarding.tourAria")}
      className="relative isolate h-[252px] w-full overflow-hidden rounded-[18px] border border-line bg-panel shadow-card sm:h-[320px] lg:h-[360px]"
    >
      <div aria-hidden className="flex h-full w-full">
        <SidebarWireframe gearRef={gearRef} points={points} reduced={still} loop={loop} />

        <div className="relative min-w-0 flex-1 bg-canvas text-ink">
          {still ? (
            <SettingsWireframe />
          ) : (
            <>
              <motion.div
                className="absolute inset-0"
                initial={false}
                animate={{ opacity: CHAT_OPACITY }}
                transition={{ ...loop, times: LAYER_TIMES, ease: "easeInOut" }}
              >
                <ChatWireframe />
              </motion.div>
              <motion.div
                className="absolute inset-0"
                initial={false}
                animate={{ opacity: SETTINGS_OPACITY }}
                transition={{ ...loop, times: LAYER_TIMES, ease: "easeInOut" }}
              >
                <SettingsWireframe />
              </motion.div>
            </>
          )}
        </div>
      </div>

      {/* Cursor da visita guiada */}
      {points && still && (
        <div
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 z-20"
          style={{ transform: `translate3d(${points.target.x}px, ${points.target.y}px, 0)` }}
        >
          <CursorPointer />
        </div>
      )}
      {points && !still && <AnimatedCursor points={points} />}
    </div>
  );
}
