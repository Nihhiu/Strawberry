import type { ReactNode } from "react";
import { Copy, Palette, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { usePerformanceSettings } from "../../lib/performanceSettings";
import { useThemeStore, type ThemeMode } from "../../lib/theme";
import { useResolvedTheme } from "../../lib/theme-provider";
import { GlassPicker } from "../preferences/GlassPicker";
import { ThemeThumbnail } from "../preferences/AppearanceThumbnail";
import { GlassPanel } from "../ui/GlassPanel";

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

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
  const glass = useThemeStore((s) => s.glass);
  const setMode = useThemeStore((s) => s.setMode);
  const reset = useThemeStore((s) => s.reset);
  const resolved = useResolvedTheme();
  const disableBackdropBlur = usePerformanceSettings((s) => s.disableBackdropBlur);

  async function copyTokens() {
    const tokens = `:root {\n  --brand: #ff2d55;\n  --glass-mode: ${glass};\n  color-scheme: ${resolved};\n}`;
    try {
      await navigator.clipboard.writeText(tokens);
      toast.success("Tokens copied", { description: `--brand: #ff2d55 · ${glass} glass · ${resolved}` });
    } catch {
      toast.error("Clipboard unavailable", { description: tokens.replace(/\n/g, " ") });
    }
  }

  return (
    <GlassPanel variant="liquid" radius="3xl" className="overflow-hidden p-5 sm:p-7">
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -right-24 -top-28 size-72 rounded-full opacity-30",
          !disableBackdropBlur && "blur-[90px]",
        )}
        style={{
          background: disableBackdropBlur
            ? "radial-gradient(circle, var(--accent-pink), transparent 70%)"
            : "var(--accent-pink)",
        }}
      />
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -bottom-32 -left-20 size-72 rounded-full opacity-20",
          !disableBackdropBlur && "blur-[90px]",
        )}
        style={{
          background: disableBackdropBlur
            ? "radial-gradient(circle, var(--accent-berry), transparent 70%)"
            : "var(--accent-berry)",
        }}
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
              O tema Strawberry vive em variáveis CSS e é consumido pelo Tailwind v4. Troca de aparência
              e de material de vidro sem recarregar — as escolhas ficam guardadas no dispositivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              {MODES.map(({ id, label }) => {
                const active = mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMode(id)}
                    className="focus-aura flex flex-col items-center gap-2 rounded-lg py-2 transition-colors hover:bg-panel/60"
                  >
                    <ThemeThumbnail mode={id} active={active} />
                    <span
                      className={cn(
                        "text-[12px] font-medium",
                        active ? "text-ink" : "text-ink-muted",
                      )}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Glass material */}
          <div>
            <Label index="02">Glass material</Label>
            <GlassPicker />
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}
