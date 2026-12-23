import {
  BookOpen,
  Brain,
  Droplets,
  Eclipse,
  Eye,
  Image as ImageIcon,
  Layers,
  Palette,
  Rainbow,
  Snowflake,
  Sparkles,
  Workflow,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useResolvedTheme } from "../../lib/theme-provider";
import { GlassPanel } from "../ui/GlassPanel";
import { LIQUID_GLASS_STANDARD, RefractiveButton } from "../ui/RefractiveGlass";
import { Reveal } from "../ui/Reveal";
import { DotWaveBackdrop } from "./DotWaveBackdrop";

const LIGHT_SURFACES = [
  { token: "surface/canvas", value: "#FBF7F4", cls: "bg-canvas", note: "Fundo da conversa" },
  { token: "surface/panel", value: "#FFFFFF", cls: "bg-panel", note: "Bolhas, cards, composer" },
  { token: "surface/inset", value: "#F2EBE6", cls: "bg-inset", note: "Chips, trilho, divisores" },
  { token: "surface/sidebar", value: "#1A1418", cls: "bg-sidebar", note: "Sidebar sempre escura" },
  { token: "text/primary", value: "#1C1518", cls: "bg-ink", note: "Títulos, mensagens" },
  { token: "text/secondary", value: "#756B70", cls: "bg-ink-secondary", note: "Corpo secundário" },
  { token: "border/subtle", value: "#EFE5DF", cls: "bg-line", note: "Bolhas e divisores" },
  { token: "border/soft", value: "#E8DCD6", cls: "bg-line-soft", note: "Inputs e composer" },
];

const DARK_SURFACES = [
  { token: "surface/canvas", value: "#171214", cls: "bg-canvas", note: "Fundo da conversa" },
  { token: "surface/panel", value: "#231B20", cls: "bg-panel", note: "Bolhas, cards, composer" },
  { token: "surface/inset", value: "#191317", cls: "bg-inset", note: "Chips, trilho, divisores" },
  { token: "surface/sidebar", value: "#110C0F", cls: "bg-sidebar", note: "Sidebar" },
  { token: "text/primary", value: "#FBF7F4", cls: "bg-ink", note: "Títulos, mensagens" },
  { token: "text/secondary", value: "#C9BFC3", cls: "bg-ink-secondary", note: "Corpo secundário" },
  { token: "border/subtle", value: "#352930", cls: "bg-line", note: "Bolhas e divisores" },
  { token: "border/soft", value: "#3A2E33", cls: "bg-line-soft", note: "Inputs e composer" },
];

const BRAND = [
  { token: "accent/berry", label: "Berry", cls: "bg-berry" },
  { token: "accent/rose", label: "Rose", cls: "bg-rose" },
  { token: "accent/pink", label: "Pink", cls: "bg-pink" },
  { token: "accent/blush", label: "Blush", cls: "bg-blush" },
  { token: "accent/milk", label: "Milk", cls: "bg-milk" },
  { token: "accent/peach", label: "Peach", cls: "bg-peach" },
  { token: "avatar/coral", label: "Coral", cls: "bg-coral" },
  { token: "ink/plum", label: "Plum", cls: "bg-plum" },
  { token: "ink/deep", label: "Deep", cls: "bg-deep" },
];

const RADII = [
  { label: "6", cls: "rounded-xs" },
  { label: "10", cls: "rounded-sm" },
  { label: "12", cls: "rounded-md" },
  { label: "14", cls: "rounded-button" },
  { label: "16", cls: "rounded-lg" },
  { label: "18", cls: "rounded-xl" },
  { label: "22", cls: "rounded-2xl" },
  { label: "999", cls: "rounded-pill" },
];

const MATERIALS = [
  {
    id: "frost",
    name: "Frosted",
    icon: Snowflake,
    cls: "glass-frost",
    note: "Blur 24 px · saturação 165%",
    tag: "Clássico",
  },
  {
    id: "mica",
    name: "Mica",
    icon: Layers,
    cls: "glass-mica",
    note: "Blur 38 px · tinta densa",
    tag: "Denso",
  },
  {
    id: "liquid",
    name: "Liquid",
    icon: Droplets,
    cls: "glass-liquid",
    note: "Blur 7 px · Standard",
    tag: "Standard",
  },
  {
    id: "clear",
    name: "Clear",
    icon: Eye,
    cls: "glass-clear",
    note: "Blur 2 px · rim nítido",
    tag: "Ótico",
  },
  {
    id: "tinted",
    name: "Tinted",
    icon: Palette,
    cls: "glass-tinted",
    note: "Blur 20 px · cor da marca",
    tag: "Acento",
  },
  {
    id: "smoked",
    name: "Smoked",
    icon: Eclipse,
    cls: "glass-smoked",
    note: "Blur 32 px · overlay escuro",
    tag: "Overlay",
  },
  {
    id: "prism",
    name: "Prism",
    icon: Rainbow,
    cls: "glass-prism",
    note: "Blur 16 px · sheen iridescente",
    tag: "Iridescente",
  },
] as const;

const REFRACTION_MODES = [
  { id: "standard", label: "Standard" },
  { id: "polar", label: "Polar" },
  { id: "prominent", label: "Prominent" },
] as const;

type RefractionMode = (typeof REFRACTION_MODES)[number]["id"];

const REFRACTION_ITEMS = [
  { id: "skills", label: "Skills", icon: Brain },
  { id: "lessons", label: "Lessons", icon: BookOpen },
  { id: "images", label: "Images", icon: ImageIcon },
  { id: "workflows", label: "Workflows", icon: Workflow },
] as const;

export function SectionHeading({
  index,
  eyebrow,
  title,
  description,
  id,
}: {
  index?: string;
  eyebrow: string;
  title: ReactNode;
  description?: string;
  id?: string;
}) {
  return (
    <div id={id} className="scroll-mt-28">
      <div className="eyebrow flex items-center gap-2 text-berry">
        {index && <span className="text-ink-muted">{index}</span>}
        {index && <span className="h-px w-5 bg-berry/50" />}
        {eyebrow}
      </div>
      <h2 className="mt-3 max-w-3xl font-display text-[40px] leading-[1.02] tracking-[-0.01em] text-ink sm:text-[52px]">
        {title}
      </h2>
      {description && (
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-ink-secondary">{description}</p>
      )}
    </div>
  );
}

export function Foundations() {
  const resolved = useResolvedTheme();
  const surfaces = resolved === "light" ? LIGHT_SURFACES : DARK_SURFACES;
  const [refractionMode, setRefractionMode] = useState<RefractionMode>("standard");

  return (
    <section id="foundations" className="scroll-mt-24">
      <Reveal>
        <SectionHeading
          index="02"
          eyebrow="Foundations"
          title={
            <>
              Warm by default. <span className="italic text-ink-secondary">Night-ready.</span>
            </>
          }
          description="Os papéis semânticos do Penpot vivem em tokens CSS: mudam de valor entre Light e Dark, mas mantêm o mesmo nome. A escala de marca deriva de --brand, por isso qualquer acento escolhido no Theme Studio propaga-se a botões, glows, badges e texto."
        />
      </Reveal>

      <div className="mt-8 grid gap-4 lg:grid-cols-12">
        {/* Semantic surfaces */}
        <Reveal className="lg:col-span-5" delay={0.04}>
          <GlassPanel variant="plain" radius="2xl" className="h-full p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-semibold text-ink">Cor — papéis semânticos</h3>
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
                {resolved} theme
              </span>
            </div>
            <div className="mt-4 grid gap-1 sm:grid-cols-2 sm:gap-x-4">
              {surfaces.map((item) => (
                <div
                  key={item.token}
                  className="flex items-center gap-3 rounded-sm px-1 py-1.5 transition-colors hover:bg-inset/60"
                >
                  <span
                    className={cn(
                      "size-7 shrink-0 rounded-sm border border-black/10 shadow-[inset_0_1px_0_rgba(255,255,255,.18)]",
                      item.cls,
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-[10px] text-ink">{item.token}</div>
                    <div className="truncate text-[10.5px] text-ink-muted">{item.note}</div>
                  </div>
                  <span className="hidden shrink-0 font-mono text-[9.5px] text-ink-muted sm:block">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <span className="eyebrow text-ink-muted">Semantic</span>
              {[
                ["Success", "bg-success-bg text-success"],
                ["Warning", "bg-warning-bg text-warning"],
                ["Error", "bg-error-bg text-error"],
                ["Info", "bg-info-bg text-info"],
              ].map(([label, cls]) => (
                <span
                  key={label}
                  className={cn(
                    "inline-flex h-6 items-center rounded-pill px-2.5 font-mono text-[9.5px] font-semibold",
                    cls,
                  )}
                >
                  {label}
                </span>
              ))}
            </div>
          </GlassPanel>
        </Reveal>

        {/* Brand spectrum */}
        <Reveal className="lg:col-span-7" delay={0.08}>
          <GlassPanel variant="plain" radius="2xl" className="flex h-full flex-col p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-semibold text-ink">Marca — acentos & gradientes</h3>
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
                derived from --brand
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-9">
              {BRAND.map((item) => (
                <div key={item.token} className="group flex flex-col gap-1.5">
                  <span
                    className={cn(
                      "h-14 w-full rounded-md border border-black/5 shadow-[inset_0_1px_0_rgba(255,255,255,.35)] transition-transform duration-200 group-hover:-translate-y-0.5",
                      item.cls,
                    )}
                  />
                  <span className="truncate text-[10.5px] font-medium text-ink">{item.label}</span>
                  <span className="truncate font-mono text-[8px] text-ink-muted">{item.token}</span>
                </div>
              ))}
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-line">
              <div className="flex h-11 items-center justify-between gap-3 bg-white px-4 text-ink-on-accent">
                <span className="font-mono text-[9px] uppercase tracking-[0.12em]">Aurora / 9 stops</span>
                <span className="font-mono text-[9px] uppercase tracking-[0.1em] opacity-70">
                  #FF2D55 → #FFF2EF → #FFE3DA
                </span>
              </div>
              <div className="flex h-9">
                {[15, 12, 9, 8, 7, 6, 10, 20, 13].map((weight, index) => (
                  <span
                    key={index}
                    className="h-full"
                    style={{
                      flexGrow: weight,
                      backgroundImage: `linear-gradient(180deg, var(--aurora-${index + 1}), var(--aurora-${index + 1}))`,
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-xl border border-line-soft bg-inset/50 p-3.5">
                <div className="eyebrow text-ink-muted">Typography</div>
                <div className="mt-2 font-display text-[30px] leading-none text-ink">
                  Quietly intelligent.
                </div>
                <div className="mt-1 font-display text-[30px] italic leading-none text-berry">
                  Unmistakably human.
                </div>
                <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-display text-[13px] text-ink-muted">Instrument Serif</span>
                  <span className="text-[12.5px] font-medium text-ink">Geist</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                    Geist Mono
                  </span>
                </div>
              </div>
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-line-soft bg-inset/50 p-3.5">
                <div>
                  <div className="eyebrow text-ink-muted">Type scale</div>
                  <div className="mt-2 space-y-1.5">
                    {[
                      ["Display", "64 / 1.05", "font-display text-[25px] leading-none"],
                      ["Heading", "28 / 1.25", "text-[21px] font-semibold leading-tight tracking-[-0.02em]"],
                      ["Body", "15 / 1.55", "text-[15px] leading-[1.55]"],
                      ["Label", "10.5 / 1.35", "font-mono text-[10.5px] uppercase tracking-[0.08em]"],
                    ].map(([name, spec, cls]) => (
                      <div key={name} className="flex items-baseline justify-between gap-3">
                        <span className={cn("text-ink", cls)}>{name}</span>
                        <span className="font-mono text-[8.5px] text-ink-muted">{spec}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-ink-muted">
                  Instrument Serif para voz de marca; Geist para UI; Geist Mono para labels, atalhos e
                  tokens.
                </p>
              </div>
            </div>
          </GlassPanel>
        </Reveal>
      </div>

      {/* Radii */}
      <Reveal className="mt-4" delay={0.05}>
        <GlassPanel variant="plain" radius="2xl" className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="eyebrow text-ink-muted">Raio, espaçamento & ritmo</div>
              <h3 className="mt-1.5 text-[15px] font-semibold text-ink">Soft shapes, clear intent.</h3>
              <p className="mt-1 max-w-lg text-[12.5px] leading-relaxed text-ink-secondary">
                Base 4 px, ritmo 8 px, gap de mensagens agrupadas 4 px. Bolhas r18, composer r22, botões r14.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2.5">
              {RADII.map((item) => (
                <div key={item.label} className="flex flex-col items-center gap-1.5">
                  <div
                    className={cn(
                      "flex size-14 items-center justify-center border border-line-soft bg-inset font-mono text-[10px] text-ink-secondary",
                      item.cls,
                    )}
                  >
                    {item.label}
                  </div>
                  <span className="font-mono text-[8.5px] text-ink-muted">rounded</span>
                </div>
              ))}
            </div>
          </div>
        </GlassPanel>
      </Reveal>

      {/* Glass lab */}
      <Reveal className="mt-4" delay={0.05}>
        <div className="overflow-hidden rounded-3xl border border-line bg-panel shadow-card">
          <div className="flex flex-col gap-3 border-b border-line/70 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7">
            <div>
              <div className="eyebrow text-berry">Glass lab</div>
              <h3 className="mt-2 font-display text-[36px] leading-none text-ink sm:text-[42px]">
                Transparency, in seven materials.
              </h3>
            </div>
            <p className="max-w-lg text-[12.5px] leading-relaxed text-ink-secondary">
              <code className="font-mono text-[11px]">backdrop-filter</code> só faz blur e tint. O material{" "}
              <strong className="font-semibold text-ink">Liquid</strong> usa o preset{" "}
              <strong className="font-semibold text-ink">Standard</strong> em toda a plataforma: o mesmo mapa
              de deslocamento SVG (displacement 124, aberração 4,2, blur 7 px, saturação 175%) aplica-se ao
              header, cards, painéis e botões transparentes — os quatro botões abaixo mostram essa distorção real.
            </p>
          </div>

          <div className="relative isolate">
            <DotWaveBackdrop />
            <div className="relative p-4 sm:p-7">
              {/* Seven CSS materials + note tile over crisp artwork */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {MATERIALS.map((item) => (
                  <div
                    key={item.id}
                    className={cn("relative rounded-2xl p-4", item.cls)}
                    style={
                      item.id === "clear" || item.id === "liquid" ? { color: "#fbf7f4" } : undefined
                    }
                  >
                    <div className="flex items-center gap-2">
                      <item.icon className="size-4" />
                      <span className="text-[13px] font-semibold">{item.name}</span>
                    </div>
                    <p className="mt-1.5 font-mono text-[8.5px] uppercase tracking-[0.08em] opacity-65">
                      {item.note}
                    </p>
                    <div className="mt-4 space-y-1.5">
                      <div
                        className="h-2 w-4/5 rounded-pill"
                        style={{ background: "color-mix(in srgb, currentColor 24%, transparent)" }}
                      />
                      <div
                        className="h-2 w-3/5 rounded-pill"
                        style={{ background: "color-mix(in srgb, currentColor 14%, transparent)" }}
                      />
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span
                        className="rounded-pill border px-2.5 py-1 text-[10px] font-medium"
                        style={{
                          borderColor: "color-mix(in srgb, currentColor 36%, transparent)",
                          background: "color-mix(in srgb, currentColor 14%, transparent)",
                        }}
                      >
                        {item.tag}
                      </span>
                      <span className="truncate font-mono text-[8px] uppercase tracking-[0.08em] opacity-55">
                        .{item.cls}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="flex flex-col justify-between rounded-2xl border border-dashed border-white/25 bg-white/[0.04] p-4 text-white">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-white/85" />
                    <span className="text-[13px] font-semibold">Refraction lab</span>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-white/65">
                    O componente{" "}
                    <span className="font-mono text-[10px] text-white/80">@nkzw/liquid-glass</span> desloca
                    o fundo nas bordas, com blur e aberração cromática — não é só transparência.
                  </p>
                  <span className="mt-3 font-mono text-[8.5px] uppercase tracking-[0.1em] text-white/55">
                    ↓ edge lens · real distortion
                  </span>
                </div>
              </div>

              {/* Real refractory buttons */}
              <div className="mt-7 border-t border-white/15 pt-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                  <div className="max-w-2xl rounded-2xl border border-white/10 bg-[#0b0714]/45 p-4 backdrop-blur-md">
                    <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-white/70">
                      Refraction lab · Standard = Liquid default
                    </div>
                    <h4 className="mt-2 font-display text-[30px] leading-none text-white sm:text-[36px]">
                      Liquid, with <span className="italic text-white/80">real distortion.</span>
                    </h4>
                    <p className="mt-2 max-w-xl text-[12px] leading-relaxed text-white/75">
                      Repara nas ondas pontilhadas por trás dos botões: as bordas dobram o fundo,
                      ampliam-no ligeiramente e separam as cores. Muda o modo para comparar a lente.
                    </p>
                  </div>

                  <div
                    className="inline-flex w-fit items-center gap-1 rounded-pill border border-white/15 bg-black/35 p-1 backdrop-blur-md"
                    role="group"
                    aria-label="Refraction mode"
                  >
                    {REFRACTION_MODES.map((item) => {
                      const active = refractionMode === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setRefractionMode(item.id)}
                          className={cn(
                            "focus-aura rounded-pill px-3 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.1em] transition-colors",
                            active
                              ? "bg-white text-[#1a1420]"
                              : "text-white/65 hover:text-white",
                          )}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mx-auto mt-7 grid max-w-2xl grid-cols-1 justify-items-center gap-4 sm:grid-cols-2">
                  {REFRACTION_ITEMS.map((item) => (
                    <RefractiveButton
                      key={item.id}
                      mode={refractionMode}
                      padding="22px 28px"
                      displacementScale={
                        refractionMode === "prominent"
                          ? 148
                          : refractionMode === "polar"
                            ? 136
                            : LIQUID_GLASS_STANDARD.displacementScale
                      }
                      blurAmount={
                        refractionMode === "prominent"
                          ? 0.18
                          : refractionMode === "polar"
                            ? 0.14
                            : LIQUID_GLASS_STANDARD.blurAmount
                      }
                      saturation={LIQUID_GLASS_STANDARD.saturation}
                      aberrationIntensity={LIQUID_GLASS_STANDARD.aberrationIntensity}
                      onClick={() =>
                        toast(item.label, {
                          description: `Refraction mode: ${refractionMode} · @nkzw/liquid-glass`,
                        })
                      }
                    >
                      <span className="flex min-w-[154px] items-center justify-center gap-3 text-[17px] font-medium leading-none text-white sm:min-w-[184px] sm:text-[18px]">
                        <item.icon className="size-5" strokeWidth={1.9} />
                        {item.label}
                      </span>
                    </RefractiveButton>
                  ))}
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-2 font-mono text-[8.5px] uppercase tracking-[0.1em] text-white/55">
                  <span>@nkzw/liquid-glass · {refractionMode} mode</span>
                  <span>displacement + blur + chromatic aberration · Chromium</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
