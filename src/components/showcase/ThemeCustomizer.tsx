import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import {
  Check,
  Copy,
  Droplets,
  Eclipse,
  Eye,
  Layers,
  Monitor,
  Moon,
  Palette,
  Rainbow,
  RotateCcw,
  Snowflake,
  Sparkles,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import {
  ACCENTS,
  GLASS_MODES,
  accentHex,
  isValidHex,
  useThemeStore,
  type GlassMode,
  type ThemeMode,
} from "../../lib/theme";
import { useResolvedTheme } from "../../lib/theme-provider";
import { GlassPanel } from "../ui/GlassPanel";

const MODES: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

const GLASS_ICONS: Record<GlassMode, typeof Snowflake> = {
  frost: Snowflake,
  mica: Layers,
  liquid: Droplets,
  clear: Eye,
  tinted: Palette,
  smoked: Eclipse,
  prism: Rainbow,
};

const GLASS_PREVIEWS: Record<GlassMode, string> = {
  frost: "border-white/60 bg-white/25 backdrop-blur-[3px]",
  mica: "border-white/30 bg-panel/70 backdrop-blur-[5px] saturate-75",
  liquid:
    "border-white/70 bg-white/10 backdrop-blur-[2px] brightness-110 shadow-[inset_0_1px_0_rgba(255,255,255,.85),inset_0_-1px_0_rgba(255,255,255,.25)]",
  clear:
    "border-white/80 bg-white/5 backdrop-blur-[0.5px] shadow-[inset_0_1px_0_rgba(255,255,255,.95),inset_0_0_0_1px_rgba(255,255,255,.25)]",
  tinted:
    "border-white/50 bg-berry/35 backdrop-blur-[3px] shadow-[inset_0_1px_0_rgba(255,255,255,.6)]",
  smoked: "border-white/25 bg-[#140e12]/75 backdrop-blur-[4px]",
  prism:
    "border-white/60 bg-[linear-gradient(115deg,rgba(255,45,85,.55),rgba(110,231,255,.35)_52%,rgba(255,209,102,.55))] backdrop-blur-[2px] shadow-[inset_0_1px_0_rgba(255,255,255,.85)]",
};

function Label({ index, children }: { index: string; children: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      <span className="font-mono text-[9px] font-semibold tracking-[0.14em] text-berry">{index}</span>
      <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-secondary">
        {children}
      </span>
    </div>
  );
}

export function ThemeCustomizer() {
  const mode = useThemeStore((s) => s.mode);
  const accent = useThemeStore((s) => s.accent);
  const customColor = useThemeStore((s) => s.customColor);
  const glass = useThemeStore((s) => s.glass);
  const setMode = useThemeStore((s) => s.setMode);
  const setAccent = useThemeStore((s) => s.setAccent);
  const setCustomColor = useThemeStore((s) => s.setCustomColor);
  const setGlass = useThemeStore((s) => s.setGlass);
  const reset = useThemeStore((s) => s.reset);
  const resolved = useResolvedTheme();

  const currentHex = accentHex(accent, customColor);
  const activePreset = ACCENTS.find((item) => item.id === accent);

  async function copyTokens() {
    const tokens = `:root {\n  --brand: ${currentHex};\n  --accent-berry: ${currentHex};\n  --glass-mode: ${glass};\n  color-scheme: ${resolved};\n}`;
    try {
      await navigator.clipboard.writeText(tokens);
      toast.success("Tokens copied", { description: `--brand: ${currentHex} · ${glass} glass · ${resolved}` });
    } catch {
      toast.error("Clipboard unavailable", { description: tokens.replace(/\n/g, " ") });
    }
  }

  return (
    <GlassPanel variant="liquid" radius="3xl" className="overflow-hidden p-5 sm:p-7">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-28 size-72 rounded-full opacity-30 blur-[90px]"
        style={{ background: "var(--accent-pink)" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-32 -left-20 size-72 rounded-full opacity-20 blur-[90px]"
        style={{ background: "var(--accent-berry)" }}
      />

      <div className="relative">
        <div className="flex flex-col gap-5 border-b border-line/70 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="eyebrow flex items-center gap-2 text-berry">
              <Palette className="size-3.5" />
              Theme studio
              <span className="text-ink-muted">/</span>
              <span className="text-ink-muted">tokens vivos</span>
            </div>
            <h2 className="mt-3 font-display text-[38px] leading-[1.02] tracking-[-0.01em] text-ink sm:text-[46px]">
              Make it <span className="italic text-gradient-aurora">yours.</span>
            </h2>
            <p className="mt-3 max-w-xl text-[13.5px] leading-relaxed text-ink-secondary">
              O tema Strawberry vive em variáveis CSS e é consumido pelo Tailwind v4. Troca de aparência,
              de cor de marca e de material de vidro sem recarregar — as escolhas ficam guardadas no dispositivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-pill border border-line-soft bg-panel/70 px-3 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-secondary">
              <span className="size-1.5 animate-pulse rounded-full bg-success" />
              {resolved} · {glass} · saved
            </span>
            <button
              type="button"
              onClick={copyTokens}
              className="focus-aura inline-flex h-8 items-center gap-1.5 rounded-pill border border-line-soft bg-panel/70 px-3 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
            >
              <Copy className="size-3.5" />
              Copy tokens
            </button>
            <button
              type="button"
              onClick={() => {
                reset();
                toast("Theme reset", { description: "Strawberry Aurora · System appearance · Liquid glass (Standard)" });
              }}
              className="focus-aura inline-flex h-8 items-center gap-1.5 rounded-pill border border-line-soft bg-panel/70 px-3 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
            >
              <RotateCcw className="size-3.5" />
              Reset
            </button>
          </div>
        </div>

        <div className="grid gap-7 pt-6 lg:grid-cols-2">
          {/* Appearance */}
          <div>
            <Label index="01">Appearance</Label>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Appearance">
              {MODES.map(({ id, label, icon: Icon }) => {
                const active = mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMode(id)}
                    className={cn(
                      "focus-aura group relative flex h-[74px] flex-col items-start justify-between rounded-lg border p-3 text-left transition-all duration-200",
                      active
                        ? "border-rose bg-berry/8 text-ink shadow-[0_0_0_1px_var(--accent-rose),var(--shadow-aura-sm)]"
                        : "border-line-soft bg-panel/65 text-ink-secondary hover:-translate-y-0.5 hover:border-line hover:bg-panel hover:text-ink",
                    )}
                  >
                    <Icon className={cn("size-4", active ? "text-berry" : "text-ink-muted")} />
                    <span className="text-[12.5px] font-medium">{label}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-muted">
              {mode === "system"
                ? `A seguir o sistema — neste momento ${resolved}.`
                : mode === "light"
                  ? "Superfícies de papel quente e tinta aubergine."
                  : "Aubergine profundo, acento Aurora luminoso."}
            </p>
          </div>

          {/* Brand colour */}
          <div>
            <Label index="02">Brand colour</Label>
            <div className="flex flex-wrap items-center gap-2.5">
              {ACCENTS.map((item) => {
                const active = accent === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={`${item.label} · ${item.hex}`}
                    aria-label={`${item.label} accent`}
                    aria-pressed={active}
                    onClick={() => setAccent(item.id)}
                    className={cn(
                      "focus-aura relative size-9 shrink-0 rounded-full transition-transform duration-200 hover:scale-110",
                      active &&
                        "ring-2 ring-berry ring-offset-2 ring-offset-panel",
                    )}
                    style={{
                      background: `radial-gradient(circle at 32% 26%, rgba(255,255,255,.92) 0%, rgba(255,255,255,0) 38%), linear-gradient(140deg, ${item.hex}, ${item.hex})`,
                    }}
                  >
                    {active && (
                      <Check className="absolute inset-0 m-auto size-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.45)]" />
                    )}
                  </button>
                );
              })}

              <label
                title="Custom colour"
                className={cn(
                  "focus-within:outline-1 focus-within:outline-offset-1 focus-within:outline-rose relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-full transition-transform duration-200 hover:scale-110",
                  accent === "custom" && "ring-2 ring-berry ring-offset-2 ring-offset-panel",
                )}
                style={{
                  background:
                    "conic-gradient(from 20deg, #ff2d55, #ff9a8f, #f5c451, #4ade9b, #4a9eff, #b07cff, #ff2d55)",
                }}
              >
                <input
                  type="color"
                  aria-label="Custom brand colour"
                  value={isValidHex(customColor) ? customColor : "#c026d3"}
                  onChange={(event) => setCustomColor(event.target.value.toUpperCase())}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/50" />
              </label>
            </div>

            <div className="mt-4 flex items-center gap-3 rounded-lg border border-line-soft bg-panel/65 px-3 py-2.5">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={currentHex}
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.6, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 28 }}
                  className="size-8 shrink-0 rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,.5),0_4px_12px_color-mix(in_srgb,var(--brand)_40%,transparent)]"
                  style={{
                    background:
                      "radial-gradient(circle at 32% 26%, rgba(255,255,255,.85), transparent 40%), var(--brand)",
                  }}
                />
              </AnimatePresence>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-semibold text-ink">
                  {activePreset?.label ?? "Custom"}
                  <span className="ml-2 font-mono text-[10px] font-normal tracking-[0.04em] text-ink-muted">
                    {currentHex.toUpperCase()}
                  </span>
                </div>
                <div className="truncate text-[11px] text-ink-muted">
                  {activePreset?.note ?? "Escala Aurora gerada automaticamente"}
                </div>
              </div>
              <span className="hidden shrink-0 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-muted sm:block">
                --brand
              </span>
            </div>
          </div>

        </div>

        {/* Glass materials */}
        <div className="mt-7 border-t border-line/60 pt-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Label index="03">Glass material</Label>
              <p className="max-w-2xl text-[11.5px] leading-relaxed text-ink-muted">
                Define o material de <code className="font-mono text-[10.5px]">.glass</code> em toda a UI.
                O Liquid segue o preset <strong className="font-semibold text-ink">Standard</strong> dos botões
                de refração (blur 7 px, saturação 175%, displacement 124, aberração 4,2) em todas as superfícies
                transparentes — header, cards, painéis e botões. Os restantes ficam disponíveis como classes{" "}
                <code className="font-mono text-[10.5px]">.glass-*</code>.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-pill border border-line-soft bg-panel/70 px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-secondary">
              <Sparkles className="size-3 text-berry" />
              {GLASS_MODES.length} materials
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
            {GLASS_MODES.map((item) => {
              const Icon = GLASS_ICONS[item.id];
              const active = glass === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGlass(item.id)}
                  className={cn(
                    "focus-aura group flex flex-col gap-2 rounded-lg border p-2.5 text-left transition-all duration-200",
                    active
                      ? "border-rose bg-berry/8 shadow-[0_0_0_1px_var(--accent-rose),var(--shadow-aura-sm)]"
                      : "border-line-soft bg-panel/65 hover:-translate-y-0.5 hover:border-line hover:bg-panel",
                  )}
                >
                  <span className="relative block h-10 w-full overflow-hidden rounded-sm aurora-wash">
                    <span className="absolute inset-x-2 top-1/2 h-6 -translate-y-1/2 rounded-pill border border-white/50 bg-white/25 backdrop-blur-sm" />
                    <span
                      className={cn(
                        "absolute inset-x-2 top-1/2 h-6 -translate-y-1/2 rounded-pill border",
                        GLASS_PREVIEWS[item.id],
                      )}
                    />
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                    <Icon className={cn("size-3.5", active ? "text-berry" : "text-ink-muted")} />
                    {item.label}
                  </span>
                  <span className="font-mono text-[8.5px] leading-relaxed tracking-[0.02em] text-ink-muted">
                    {item.description}
                  </span>
                  <span className="text-[10.5px] leading-snug text-ink-secondary">{item.note}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live accent rail */}
        <div className="mt-7 flex flex-wrap items-center gap-3 rounded-xl border border-line-soft bg-panel/55 p-3">
          <span className="eyebrow pl-1 text-ink-muted">Live scale</span>
          <div className="flex flex-1 items-center gap-2">
            {[
              ["--accent-berry", "bg-berry"],
              ["--accent-rose", "bg-rose"],
              ["--accent-pink", "bg-pink"],
              ["--accent-blush", "bg-blush"],
              ["--accent-milk", "bg-milk"],
              ["--accent-peach", "bg-peach"],
            ].map(([name, cls]) => (
              <div key={name} className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span
                  className={cn(
                    "h-6 w-full rounded-sm border border-black/5 shadow-[inset_0_1px_0_rgba(255,255,255,.35)] transition-colors duration-300",
                    cls,
                  )}
                />
                <span className="hidden truncate font-mono text-[8.5px] tracking-[0.02em] text-ink-muted sm:block">
                  {name.replace("--accent-", "")}
                </span>
              </div>
            ))}
          </div>
          <span className="hidden items-center gap-1.5 pr-1 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-muted xl:flex">
            <Check className="size-3 text-success" />
            AA contrast
          </span>
        </div>
      </div>
    </GlassPanel>
  );
}
