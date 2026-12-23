import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertDialog, Dialog } from "radix-ui";
import {
  BookOpen,
  Check,
  Download,
  Monitor,
  Moon,
  Plug,
  Puzzle,
  RefreshCw,
  Sun,
  SunMoon,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { BridgeAdapter } from "../../lib/extensions/bridge";
import { validateManifest, type InstalledExtension } from "../../lib/extensions/manifest";
import { useAppStore } from "../../lib/store";
import { ACCENTS, useThemeStore, type ThemeMode } from "../../lib/theme";
import { useResolvedTheme } from "../../lib/theme-provider";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { BrandMark } from "../ui/BrandMark";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Switch } from "../ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/Tabs";

const AUTH_LABEL: Record<string, string> = {
  logged_in: "Conta ligada",
  waiting_qr: "À espera de leitura do QR…",
  logged_out: "Sem sessão — faz login",
  error: "Erro de login",
};

const AURORA_DISC =
  "linear-gradient(135deg, var(--aurora-1) 0%, var(--aurora-3) 42%, var(--aurora-8) 78%, var(--aurora-5) 100%)";

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/**
 * Secção genérica de login (Bridge v1.1): orientada só pelo `auth.type` do
 * manifesto — a mesma UI serve WhatsApp (QR), Signal (QR) e Meta (cookies).
 * Bridge a correr ≠ conta ligada: aqui tratamos da conta. Só faz polling
 * quando a extensão está ativa (evita pedidos em loop a bridges desligadas).
 */
function ExtensionLogin({ ext }: { ext: InstalledExtension }) {
  const auth = useAppStore((s) => s.authByExtension[ext.manifest.id]);
  const refreshExtensionAuth = useAppStore((s) => s.refreshExtensionAuth);
  const submitExtensionCookie = useAppStore((s) => s.submitExtensionCookie);
  const logoutExtension = useAppStore((s) => s.logoutExtension);
  const [qr, setQr] = useState<string | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [cookie, setCookie] = useState("");
  const [busy, setBusy] = useState(false);
  const isQr = ext.manifest.auth.type === "qr";
  const isCookies = ext.manifest.auth.type === "cookies";
  // Só faz polling quando a extensão está ativa E ligada — evita pedidos em
  // loop a bridges desligadas; o fluxo de login continua visível no cartão.
  const polling = ext.enabled && ext.connected;

  useEffect(() => {
    if (!polling || (!isQr && !isCookies) || auth?.state === "logged_in") return;
    let alive = true;
    const tick = async () => {
      const status = await refreshExtensionAuth(ext.manifest.id);
      if (!alive || !isQr || status?.state === "logged_in") return;
      const adapter = new BridgeAdapter(ext.manifest.id, ext.endpoint, ext.manifest.capabilities);
      const value = await adapter.getAuthQr();
      if (alive) setQr(value);
    };
    void tick();
    const timer = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [polling, ext.manifest.id, ext.endpoint, ext.manifest.capabilities, isQr, isCookies, auth?.state, refreshExtensionAuth]);

  // Bridges devolvem o QR como imagem (data URL) OU como texto URI
  // (ex.: sgnl://…). A app renderiza a imagem a partir do texto — qualquer
  // autor de extensão beneficia, sem depender de libs na bridge.
  useEffect(() => {
    if (!qr || qr.startsWith("data:")) {
      setQrImage(null);
      return;
    }
    let alive = true;
    QRCode.toDataURL(qr, { width: 360, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => {
        if (alive) setQrImage(url);
      })
      .catch(() => {
        if (alive) setQrImage(null);
      });
    return () => {
      alive = false;
    };
  }, [qr]);

  if (!isQr && !isCookies) return null;
  const loggedIn = auth?.state === "logged_in";
  const qrImgSrc = qr?.startsWith("data:") ? qr : qrImage;

  return (
    <div className="mt-3 rounded-[14px] border border-line-soft bg-inset/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11.5px] font-semibold text-ink-secondary">Conta {ext.manifest.platform.name}</p>
        <Badge variant={loggedIn ? "success" : "soft"}>
          {auth ? AUTH_LABEL[auth.state] ?? auth.state : "Por verificar"}
        </Badge>
      </div>
      {auth?.detail && !loggedIn && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">{auth.detail}</p>
      )}
      {isQr && !loggedIn && (
        <div className="mt-2">
          {qrImgSrc ? (
            <div>
              <img src={qrImgSrc} alt="Código QR de login" className="size-44 rounded-xl bg-white p-2" />
              {qr && !qr.startsWith("data:") && (
                <p className="mt-1 max-w-64 truncate font-mono text-[9px] text-ink-muted" title={qr}>
                  {qr}
                </p>
              )}
            </div>
          ) : qr ? (
            <p className="max-h-24 overflow-auto break-all rounded-lg bg-panel px-2.5 py-2 font-mono text-[10px] leading-relaxed text-ink-secondary">
              {qr}
            </p>
          ) : (
            <p className="text-[11px] text-ink-muted">
              QR ainda não disponível — liga a bridge e aguarda alguns segundos.
            </p>
          )}
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-muted">
            No telemóvel, abre a app da plataforma e lê este código em “dispositivos ligados” / “ligar dispositivo”.
          </p>
        </div>
      )}
      {isCookies && !loggedIn && (
        <div className="mt-2 space-y-1.5">
          <Input
            type="password"
            inputSize="sm"
            value={cookie}
            onChange={(e) => setCookie(e.currentTarget.value)}
            placeholder="sessionid=…; csrftoken=…"
            aria-label={`Cookie de sessão de ${ext.manifest.name}`}
            className="font-mono text-[11px]"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !cookie.trim()}
            onClick={() => {
              setBusy(true);
              void submitExtensionCookie(ext.manifest.id, cookie)
                .then(() => {
                  setCookie("");
                  toast.success("Cookie importado", {
                    description: `${ext.manifest.name} vai verificar a sessão.`,
                  });
                })
                .catch(() =>
                  toast.error("Falha ao importar cookie", {
                    description: "A bridge não respondeu — está a correr?",
                  }),
                )
                .finally(() => setBusy(false));
            }}
          >
            Importar cookie
          </Button>
          <p className="text-[10.5px] leading-relaxed text-ink-muted">
            O cookie é enviado só para a bridge local (127.0.0.1) e guardado na pasta de sessão dela — nunca fica nesta app.
          </p>
        </div>
      )}
      {loggedIn && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 text-error"
          onClick={() => void logoutExtension(ext.manifest.id).then(() => toast("Sessão terminada"))}
        >
          Terminar sessão
        </Button>
      )}
    </div>
  );
}

const THEME_MODES: { id: ThemeMode; label: string; note: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light", note: "Warm canvas, white panels", icon: Sun },
  { id: "dark", label: "Dark", note: "Deep plum, soft berry glow", icon: Moon },
  { id: "system", label: "System", note: "Follows this device", icon: Monitor },
];

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
      {children}
    </p>
  );
}

/** Appearance tab: real controls wired to the persisted theme store. */
function AppearanceSection() {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);
  const accent = useThemeStore((s) => s.accent);
  const setAccent = useThemeStore((s) => s.setAccent);
  const resetAppearance = useThemeStore((s) => s.reset);
  const resolved = useResolvedTheme();
  const accentLabel = ACCENTS.find((item) => item.id === accent)?.label ?? "Custom";

  return (
    <div className="space-y-6">
      <section>
        <SectionLabel>Theme</SectionLabel>
        <h3 className="mt-1.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">Appearance</h3>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
          Applies instantly across Strawberry and stays saved on this device.
        </p>
        <div role="group" aria-label="Theme mode" className="mt-4 grid grid-cols-3 gap-2.5">
          {THEME_MODES.map(({ id, label, note, icon: Icon }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(id)}
                className={cn(
                  "focus-aura relative flex min-w-0 flex-col items-start gap-2.5 rounded-[16px] border p-3 text-left transition-all duration-150",
                  active
                    ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_26%,transparent),0_8px_20px_color-mix(in_srgb,var(--accent-berry)_10%,transparent)]"
                    : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
                )}
              >
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-[10px] transition-colors",
                    active
                      ? "bg-berry text-white shadow-aura-sm"
                      : "border border-line bg-inset text-ink-secondary",
                  )}
                >
                  <Icon className="size-4" strokeWidth={2} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                    {label}
                    {active && <Check className="size-3.5 text-berry" strokeWidth={2.4} aria-hidden />}
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-snug text-ink-muted">{note}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted" aria-live="polite">
          <span className="size-1.5 rounded-full bg-success" aria-hidden />
          Currently showing
          <span className="font-semibold text-ink-secondary">{resolved === "dark" ? "Dark" : "Light"}</span>
          {mode === "system" && <span>· following system</span>}
        </p>
      </section>

      <section className="border-t border-line pt-5">
        <SectionLabel>Accent</SectionLabel>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-[12.5px] font-semibold text-ink">Strawberry Aurora</p>
          <span className="font-mono text-[10px] text-ink-muted">{accentLabel}</span>
        </div>
        <div role="group" aria-label="Accent color" className="mt-3 flex flex-wrap items-center gap-2.5">
          {ACCENTS.map((item) => {
            const active = accent === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={`${item.label} — ${item.note}`}
                aria-label={`${item.label} accent`}
                aria-pressed={active}
                onClick={() => setAccent(item.id)}
                className={cn(
                  "focus-aura relative inline-flex size-8 items-center justify-center rounded-full transition-transform duration-150 hover:scale-105",
                  active && "ring-2 ring-ink/70 ring-offset-2 ring-offset-panel",
                )}
                style={{
                  background: `linear-gradient(135deg, ${item.hex}, color-mix(in srgb, ${item.hex} 55%, white))`,
                }}
              >
                {active && (
                  <Check
                    className="size-3.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
                    strokeWidth={2.6}
                    aria-hidden
                  />
                )}
              </button>
            );
          })}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-4 gap-1.5 text-ink-muted"
          onClick={() => {
            resetAppearance();
            toast("Aparência reposta", { description: "Strawberry, Light/System e vidro Liquid." });
          }}
        >
          <RefreshCw className="size-3.5" aria-hidden />
          Reset appearance
        </Button>
      </section>

      <section className="rounded-[18px] border border-line-soft bg-inset/60 p-4">
        <div className="flex items-start gap-3">
          <BrandMark size={30} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">The Strawberry identity</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-secondary">
              Warm, clear, brief, human. Strawberry Aurora drives the accent and every primary action,
              while the sidebar stays deep plum in both themes — by design.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Settings dialog (Radix Dialog): Extensions + Appearance. Replaces the old
 * right slide-over drawer; abre pela engrenagem do cartão de conta na sidebar.
 * Extensões continuam a ser o separador por defeito.
 */
export function SettingsDialog() {
  const open = useAppStore((s) => s.extensionsOpen);
  const setOpen = useAppStore((s) => s.setExtensionsOpen);
  const extensions = useAppStore((s) => s.extensions);
  const installExtension = useAppStore((s) => s.installExtension);
  const removeExtension = useAppStore((s) => s.removeExtension);
  const setExtensionEnabled = useAppStore((s) => s.setExtensionEnabled);
  const setExtensionEndpoint = useAppStore((s) => s.setExtensionEndpoint);
  const connectExtension = useAppStore((s) => s.connectExtension);
  const disconnectExtension = useAppStore((s) => s.disconnectExtension);
  const connectingByExtension = useAppStore((s) => s.connectingByExtension);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const referenceRef = useRef<HTMLElement>(null);
  const importTriggerRef = useRef<HTMLElement | null>(null);
  const [tab, setTab] = useState("extensions");
  const [pending, setPending] = useState<InstalledExtension | null>(null);
  const [pendingRemove, setPendingRemove] = useState<InstalledExtension | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const wasOpenRef = useRef(false);
  // Elemento a focar quando uma confirmação (AlertDialog) fecha.
  const confirmReturnRef = useRef<{ element: HTMLElement | null; selector: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab("extensions");
    setImportError(null);
    const frame = window.requestAnimationFrame(() => contentRef.current?.scrollTo({ top: 0 }));
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Cada separador começa no topo do painel (o scroll é partilhado).
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  // Sem Dialog.Trigger (o dialog abre pela engrenagem da sidebar, via store),
  // o Radix não sabe para onde devolver o foco; devolvemo-lo à engrenagem.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      // Em mobile existem duas sidebars no DOM (desktop oculta + drawer):
      // escolher sempre a engrenagem visível.
      const triggers = [...document.querySelectorAll<HTMLElement>("[data-settings-trigger]")];
      const visible = triggers.find((el) => el.getClientRects().length > 0) ?? triggers[0];
      visible?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // As confirmações são AlertDialogs sem Trigger (abrem de botões/ficheiro):
  // ao fechar, devolve o foco ao botão que as abriu (ou ao próprio dialog se
  // esse botão já não existir, ex.: extensão removida).
  useEffect(() => {
    if (pending || pendingRemove) return;
    const entry = confirmReturnRef.current;
    if (!entry) return;
    confirmReturnRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const target =
        (entry.element && entry.element.isConnected ? entry.element : null) ??
        (entry.selector ? document.querySelector<HTMLElement>(entry.selector) : null) ??
        dialogRef.current;
      target?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pending, pendingRemove]);

  async function onImportFile(file: File | undefined) {
    setImportError(null);
    if (!file) return;
    try {
      const raw: unknown = JSON.parse(await file.text());
      const { manifest, errors } = validateManifest(raw);
      if (!manifest) {
        setImportError(errors.join(" "));
        return;
      }
      confirmReturnRef.current = { element: importTriggerRef.current, selector: "[data-settings-import]" };
      setPending({
        manifest,
        endpoint: manifest.endpoint ?? "http://127.0.0.1:8787",
        enabled: false,
        connected: false,
      });
    } catch {
      setImportError("Ficheiro inválido: esperado JSON do manifesto da extensão.");
    }
  }

  function confirmInstall() {
    if (!pending) return;
    installExtension(pending);
    toast.success("Extensão importada", { description: `${pending.manifest.name} aguarda ligação.` });
    setPending(null);
  }

  return (
    <>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="settings-overlay fixed inset-0 z-[70] bg-[#120b0f]/50 backdrop-blur-[3px]" />
          <Dialog.Content
            ref={dialogRef}
            tabIndex={-1}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
            className="settings-panel fixed left-1/2 top-1/2 z-[71] flex h-[min(680px,86vh)] w-[min(820px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[28px] border border-line bg-panel text-ink shadow-float outline-none max-md:h-[min(92dvh,820px)] max-md:rounded-[24px]"
          >
            <header className="relative flex shrink-0 items-start gap-3 border-b border-line px-5 pb-4 pt-5 sm:px-6">
              <BrandMark size={30} className="mt-1 shrink-0" />
              <div className="min-w-0 flex-1">
                <Dialog.Title className="font-display text-[30px] leading-none tracking-[-0.01em] text-ink">
                  Settings
                </Dialog.Title>
                <Dialog.Description className="mt-1.5 text-[12px] leading-snug text-ink-secondary">
                  Extensões, contas e aparência
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close settings"
                  title="Close"
                  className="focus-aura -mr-1 -mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-[11px] text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
                >
                  <X className="size-[18px]" aria-hidden />
                </button>
              </Dialog.Close>
            </header>

            <Tabs
              value={tab}
              onValueChange={setTab}
              orientation={isMobile ? "horizontal" : "vertical"}
              className="flex min-h-0 flex-1 flex-col gap-0 md:flex-row"
            >
              <aside className="flex shrink-0 flex-col gap-2 border-b border-line bg-inset/50 p-2.5 md:w-[188px] md:border-b-0 md:border-r md:p-3">
                <TabsList className="flex w-full items-center gap-1 rounded-none border-0 bg-transparent p-0 md:flex-col md:items-stretch md:gap-1">
                  <TabsTrigger
                    value="extensions"
                    className="flex-1 justify-center gap-2 rounded-[12px] px-3 py-2.5 text-[13px] md:flex-none md:justify-start"
                  >
                    <Puzzle className="size-4 shrink-0" aria-hidden />
                    Extensions
                    <span className="ml-auto hidden h-5 min-w-5 items-center justify-center rounded-[7px] bg-inset px-1.5 font-mono text-[9.5px] font-semibold text-ink-muted md:inline-flex">
                      {extensions.length}
                    </span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="appearance"
                    className="flex-1 justify-center gap-2 rounded-[12px] px-3 py-2.5 text-[13px] md:flex-none md:justify-start"
                  >
                    <SunMoon className="size-4 shrink-0" aria-hidden />
                    Appearance
                  </TabsTrigger>
                </TabsList>
                <div className="mt-auto hidden items-center gap-2.5 rounded-[14px] border border-line-soft bg-panel/70 p-2.5 md:flex">
                  <Avatar initials="MS" size="row" tone="peach" />
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-semibold leading-tight text-ink">Marina Silva</p>
                    <p className="mt-0.5 truncate text-[9.8px] leading-none text-ink-muted">Personal · owner</p>
                  </div>
                </div>
              </aside>

              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto">
                {/* ------------------------------ Extensions ------------------------------ */}
                <TabsContent value="extensions" className="p-4 outline-none sm:p-5">
                  <div className="space-y-5">
                    <section>
                      <SectionLabel>Built-in</SectionLabel>
                      <div className="mt-2 flex items-center gap-3 rounded-[18px] border border-line-soft bg-inset/60 p-3.5">
                        <span
                          aria-hidden
                          className="flex size-10 shrink-0 items-center justify-center rounded-[14px] font-mono text-[10px] font-bold text-white shadow-aura-sm"
                          style={{ backgroundImage: AURORA_DISC }}
                        >
                          SIM
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-ink">Simulador (integrado)</p>
                          <p className="mt-0.5 text-[11px] text-ink-muted">Dados de demonstração · nenhuma ligação real</p>
                        </div>
                        <Badge variant="success">Ativo</Badge>
                      </div>
                    </section>

                    <section>
                      <SectionLabel>Import</SectionLabel>
                      <div className="mt-2 rounded-[18px] border border-dashed border-line p-4">
                        <p className="text-[13px] font-semibold text-ink">Importar extensão</p>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                          Escolhe o <code className="font-mono">manifest.json</code> de uma extensão bridge e confirma as
                          permissões. WhatsApp, Signal, Instagram e Messenger estão na Fase 3 como extensões
                          experimentais removíveis.
                        </p>
                        <input
                          ref={fileRef}
                          type="file"
                          accept="application/json,.json"
                          className="hidden"
                          onChange={(e) => {
                            void onImportFile(e.target.files?.[0]);
                            e.target.value = "";
                          }}
                        />
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            data-settings-import
                            className="gap-1.5"
                            onClick={(event) => {
                              importTriggerRef.current = event.currentTarget;
                              fileRef.current?.click();
                            }}
                          >
                            <Upload className="size-3.5" aria-hidden />
                            Importar manifesto…
                          </Button>
                          <span className="text-[10.5px] text-ink-muted">
                            JSON · confirmação de permissões antes de instalar
                          </span>
                        </div>
                        <p className="mt-3 text-[10.5px] leading-relaxed text-ink-muted">
                          <Download className="mr-1 inline size-3 align-[-2px]" aria-hidden />
                          Bridge de exemplo: na app desktop basta carregar em “Ligar” (o manifesto declara a
                          pasta da bridge e a app arranca-a); no browser,{" "}
                          <code className="font-mono">node samples/echo-bridge/server.mjs</code>.
                        </p>
                      </div>
                    </section>

                    <section>
                      <SectionLabel>Installed extensions · {extensions.length}</SectionLabel>
                      <div className="mt-2 space-y-3">
                        {extensions.map((ext) => (
                          <article
                            key={ext.manifest.id}
                            className="rounded-[18px] border border-line-soft bg-panel p-4 shadow-card"
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className="mt-1 size-3 shrink-0 rounded-full"
                                style={{ background: ext.manifest.platform.color }}
                                aria-hidden
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13.5px] font-semibold text-ink">{ext.manifest.name}</p>
                                <p className="mt-0.5 text-[11px] text-ink-muted">
                                  {ext.manifest.platform.name} · v{ext.manifest.version} · {ext.manifest.transport}
                                </p>
                                {ext.manifest.description && (
                                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-secondary">
                                    {ext.manifest.description}
                                  </p>
                                )}
                              </div>
                              <Switch
                                checked={ext.enabled}
                                disabled={Boolean(connectingByExtension[ext.manifest.id])}
                                onCheckedChange={(v) => setExtensionEnabled(ext.manifest.id, v)}
                                aria-label={`Ativar ${ext.manifest.name}`}
                              />
                            </div>
                            <div className="mt-3">
                              <Input
                                key={ext.endpoint}
                                defaultValue={ext.endpoint}
                                inputSize="sm"
                                aria-label={`Endpoint de ${ext.manifest.name}`}
                                className="font-mono text-[11px]"
                                onBlur={(e) => {
                                  if (e.currentTarget.value.trim() !== ext.endpoint) {
                                    setExtensionEndpoint(ext.manifest.id, e.currentTarget.value);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") e.currentTarget.blur();
                                }}
                              />
                              <p className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
                                {ext.manifest.auth.type === "none"
                                  ? "Sem autenticação."
                                  : "Credenciais vivem só no processo da bridge (variáveis de ambiente) — nunca nesta app."}
                              </p>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {ext.manifest.capabilities.slice(0, 5).map((c, capIndex) => (
                                <Badge key={`${c}-${capIndex}`} variant="soft" className="h-5 px-2 text-[8.5px]">
                                  {c}
                                </Badge>
                              ))}
                              {ext.manifest.capabilities.length > 5 && (
                                <Badge variant="soft" className="h-5 px-2 text-[8.5px]">
                                  +{ext.manifest.capabilities.length - 5}
                                </Badge>
                              )}
                            </div>
                            {ext.manifest.permissions.length > 0 && (
                              <p className="mt-2 text-[10.5px] leading-relaxed text-warning">
                                Permissões: {ext.manifest.permissions.join(" · ")}
                              </p>
                            )}
                            <ExtensionLogin ext={ext} />
                            {ext.error && (
                              <p className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-2 text-[11px] leading-relaxed text-error">
                                {ext.error}
                              </p>
                            )}
                            <div className="mt-3 flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                className="gap-1.5"
                                disabled={Boolean(connectingByExtension[ext.manifest.id])}
                                onClick={() => void connectExtension(ext.manifest.id)}
                              >
                                <Plug className="size-3.5" aria-hidden />
                                {connectingByExtension[ext.manifest.id]
                                  ? "A ligar…"
                                  : ext.connected
                                    ? "Reconectar"
                                    : "Ligar"}
                              </Button>
                              {(ext.connected || ext.enabled) && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="gap-1.5 text-error"
                                  disabled={Boolean(connectingByExtension[ext.manifest.id])}
                                  onClick={() => disconnectExtension(ext.manifest.id)}
                                >
                                  Desligar
                                </Button>
                              )}
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 text-[11px] font-medium",
                                  ext.connected ? "text-success" : "text-ink-muted",
                                )}
                              >
                                <span
                                  aria-hidden
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    ext.connected ? "bg-success" : "bg-ink-muted/50",
                                  )}
                                />
                                {ext.connected ? "Ligada" : "Desligada"}
                              </span>
                              <button
                                type="button"
                                aria-label={`Remover ${ext.manifest.name}`}
                                title="Remover extensão"
                                className="focus-aura ml-auto inline-flex size-8 items-center justify-center rounded-sm text-error transition-colors hover:bg-error-bg"
                                onClick={(event) => {
                                  confirmReturnRef.current = { element: event.currentTarget, selector: null };
                                  setPendingRemove(ext);
                                }}
                              >
                                <Trash2 className="size-4" aria-hidden />
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>

                    <section ref={referenceRef} className="scroll-mt-4">
                      <SectionLabel>Reference</SectionLabel>
                      <div className="mt-2 rounded-[18px] border border-line-soft bg-inset/60 p-4">
                        <p className="text-[13px] font-semibold text-ink">Bridges reais (Fase 2)</p>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                          Correm fora da app, com as tuas credenciais no ambiente do processo:
                        </p>
                        <ul className="mt-2 space-y-1.5 font-mono text-[10.5px] leading-relaxed text-ink-secondary">
                          <li>TELEGRAM_BOT_TOKEN=… node bridges/telegram-bot/server.mjs</li>
                          <li>MATRIX_USER_ID=… MATRIX_ACCESS_TOKEN=… node bridges/matrix/server.mjs</li>
                          <li>
                            IMAP_HOST=… IMAP_USER=… IMAP_PASS=… node bridges/email/server.mjs{" "}
                            <span className="text-ink-muted">(npm install primeiro)</span>
                          </li>
                          <li>
                            WHATSAPP: npm install em bridges/whatsapp && node bridges/whatsapp/server.mjs{" "}
                            <span className="text-ink-muted">(login QR aqui)</span>
                          </li>
                          <li>
                            SIGNAL: signal-cli ≥0.14 instalado — a app arranca a bridge ao ligares{" "}
                            <span className="text-ink-muted">(experimental; ver bridges/signal/README.md)</span>
                          </li>
                          <li>
                            META: node bridges/instagram/server.mjs · node bridges/messenger/server.mjs{" "}
                            <span className="text-ink-muted">(cookies)</span>
                          </li>
                        </ul>
                        <p className="mt-2 text-[10.5px] leading-relaxed text-ink-muted">
                          Telegram liga como bot (Bot API oficial); detalhes em <code className="font-mono">docs/BRIDGES.md</code>.
                          Queres criar a tua? Vê <code className="font-mono">templates/extension-bridge</code>.
                        </p>
                      </div>
                    </section>

                  </div>
                </TabsContent>

                {/* ------------------------------ Appearance ------------------------------ */}
                <TabsContent value="appearance" className="p-4 outline-none sm:p-5">
                  <AppearanceSection />
                </TabsContent>
                </div>

                {/* Barra fixa do separador Extensions: Import, Referência e Reset sempre à vista */}
                {tab === "extensions" && (
                  <div className="shrink-0 border-t border-line bg-panel px-4 py-2.5 sm:px-5">
                    {importError && (
                      <p
                        role="alert"
                        className="mb-2 rounded-[10px] bg-error-bg px-2.5 py-1.5 text-[11px] leading-snug text-error"
                      >
                        {importError}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        data-settings-import
                        className="h-8 gap-1.5 px-2.5 text-[12px]"
                        onClick={(event) => {
                          importTriggerRef.current = event.currentTarget;
                          fileRef.current?.click();
                        }}
                      >
                        <Upload className="size-3.5" aria-hidden />
                        <span className="sm:hidden">Importar</span>
                        <span className="hidden sm:inline">Importar manifesto…</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5 px-2.5 text-[12px] text-ink-muted"
                        onClick={() => {
                          const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                          referenceRef.current?.scrollIntoView({
                            behavior: reduce ? "auto" : "smooth",
                            block: "start",
                          });
                        }}
                      >
                        <BookOpen className="size-3.5" aria-hidden />
                        Referência
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </Tabs>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Install confirmation — AlertDialog nested above Settings */}
      {pending && (
        <AlertDialog.Root open onOpenChange={(next) => !next && setPending(null)}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="settings-overlay fixed inset-0 z-[80] bg-black/45 backdrop-blur-[2px]" />
            <AlertDialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[81] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[24px] border border-line bg-panel p-6 text-ink shadow-float outline-none">
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-berry">
                Confirmar instalação
              </p>
              <AlertDialog.Title className="mt-1.5 text-[17px] font-semibold tracking-[-0.01em] text-ink">
                Instalar “{pending.manifest.name}”?
              </AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-[12.5px] leading-relaxed text-ink-secondary">
                Esta extensão {pending.manifest.transport === "bridge" ? `vai falar com ${pending.endpoint}` : "é um processo sidecar"} e pede:
              </AlertDialog.Description>
              <ul className="mt-3 space-y-1.5 text-[12.5px]">
                {(pending.manifest.permissions.length
                  ? pending.manifest.permissions
                  : ["network (declarado no manifesto)"]
                ).map((p, permissionIndex) => (
                  <li
                    key={`${p}-${permissionIndex}`}
                    className="rounded-[10px] bg-inset px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary"
                  >
                    {p}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
                Capabilities: {pending.manifest.capabilities.join(", ")}. Podes desligar ou remover quando quiseres.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <Button variant="ghost" size="sm">
                    Cancelar
                  </Button>
                </AlertDialog.Cancel>
                <AlertDialog.Action asChild>
                  <Button variant="primary" size="sm" onClick={confirmInstall}>
                    Instalar extensão
                  </Button>
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}

      {/* Remove confirmation — keeps sessionDirHint + destructive copy */}
      {pendingRemove && (
        <AlertDialog.Root open onOpenChange={(next) => !next && setPendingRemove(null)}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="settings-overlay fixed inset-0 z-[80] bg-black/45 backdrop-blur-[2px]" />
            <AlertDialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[81] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[24px] border border-line bg-panel p-6 text-ink shadow-float outline-none">
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-error">
                Remover extensão
              </p>
              <AlertDialog.Title className="mt-1.5 text-[17px] font-semibold tracking-[-0.01em] text-ink">
                Remover “{pendingRemove.manifest.name}”?
              </AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-[12.5px] leading-relaxed text-ink-secondary">
                As conversas, mensagens, rascunhos e agendados desta extensão são apagados da app e a ligação fecha.
                Se a plataforma se reactivar, reinstala a extensão quando quiseres.
              </AlertDialog.Description>
              {pendingRemove.manifest.sessionDirHint && (
                <p className="mt-3 rounded-[12px] bg-inset px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted">
                  A sessão local da bridge (<code className="font-mono">{pendingRemove.manifest.sessionDirHint}</code>) não é
                  apagada automaticamente — apaga essa pasta manualmente se já não precisares dela.
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <Button variant="ghost" size="sm">
                    Cancelar
                  </Button>
                </AlertDialog.Cancel>
                <AlertDialog.Action asChild>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      removeExtension(pendingRemove.manifest.id);
                      toast("Extensão removida", { description: "Não restam conversas dela na app." });
                      setPendingRemove(null);
                    }}
                  >
                    Remover extensão
                  </Button>
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      )}
    </>
  );
}
