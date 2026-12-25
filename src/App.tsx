import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { DesktopApp } from "./components/app/DesktopApp";
import { Onboarding } from "./components/onboarding/Onboarding";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Cpu,
  Keyboard,
  Monitor,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { ComponentsPreview } from "./components/showcase/ComponentsPreview";
import { Foundations } from "./components/showcase/Foundations";
import { InboxPreview } from "./components/showcase/InboxPreview";
import { ThemeCustomizer } from "./components/showcase/ThemeCustomizer";
import { BrandMark } from "./components/ui/BrandMark";
import { Button } from "./components/ui/Button";
import { Keycap } from "./components/ui/Keycap";
import { LiquidOpticsDefs } from "./components/ui/RefractiveGlass";
import { ReceiptDefs } from "./components/app/chat/ReceiptGlyph";
import { TooltipProvider } from "./components/ui/Tooltip";
import { cn } from "./lib/cn";
import { htmlLang, useProfileStore } from "./lib/profile";
import { useThemeStore, type ThemeMode } from "./lib/theme";
import { useResolvedTheme } from "./lib/theme-provider";
import { useThickCaret } from "./lib/useThickCaret";
import { useTypingGlow } from "./lib/useTypingGlow";

const QUICK_MODES: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light appearance", icon: Sun },
  { id: "dark", label: "Dark appearance", icon: Moon },
  { id: "system", label: "System appearance", icon: Monitor },
];

const NAV_LINKS = [
  { label: "Theme", href: "#theme" },
  { label: "Foundations", href: "#foundations" },
  { label: "Components", href: "#components" },
  { label: "Live preview", href: "#preview" },
];

const PRINCIPLES = [
  { icon: ShieldCheck, label: "Private by design" },
  { icon: Cpu, label: "On-device intelligence" },
  { icon: Keyboard, label: "Keyboard-first" },
];

export default function App() {
  const [designRoute, setDesignRoute] = useState(() =>
    typeof window !== "undefined" ? window.location.hash.startsWith("#/design") : false,
  );
  const onboardingCompleted = useProfileStore((s) => s.onboardingCompleted);
  const language = useProfileStore((s) => s.language);
  const resolved = useResolvedTheme();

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

  // Primeiro arranque → onboarding; depois → app real. O showcase vive em #/design.
  return (
    <TooltipProvider delayDuration={220} skipDelayDuration={140}>
      <LiquidOpticsDefs />
      <ReceiptDefs />
      {designRoute ? (
        <DesignShowcase />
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

function DesignShowcase() {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);
  const resolved = useResolvedTheme();

  return (
      <div className="relative isolate min-h-dvh overflow-x-clip bg-canvas text-ink">

      {/* Ambient Aurora bloom */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[1000px] overflow-hidden">
        <div
          className="absolute -top-52 right-[-12%] size-[680px] animate-float-slow rounded-full opacity-45 blur-[130px]"
          style={{ background: "radial-gradient(circle, var(--accent-pink), transparent 65%)" }}
        />
        <div
          className="absolute left-[-14%] top-16 size-[560px] animate-float rounded-full opacity-30 blur-[120px]"
          style={{ background: "radial-gradient(circle, var(--accent-peach), transparent 65%)" }}
        />
        <div
          className="absolute left-1/3 top-[420px] size-[420px] rounded-full opacity-20 blur-[120px] dark:opacity-30"
          style={{ background: "radial-gradient(circle, var(--accent-berry), transparent 65%)" }}
        />
      </div>

      <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="sticky top-3 z-50 pt-3">
          <div className="glass relative flex items-center justify-between gap-3 rounded-pill py-2 pl-3.5 pr-2 sm:pl-5 sm:pr-2.5">
            <a href="#top" className="focus-aura flex items-center gap-2 rounded-pill">
              <BrandMark size={28} />
              <span className="font-display text-[25px] leading-none text-[color:var(--glass-label-ink)]">strawberry</span>
            </a>

            <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="focus-aura rounded-pill px-3.5 py-2 text-[12.5px] font-medium text-[color:var(--glass-label-muted)] transition-colors hover:bg-inset/70 hover:text-[color:var(--glass-label-ink)]"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="flex items-center gap-1.5">
              <div
                className="flex items-center gap-0.5 rounded-pill border border-line-soft bg-panel/60 p-0.5"
                role="group"
                aria-label="Appearance"
              >
                {QUICK_MODES.map(({ id, label, icon: Icon }) => {
                  const active = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={active}
                      onClick={() => setMode(id)}
                      className={cn(
                        "focus-aura flex size-8 items-center justify-center rounded-pill transition-all duration-200",
                        active
                          ? "bg-panel text-berry shadow-[0_1px_4px_color-mix(in_srgb,#2b0f18_14%,transparent)]"
                          : "text-[color:var(--glass-label-muted)] hover:text-[color:var(--glass-label-ink)]",
                      )}
                    >
                      <Icon className="size-3.5" />
                    </button>
                  );
                })}
              </div>

              <a
                href="#/"
                className="focus-aura hidden h-9 items-center rounded-pill border border-line-soft bg-panel px-3.5 text-[12.5px] font-semibold text-ink shadow-[0_1px_0_var(--glass-highlight)] sm:inline-flex"
              >
                Abrir app
              </a>
              <Button
                variant="primary"
                size="sm"
                pill
                className="hidden gap-1.5 sm:inline-flex"
                onClick={() =>
                  toast.success("Strawberry is ready", {
                    description: "Tauri 2 + React 19 + Tailwind CSS 4 + Motion.",
                  })
                }
              >
                <Sparkles className="size-3.5" />
                Ask Strawberry
              </Button>
            </div>
          </div>
        </header>

        {/* Hero */}
        <main id="top">
          <section className="grid items-center gap-10 pb-6 pt-12 sm:pt-16 lg:grid-cols-[1.12fr_0.88fr] lg:gap-6 lg:pt-20">
            <motion.div
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
            >
              <div className="eyebrow flex flex-wrap items-center gap-2 text-ink-muted">
                <span className="size-1.5 rounded-full bg-berry" />
                Strawberry · Design OS
                <span className="text-ink-muted/50">/</span>
                <span className="text-berry">Penpot v1.0</span>
              </div>

              <h1 className="mt-5 font-display text-[54px] leading-[0.93] tracking-[-0.02em] text-ink sm:text-[78px] lg:text-[94px]">
                Every conversation,
                <br />
                <span className="text-gradient-aurora italic">one quiet place.</span>
              </h1>

              <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-ink-secondary sm:text-[16.5px]">
                A base do Strawberry em <strong className="font-medium text-ink">Tauri 2</strong>{" "}
                (desktop &amp; mobile), com{" "}
                <strong className="font-medium text-ink">React 19</strong>,{" "}
                <strong className="font-medium text-ink">Tailwind CSS 4</strong>,{" "}
                <strong className="font-medium text-ink">Motion</strong>,{" "}
                <strong className="font-medium text-ink">Lucide</strong> e vidro líquido. O tema nasce
                dos tokens do Penpot — claro, escuro e com cor de marca totalmente alterável.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() =>
                    toast("Strawberry Intelligence", {
                      description: "Summarise, draft and schedule only when invited — every suggestion is editable.",
                    })
                  }
                >
                  <Sparkles className="size-4" />
                  Ask Strawberry
                  <Keycap variant="ink" className="ml-1">
                    ⌘ ↵
                  </Keycap>
                </Button>
                <a
                  href="#theme"
                  className="focus-aura inline-flex h-12 items-center gap-2 rounded-button border border-line-soft bg-panel px-5 text-[14px] font-semibold text-ink shadow-[0_1px_0_var(--glass-highlight)] transition-colors hover:bg-inset"
                >
                  Open theme studio
                  <ArrowRight className="size-4" />
                </a>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2">
                {PRINCIPLES.map(({ icon: Icon, label }) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-secondary"
                  >
                    <Icon className="size-3.5 text-berry" />
                    {label}
                  </span>
                ))}
              </div>
            </motion.div>

            {/* Hero visual */}
            <motion.div
              initial={{ opacity: 0, y: 26, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.7, delay: 0.08, ease: "easeOut" }}
              className="relative mx-auto h-[360px] w-full max-w-[470px] sm:h-[420px]"
            >
              <motion.div
                animate={{ y: [0, -9, 0] }}
                transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
                className="aurora-wash grain absolute inset-x-5 bottom-10 top-5 overflow-hidden rounded-[36px] shadow-aura"
              >
                <div className="absolute -left-10 -top-12 size-48 rounded-full bg-white/40 blur-3xl" />
                <div className="absolute -bottom-16 right-0 size-56 rounded-full bg-[#ffb86b]/50 blur-3xl" />
                <div className="absolute inset-x-0 top-4 text-center font-mono text-[8px] uppercase tracking-[0.24em] text-ink-on-accent/70">
                  Every conversation, one quiet place
                </div>
                <div className="relative flex h-full flex-col items-center justify-center px-6 pt-4 text-center text-ink-on-accent">
                  <BrandMark size={98} className="drop-shadow-[0_18px_28px_rgba(122,19,48,.28)]" />
                  <div className="mt-3 font-display text-[56px] leading-none tracking-[-0.01em] sm:text-[64px]">
                    strawberry
                  </div>
                </div>
              </motion.div>

              <motion.div
                animate={{ y: [0, 7, 0] }}
                transition={{ duration: 6.5, repeat: Infinity, ease: "easeInOut", delay: 0.4 }}
                className="glass absolute -left-1 bottom-7 w-[224px] rounded-2xl p-3.5 shadow-float sm:-left-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[color:var(--glass-label-ink)]">
                    <Sparkles className="size-3.5 text-berry" />
                    Strawberry Intelligence
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[8px] font-semibold tracking-[0.1em] text-success">
                    <span className="size-1.5 rounded-full bg-success" />
                    ON
                  </span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[color:var(--glass-label-muted)]">
                  Ana approved the final files. She needs them before 17:00.
                </p>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <span className="h-1 flex-1 rounded-pill bg-success/80" />
                  <span className="h-1 flex-1 rounded-pill bg-success/45" />
                  <span className="h-1 flex-1 rounded-pill bg-ink/10" />
                </div>
              </motion.div>

              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 7.5, repeat: Infinity, ease: "easeInOut", delay: 0.8 }}
                className="glass absolute -right-1 top-14 w-[196px] rounded-2xl p-3 shadow-float sm:-right-3 sm:top-16"
              >
                <div className="flex items-center gap-2.5">
                  <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#FFE0D2,#FF9A8F)] font-mono text-[10px] font-bold text-[#4A1420]">
                    AM
                    <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-panel bg-whatsapp" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[11.5px] font-semibold text-[color:var(--glass-label-ink)]">Ana Martins</div>
                    <div className="truncate text-[9.5px] text-[color:var(--glass-label-muted)]">WhatsApp · online</div>
                  </div>
                </div>
                <div className="mt-2.5 rounded-xl rounded-bl-sm border border-line-soft bg-panel/70 px-2.5 py-1.5 text-[10px] leading-snug text-[color:var(--glass-label-muted)]">
                  Could you send the final files today?
                </div>
              </motion.div>

              <div className="absolute bottom-0 right-6 sm:right-2">
                <Button
                  variant="primary"
                  size="md"
                  pill
                  className="shadow-aura"
                  onClick={() => (window.location.hash = "#preview")}
                >
                  Meet Strawberry
                  <ArrowUpRight className="size-4" />
                </Button>
              </div>
            </motion.div>
          </section>

          {/* Theme studio */}
          <section id="theme" className="scroll-mt-28 pt-10 sm:pt-14">
            <ThemeCustomizer />
          </section>

          {/* Foundations */}
          <div className="pt-20 sm:pt-24">
            <Foundations />
          </div>

          {/* Components */}
          <div className="pt-20 sm:pt-24">
            <ComponentsPreview />
          </div>

          {/* Live inbox */}
          <div className="pt-20 sm:pt-24">
            <InboxPreview />
          </div>
        </main>

        {/* Footer */}
        <footer className="mt-20 border-t border-line pb-8 pt-10 sm:mt-24">
          <div className="grid gap-8 md:grid-cols-[1.1fr_1fr]">
            <div>
              <div className="flex items-center gap-2.5">
                <BrandMark size={34} />
                <span className="font-display text-[36px] leading-none text-ink">strawberry</span>
              </div>
              <p className="mt-3 max-w-sm font-display text-[24px] italic leading-snug text-ink-secondary">
                Every conversation, one quiet place.
              </p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {["Tauri 2", "React 19", "Tailwind CSS 4", "Motion", "Lucide", "Radix UI", "Sonner", "Liquid Glass"].map(
                  (item) => (
                    <span
                      key={item}
                      className="inline-flex h-6 items-center rounded-pill border border-line-soft bg-panel px-2.5 font-mono text-[9px] uppercase tracking-[0.08em] text-ink-secondary"
                    >
                      {item}
                    </span>
                  ),
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 text-[12.5px]">
              <div>
                <div className="eyebrow mb-3 text-ink-muted">Penpot source</div>
                <ul className="space-y-2 text-ink-secondary">
                  <li className="flex items-center gap-2">
                    <Check className="size-3.5 text-success" /> Brand OS &amp; App — v1.0
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-3.5 text-success" /> 24 boards · 2 páginas
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-3.5 text-success" /> Light + Dark semantic tokens
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-3.5 text-success" /> docs/COMPONENTS.md
                  </li>
                </ul>
              </div>
              <div>
                <div className="eyebrow mb-3 text-ink-muted">Project files</div>
                <ul className="space-y-2 text-ink-secondary">
                  <li>
                    <code className="font-mono text-[11px] text-ink">src/index.css</code> — tokens &amp; glass
                  </li>
                  <li>
                    <code className="font-mono text-[11px] text-ink">src/lib/theme.ts</code> — theme store
                  </li>
                  <li>
                    <code className="font-mono text-[11px] text-ink">src/components/ui/</code> — primitives
                  </li>
                  <li>
                    <code className="font-mono text-[11px] text-ink">docs/</code> — Penpot analysis
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
            <span>© 2026 Strawberry Labs · Warm · Clear · Brief · Human</span>
            <span>Tema atual: {resolved} · persiste no dispositivo</span>
          </div>
        </footer>
      </div>

      </div>
  );
}
