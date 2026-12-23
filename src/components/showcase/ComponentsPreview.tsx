import { useState, type ReactNode } from "react";
import {
  Archive,
  Bell,
  Check,
  Clock,
  CornerUpLeft,
  FileText,
  Inbox,
  Mic,
  Paperclip,
  Pencil,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { Button, IconButton } from "../ui/Button";
import { GlassPanel } from "../ui/GlassPanel";
import { Input } from "../ui/Input";
import { Keycap } from "../ui/Keycap";
import { Reveal } from "../ui/Reveal";
import { Switch } from "../ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/Tabs";
import { SectionHeading } from "./Foundations";

function CardTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="text-[15px] font-semibold text-ink">{children}</h3>
      {hint && (
        <span className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-ink-muted">{hint}</span>
      )}
    </div>
  );
}

function SubLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2.5 font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-ink-muted">
      {children}
    </div>
  );
}

const PLATFORMS = [
  { name: "WhatsApp", color: "bg-whatsapp" },
  { name: "Telegram", color: "bg-telegram" },
  { name: "Slack", color: "bg-slack" },
  { name: "Instagram", color: "bg-instagram" },
  { name: "Email", color: "bg-email" },
  { name: "Signal", color: "bg-signal" },
];

export function ComponentsPreview() {
  const [focusMode, setFocusMode] = useState(true);
  const [muted, setMuted] = useState(false);
  const [tab, setTab] = useState("all");

  return (
    <section id="components" className="scroll-mt-24">
      <Reveal>
        <SectionHeading
          index="03"
          eyebrow="Components"
          title={
            <>
              Quiet controls. <span className="italic text-ink-secondary">Clear intent.</span>
            </>
          }
          description="Os componentes generalizados a partir do mockup do Penpot, já construídos sobre os tokens. Cada primitivo usa os mesmos nomes semânticos, por isso herda automaticamente tema, acento e material de vidro."
        />
      </Reveal>

      <div className="mt-8 grid items-start gap-4 lg:grid-cols-12">
        {/* Buttons */}
        <Reveal className="lg:col-span-7" delay={0.03}>
          <GlassPanel variant="plain" radius="2xl" className="h-full p-5 sm:p-6">
            <CardTitle hint="one primary per view">Buttons & actions</CardTitle>

            <div className="mt-5">
              <SubLabel>Strawberry Aurora · primary</SubLabel>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="primary"
                  size="lg"
                  className="gap-2.5"
                  tooltip="Ask Strawberry"
                  onClick={() =>
                    toast.success("Strawberry Intelligence", {
                      description: "Suggestions stay labelled, editable and always yours to send.",
                    })
                  }
                >
                  <Sparkles className="size-4" />
                  Ask Strawberry
                  <Keycap variant="ink" className="ml-1">
                    ⌘ ↵
                  </Keycap>
                </Button>
                <Button variant="primary" size="md">
                  Send
                </Button>
                <Button variant="primary" size="sm">
                  New message
                </Button>
                <Button variant="primary" size="md" disabled>
                  Send
                </Button>
              </div>
            </div>

            <div className="mt-5">
              <SubLabel>Secondary · destructive · glass</SubLabel>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="secondary">Cancel</Button>
                <Button variant="destructive">
                  <Trash2 className="size-4" />
                  Delete
                </Button>
                <Button variant="ghost">Archive</Button>
                <Button variant="glass">Glass action</Button>
              </div>
            </div>

            <div className="mt-5">
              <SubLabel>Icon buttons & keycaps</SubLabel>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <IconButton variant="panel" aria-label="Search" tooltip="Search">
                    <Search />
                  </IconButton>
                  <IconButton variant="ghost" aria-label="Attach" tooltip="Attach file">
                    <Paperclip />
                  </IconButton>
                  <IconButton variant="ghost" aria-label="Voice note" tooltip="Record voice note">
                    <Mic />
                  </IconButton>
                  <IconButton variant="panel" size="sm" aria-label="Settings" tooltip="Settings">
                    <Settings />
                  </IconButton>
                </div>
                <span className="hidden h-6 w-px bg-line sm:block" />
                <div className="flex flex-wrap items-center gap-1.5">
                  <Keycap>⌘ N</Keycap>
                  <Keycap variant="soft">Enter ↵</Keycap>
                  <Keycap variant="outline">Shift</Keycap>
                  <span className="ml-1 text-[11px] text-ink-muted">key hints are real UI</span>
                </div>
              </div>
            </div>

            <p className="mt-5 border-t border-line pt-4 font-mono text-[9px] uppercase tracking-[0.1em] text-ink-muted">
              Radius 14 · height 44 · label 14/600 · icon 16 · focus 2 px offset ring
            </p>
          </GlassPanel>
        </Reveal>

        {/* Inputs & controls */}
        <Reveal className="lg:col-span-5" delay={0.06}>
          <GlassPanel variant="plain" radius="2xl" className="h-full p-5 sm:p-6">
            <CardTitle hint="measure & feedback">Inputs & controls</CardTitle>

            <div className="mt-5">
              <SubLabel>Search field · 248 px</SubLabel>
              <Input
                leading={<Search />}
                placeholder="Search people or messages…"
                trailing={<Keycap variant="soft">⌘K</Keycap>}
                aria-label="Search people or messages"
              />
            </div>

            <div className="mt-5 space-y-3">
              <SubLabel>Switches</SubLabel>
              <div className="flex items-center justify-between gap-4 rounded-lg border border-line-soft bg-inset/45 px-3.5 py-2.5">
                <div>
                  <div className="text-[12.5px] font-medium text-ink">Focus mode</div>
                  <div className="text-[10.5px] text-ink-muted">Silencia badges e sons até 18:00.</div>
                </div>
                <Switch
                  checked={focusMode}
                  onCheckedChange={setFocusMode}
                  aria-label="Focus mode"
                  tooltip="Focus mode"
                />
              </div>
              <div className="flex items-center justify-between gap-4 rounded-lg border border-line-soft bg-inset/45 px-3.5 py-2.5">
                <div>
                  <div className="text-[12.5px] font-medium text-ink">Mute notifications</div>
                  <div className="text-[10.5px] text-ink-muted">Conversa silenciada · WhatsApp</div>
                </div>
                <Switch
                  checked={muted}
                  onCheckedChange={setMuted}
                  aria-label="Mute notifications"
                  tooltip="Mute notifications"
                />
              </div>
            </div>

            <div className="mt-5">
              <SubLabel>Tabs · traditional filters</SubLabel>
              <Tabs value={tab} onValueChange={setTab}>
                <TabsList className="w-full">
                  {[
                    ["all", "All · 6"],
                    ["unread", "Unread · 3"],
                    ["scheduled", "Scheduled · 2"],
                  ].map(([value, label]) => (
                    <TabsTrigger key={value} value={value} className="flex-1 justify-center">
                      {label}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="all">
                  <div className="flex items-center gap-3 rounded-lg border border-line-soft bg-panel px-3 py-2.5">
                    <Avatar initials="AM" size="md" platformColor="var(--platform-whatsapp)" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-ink">Ana Martins</span>
                        <span className="font-mono text-[9px] text-ink-muted">09:42</span>
                      </div>
                      <p className="truncate text-[11px] text-ink-muted">Dinner on Friday? I found…</p>
                    </div>
                    <Badge variant="count">2</Badge>
                  </div>
                </TabsContent>
                <TabsContent value="unread">
                  <div className="flex items-center gap-3 rounded-lg border border-line-soft bg-panel px-3 py-2.5">
                    <Avatar initials="SL" size="md" tone="berry" platformColor="var(--platform-instagram)" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-ink">Sofia &amp; Léa</span>
                        <span className="font-mono text-[9px] text-ink-muted">08:55</span>
                      </div>
                      <p className="truncate text-[11px] text-ink-muted">Léa: playlist incoming…</p>
                    </div>
                    <Badge variant="count">3</Badge>
                  </div>
                </TabsContent>
                <TabsContent value="scheduled">
                  <div className="flex items-center gap-3 rounded-lg border border-line-soft bg-panel px-3 py-2.5">
                    <span className="flex size-9 items-center justify-center rounded-full bg-warning-bg text-warning">
                      <Clock className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold text-ink">Today, 20:00 · Ana Martins</div>
                      <p className="truncate text-[11px] text-ink-muted">Final files · v2</p>
                    </div>
                    <Badge variant="warning">Scheduled</Badge>
                  </div>
                </TabsContent>
              </Tabs>
            </div>

            <div className="mt-5">
              <SubLabel>Badges & semantic states</SubLabel>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="count">12</Badge>
                <Badge variant="berry">Catch up</Badge>
                <Badge variant="success">
                  <Check className="size-3" /> Delivered
                </Badge>
                <Badge variant="warning">Scheduled</Badge>
                <Badge variant="error">Not delivered</Badge>
                <Badge variant="info">New platform</Badge>
              </div>
            </div>
          </GlassPanel>
        </Reveal>

        {/* Messaging pieces */}
        <Reveal className="lg:col-span-7" delay={0.03}>
          <GlassPanel variant="plain" radius="2xl" className="h-full p-5 sm:p-6">
            <CardTitle hint="conversation primitives">Messaging pieces</CardTitle>

            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div className="flex flex-col gap-3">
                <SubLabel>Catch-up strip</SubLabel>
                <div className="flex items-start gap-2.5 rounded-xl border border-berry/20 bg-berry/[0.07] px-3 py-2.5">
                  <Sparkles className="mt-0.5 size-3.5 shrink-0 text-berry" />
                  <p className="flex-1 text-[11.5px] leading-relaxed text-ink-secondary">
                    <span className="font-semibold text-berry">Catch up </span>
                    Ana approved the new direction. Final brand files are due today by 17:00.
                  </p>
                  <button
                    type="button"
                    aria-label="Dismiss catch up"
                    className="focus-aura rounded-sm p-0.5 text-ink-muted hover:text-ink"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>

                <SubLabel>Reply header</SubLabel>
                <div className="relative rounded-xl rounded-bl-sm border border-white/40 bg-[linear-gradient(135deg,var(--accent-blush),var(--accent-peach))] px-3.5 py-2.5 text-ink-on-accent shadow-aura-sm">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold">
                    <CornerUpLeft className="size-3" />
                    Replying to Ana Martins
                    <X className="ml-auto size-3.5 opacity-70" />
                  </div>
                  <p className="mt-1 text-[12px] leading-snug opacity-90">
                    Could you send the final files today?
                  </p>
                </div>

                <SubLabel>Scheduled strip</SubLabel>
                <div className="rounded-xl border border-line-soft bg-inset/60 px-3.5 py-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-warning">
                    <Clock className="size-3.5" />
                    Scheduled · Today, 17:30
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">
                    Already on it — you&apos;ll have everything before 5pm.
                  </p>
                  <div className="mt-2 flex items-center gap-3 text-[10.5px]">
                    <button type="button" className="focus-aura inline-flex items-center gap-1 text-ink-secondary hover:text-ink">
                      <Pencil className="size-3" /> Edit
                    </button>
                    <button type="button" className="focus-aura inline-flex items-center gap-1 font-semibold text-berry">
                      Send now
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <SubLabel>Message bubbles</SubLabel>
                <div className="flex flex-col gap-1.5">
                  <div className="max-w-[92%] self-start rounded-[18px] rounded-bl-[6px] border border-line-soft bg-panel px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink shadow-[0_1px_0_var(--glass-highlight)]">
                    Perfect. Could you also include the dark-theme tokens and button states?
                  </div>
                  <span className="self-start pl-1 font-mono text-[8.5px] text-ink-muted">
                    10:45 · WhatsApp
                  </span>
                  <div className="message-bubble-out max-w-[92%] self-end rounded-[18px] rounded-br-[6px] px-3.5 py-2.5 text-[12.5px] leading-relaxed">
                    Already on it — you&apos;ll have everything before 5pm.
                  </div>
                  <span className="self-end pr-1 font-mono text-[8.5px] text-ink-muted">
                    Edited · 10:47 · Delivered
                  </span>
                </div>

                <SubLabel>Attachment chips</SubLabel>
                <div className="flex flex-col gap-1.5">
                  {[
                    ["Brand_handoff_v4.pdf", "PDF · 8.4 MB"],
                    ["Berry_tokens.fig", "Figma · 2.1 MB"],
                  ].map(([name, meta]) => (
                    <div
                      key={name}
                      className="flex items-center gap-2.5 rounded-lg border border-line-soft bg-panel px-2.5 py-2"
                    >
                      <span className="flex size-7 items-center justify-center rounded-sm bg-inset text-ink-secondary">
                        <FileText className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium text-ink">{name}</div>
                        <div className="font-mono text-[8.5px] text-ink-muted">{meta}</div>
                      </div>
                      <X className="size-3.5 text-ink-muted" />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <span className="flex items-center gap-1.5 text-[10.5px] text-ink-muted">
                <span className="font-mono text-ink-secondary">Enter ↵</span> to send
                <span className="mx-1 opacity-40">·</span>
                <Keycap variant="soft" className="h-5 px-1 text-[8.5px]">
                  Shift
                </Keycap>
                <Keycap variant="soft" className="h-5 px-1 text-[8.5px]">
                  Enter
                </Keycap>
                new line
              </span>
              <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-ink-muted">
                bubbles r18 · grouped 4 px gap · one meta per group
              </span>
            </div>
          </GlassPanel>
        </Reveal>

        {/* Identity & feedback */}
        <Reveal className="lg:col-span-5" delay={0.06}>
          <GlassPanel variant="plain" radius="2xl" className="h-full p-5 sm:p-6">
            <CardTitle hint="people, places, feedback">Identity & feedback</CardTitle>

            <div className="mt-5">
              <SubLabel>Avatars & platform dots</SubLabel>
              <div className="flex flex-wrap items-end gap-4">
                <Avatar initials="AM" size="2xl" platformColor="var(--platform-whatsapp)" />
                <Avatar initials="MS" size="xl" tone="berry" />
                <Avatar initials="SL" size="lg" tone="mint" online />
                <Avatar initials="DT" size="md" tone="plum" />
                <Avatar initials="TC" size="sm" tone="sky" />
              </div>
              <div className="mt-4 flex flex-wrap gap-x-3 gap-y-2">
                {PLATFORMS.map((platform) => (
                  <span
                    key={platform.name}
                    className="inline-flex items-center gap-1.5 text-[10.5px] text-ink-secondary"
                  >
                    <span className={cn("size-2 rounded-full", platform.color)} />
                    {platform.name}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-5">
              <SubLabel>Account card · inside dark sidebar</SubLabel>
              <div className="rounded-xl bg-sidebar p-3">
                <div className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.05] p-2.5">
                  <Avatar initials="MS" size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-sidebar-ink">Marina Silva</div>
                    <div className="truncate text-[10px] text-sidebar-ink-muted">
                      Personal · 4 accounts linked
                    </div>
                  </div>
                  <IconButton variant="inverse" size="sm" aria-label="Settings">
                    <Settings />
                  </IconButton>
                </div>
                <div className="mt-2 flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.04] p-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 items-center justify-center rounded-full bg-white/[0.07] text-[#FFB4A8]">
                      <Sparkles className="size-4" />
                    </span>
                    <div>
                      <div className="text-[11.5px] font-semibold text-sidebar-ink">
                        Strawberry Intelligence
                      </div>
                      <div className="text-[10px] text-sidebar-ink-muted">On · suggestions only</div>
                    </div>
                  </div>
                  <span className="size-2 rounded-full bg-success shadow-[0_0_10px_var(--semantic-success)]" />
                </div>
              </div>
            </div>

            <div className="mt-5">
              <SubLabel>Sidebar nav item</SubLabel>
              <div className="inline-flex flex-col gap-1 rounded-xl bg-sidebar p-2">
                {[
                  { icon: Inbox, label: "Inbox", count: "12", active: true },
                  { icon: Star, label: "Priority", count: "3" },
                  { icon: Clock, label: "Scheduled", count: "6" },
                  { icon: Archive, label: "Archive" },
                ].map(({ icon: Icon, label, count, active }) => (
                  <div
                    key={label}
                    className={cn(
                      "flex h-9 w-52 items-center gap-2.5 rounded-sm px-3 text-[12.5px]",
                      active
                        ? "bg-sidebar-raised font-semibold text-sidebar-ink"
                        : "font-medium text-sidebar-ink-secondary",
                    )}
                  >
                    <Icon className="size-4" />
                    <span className="flex-1">{label}</span>
                    {count && (
                      <span
                        className={cn(
                          "inline-flex h-5 min-w-5 items-center justify-center rounded-pill px-1.5 font-mono text-[9px] font-semibold",
                          active
                            ? "aurora text-ink-on-accent shadow-aura-sm"
                            : "text-sidebar-ink-muted",
                        )}
                      >
                        {count}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-line pt-4">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  toast("New message scheduled", {
                    description: "Today, 20:00 · Ana Martins — Final files · v2",
                  })
                }
              >
                <Bell className="size-3.5" />
                Trigger toast
              </Button>
              <div className="flex items-center gap-2 rounded-pill border border-line-soft bg-inset/60 px-3 py-1.5">
                <span className="flex items-center gap-1">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="size-1.5 animate-typing rounded-full bg-ink-secondary"
                      style={{ animationDelay: `${i * 0.16}s` }}
                    />
                  ))}
                </span>
                <span className="text-[10.5px] text-ink-muted">Ana is typing…</span>
              </div>
            </div>
          </GlassPanel>
        </Reveal>
      </div>
    </section>
  );
}
