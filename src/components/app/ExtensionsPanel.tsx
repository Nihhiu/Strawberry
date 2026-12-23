import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertDialog, Dialog } from "radix-ui";
import {
  BookOpen,
  Download,
  Plug,
  Puzzle,
  RotateCcw,
  SunMoon,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { validateManifest, type InstalledExtension } from "../../lib/extensions/manifest";
import { defaultName, nameInitials, useProfileStore } from "../../lib/profile";
import { useAppStore } from "../../lib/store";
import { ExtensionLogin } from "../preferences/AccountConnectCard";
import { GlassPicker } from "../preferences/GlassPicker";
import { LanguagePicker } from "../preferences/LanguagePicker";
import { NameField } from "../preferences/NameField";
import { SidebarLayoutPicker } from "../preferences/SidebarLayoutPicker";
import { ThemePicker } from "../preferences/ThemePicker";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { BrandMark } from "../ui/BrandMark";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Switch } from "../ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/Tabs";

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

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
      {children}
    </p>
  );
}

/** Perfil: mesmos controlos do passo 1 do onboarding + rever boas-vindas. */
function ProfileTab({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const resetOnboarding = useProfileStore((s) => s.resetOnboarding);

  return (
    <div className="space-y-6">
      <section className="space-y-5">
        <div>
          <SectionLabel>{t("settings.tabProfile")}</SectionLabel>
          <h3 className="mt-1.5 font-display text-[28px] leading-tight text-ink">
            {t("onboarding.step1Title")}
          </h3>
        </div>
        <NameField />
        <div className="border-t border-line pt-5">
          <LanguagePicker />
        </div>
      </section>

      <section className="rounded-[18px] border border-line-soft bg-inset/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">{t("settings.revisit")}</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-secondary">
              {t("settings.revisitNote")}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0 gap-1.5"
            onClick={() => {
              resetOnboarding();
              onClose();
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            {t("settings.revisit")}
          </Button>
        </div>
      </section>
    </div>
  );
}

/** Aparência: ThemePicker, GlassPicker e SidebarLayoutPicker. */
function AppearanceTab() {
  return (
    <div className="space-y-6">
      <ThemePicker />
      <div className="border-t border-line pt-5">
        <GlassPicker />
      </div>
      <div className="border-t border-line pt-5">
        <SidebarLayoutPicker />
      </div>
    </div>
  );
}

/**
 * Settings dialog (Radix Dialog): Perfil + Aparência + Contas e extensões.
 * Abre pela engrenagem do cartão de conta na sidebar; o separador por defeito
 * continua a ser `extensions` (preserva o comportamento existente).
 */
export function SettingsDialog() {
  const { t } = useI18n();
  const open = useAppStore((s) => s.extensionsOpen);
  const setOpen = useAppStore((s) => s.setExtensionsOpen);
  const extensions = useAppStore((s) => s.extensions);
  const authByExtension = useAppStore((s) => s.authByExtension);
  const installExtension = useAppStore((s) => s.installExtension);
  const removeExtension = useAppStore((s) => s.removeExtension);
  const setExtensionEnabled = useAppStore((s) => s.setExtensionEnabled);
  const setExtensionEndpoint = useAppStore((s) => s.setExtensionEndpoint);
  const connectExtension = useAppStore((s) => s.connectExtension);
  const disconnectExtension = useAppStore((s) => s.disconnectExtension);
  const connectingByExtension = useAppStore((s) => s.connectingByExtension);
  const name = useProfileStore((s) => s.name);
  const language = useProfileStore((s) => s.language);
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
  const confirmReturnRef = useRef<{ element: HTMLElement | null; selector: string | null } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab("extensions");
    setImportError(null);
    const frame = window.requestAnimationFrame(() => contentRef.current?.scrollTo({ top: 0 }));
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  // Sem Dialog.Trigger (abre pela engrenagem da sidebar via store),
  // devolvemos o foco ao botão visível da engrenagem.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      const triggers = [...document.querySelectorAll<HTMLElement>("[data-settings-trigger]")];
      const visible = triggers.find((el) => el.getClientRects().length > 0) ?? triggers[0];
      visible?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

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
      setImportError(t("settings.importFileError"));
    }
  }

  function confirmInstall() {
    if (!pending) return;
    installExtension(pending);
    toast.success(t("settings.installedToast"), {
      description: t("settings.installedToastDesc", { name: pending.manifest.name }),
    });
    setPending(null);
  }

  const linkedAccounts = Object.values(authByExtension).filter((a) => a.state === "logged_in").length;
  const accountMeta =
    linkedAccounts === 0
      ? t("sidebar.noAccounts")
      : linkedAccounts === 1
        ? t("sidebar.oneAccount")
        : t("sidebar.nAccounts", { count: linkedAccounts });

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
                  {t("settings.title")}
                </Dialog.Title>
                <Dialog.Description className="mt-1.5 text-[12px] leading-snug text-ink-secondary">
                  {t("settings.description")}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={t("settings.close")}
                  title={t("settings.close")}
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
              <aside className="flex shrink-0 flex-col gap-2 border-b border-line bg-inset/50 p-2.5 md:w-[208px] md:border-b-0 md:border-r md:p-3">
                <TabsList className="flex w-full items-center gap-1 rounded-none border-0 bg-transparent p-0 md:flex-col md:items-stretch md:gap-1">
                  <TabsTrigger
                    value="profile"
                    className="flex-1 justify-center gap-2 rounded-[12px] px-3 py-2.5 text-[13px] md:flex-none md:justify-start"
                  >
                    <User className="size-4 shrink-0" aria-hidden />
                    {t("settings.tabProfile")}
                  </TabsTrigger>
                  <TabsTrigger
                    value="appearance"
                    className="flex-1 justify-center gap-2 rounded-[12px] px-3 py-2.5 text-[13px] md:flex-none md:justify-start"
                  >
                    <SunMoon className="size-4 shrink-0" aria-hidden />
                    {t("settings.tabAppearance")}
                  </TabsTrigger>
                  <TabsTrigger
                    value="extensions"
                    className="flex-1 justify-center gap-2 rounded-[12px] px-3 py-2.5 text-[12px] md:flex-none md:justify-start md:whitespace-nowrap"
                  >
                    <Puzzle className="size-4 shrink-0" aria-hidden />
                    {t("settings.tabExtensions")}
                    <span className="ml-auto hidden h-5 min-w-5 shrink-0 items-center justify-center rounded-[7px] bg-inset px-1.5 font-mono text-[9.5px] font-semibold text-ink-muted md:inline-flex">
                      {extensions.length}
                    </span>
                  </TabsTrigger>
                </TabsList>
                <div className="mt-auto hidden items-center gap-2.5 rounded-[14px] border border-line-soft bg-panel/70 p-2.5 md:flex">
                  <Avatar initials={nameInitials(name)} size="row" tone="peach" />
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-semibold leading-tight text-ink">
                      {name || defaultName(language)}
                    </p>
                    <p className="mt-0.5 truncate text-[9.8px] leading-none text-ink-muted">
                      {accountMeta}
                    </p>
                  </div>
                </div>
              </aside>

              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto">
                  {/* ------------------------------ Profile ------------------------------ */}
                  <TabsContent value="profile" className="p-4 outline-none sm:p-5">
                    <ProfileTab onClose={() => setOpen(false)} />
                  </TabsContent>

                  {/* ------------------------------ Appearance --------------------------- */}
                  <TabsContent value="appearance" className="p-4 outline-none sm:p-5">
                    <AppearanceTab />
                  </TabsContent>

                  {/* ------------------------------ Extensions -------------------------- */}
                  <TabsContent value="extensions" className="p-4 outline-none sm:p-5">
                    <div className="space-y-5">
                      <section>
                        <SectionLabel>{t("settings.builtIn")}</SectionLabel>
                        <div className="mt-2 flex items-center gap-3 rounded-[18px] border border-line-soft bg-inset/60 p-3.5">
                          <span
                            aria-hidden
                            className="flex size-10 shrink-0 items-center justify-center rounded-[14px] font-mono text-[10px] font-bold text-ink-on-accent shadow-aura-sm"
                            style={{ backgroundImage: AURORA_DISC }}
                          >
                            SIM
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold text-ink">
                              {t("settings.simulatorName")}
                            </p>
                            <p className="mt-0.5 text-[11px] text-ink-muted">
                              {t("settings.simulatorDesc")}
                            </p>
                          </div>
                          <Badge variant="success">{t("settings.active")}</Badge>
                        </div>
                      </section>

                      <section>
                        <SectionLabel>{t("settings.import")}</SectionLabel>
                        <div className="mt-2 rounded-[18px] border border-dashed border-line p-4">
                          <p className="text-[13px] font-semibold text-ink">{t("settings.importTitle")}</p>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                            {t("settings.importDesc")}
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
                              {t("settings.importButton")}
                            </Button>
                            <span className="text-[10.5px] text-ink-muted">
                              {t("settings.importHint")}
                            </span>
                          </div>
                          <p className="mt-3 text-[10.5px] leading-relaxed text-ink-muted">
                            <Download className="mr-1 inline size-3 align-[-2px]" aria-hidden />
                            Bridge de exemplo:{" "}
                            <code className="font-mono">node samples/echo-bridge/server.mjs</code>.
                          </p>
                        </div>
                      </section>

                      <section>
                        <SectionLabel>{t("settings.installed", { count: extensions.length })}</SectionLabel>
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
                                  <p className="truncate text-[13.5px] font-semibold text-ink">
                                    {ext.manifest.name}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-ink-muted">
                                    {ext.manifest.platform.name} · v{ext.manifest.version} ·{" "}
                                    {ext.manifest.transport}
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
                                  aria-label={t("ext.enableAria", { name: ext.manifest.name })}
                                />
                              </div>
                              <div className="mt-3">
                                <Input
                                  key={ext.endpoint}
                                  defaultValue={ext.endpoint}
                                  inputSize="sm"
                                  aria-label={t("ext.endpointAria", { name: ext.manifest.name })}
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
                                    ? t("ext.noAuth")
                                    : t("ext.credentialsHint")}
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
                                    ? t("ext.connecting")
                                    : ext.connected
                                      ? t("ext.reconnect")
                                      : t("ext.connect")}
                                </Button>
                                {(ext.connected || ext.enabled) && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="gap-1.5 text-error"
                                    disabled={Boolean(connectingByExtension[ext.manifest.id])}
                                    onClick={() => disconnectExtension(ext.manifest.id)}
                                  >
                                    {t("ext.disconnect")}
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
                                  {ext.connected ? t("ext.connected") : t("ext.disconnected")}
                                </span>
                                <button
                                  type="button"
                                  aria-label={t("ext.removeAria", { name: ext.manifest.name })}
                                  title={t("settings.removeButton")}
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
                        <SectionLabel>{t("settings.reference")}</SectionLabel>
                        <div className="mt-2 rounded-[18px] border border-line-soft bg-inset/60 p-4">
                          <p className="text-[13px] font-semibold text-ink">
                            {t("settings.referenceTitle")}
                          </p>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                            {t("settings.referenceDesc")}
                          </p>
                          <ul className="mt-2 space-y-1.5 font-mono text-[10.5px] leading-relaxed text-ink-secondary">
                            <li>TELEGRAM_BOT_TOKEN=… node bridges/telegram-bot/server.mjs</li>
                            <li>MATRIX_USER_ID=… MATRIX_ACCESS_TOKEN=… node bridges/matrix/server.mjs</li>
                            <li>IMAP_HOST=… IMAP_USER=… IMAP_PASS=… node bridges/email/server.mjs</li>
                            <li>WHATSAPP: npm install em bridges/whatsapp && node bridges/whatsapp/server.mjs</li>
                            <li>SIGNAL: signal-cli ≥0.14 instalado — a app arranca a bridge ao ligares</li>
                            <li>META: node bridges/instagram/server.mjs · node bridges/messenger/server.mjs</li>
                          </ul>
                          <p className="mt-2 text-[10.5px] leading-relaxed text-ink-muted">
                            {t("settings.referenceNote")}
                          </p>
                        </div>
                      </section>
                    </div>
                  </TabsContent>
                </div>

                {/* Barra fixa do separador Extensions: Import e Referência sempre à vista */}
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
                        <span className="sm:hidden">{t("settings.import")}</span>
                        <span className="hidden sm:inline">{t("settings.importButton")}</span>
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
                        {t("settings.reference")}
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
                {t("settings.confirmInstall")}
              </p>
              <AlertDialog.Title className="mt-1.5 text-[17px] font-semibold tracking-[-0.01em] text-ink">
                {t("settings.installTitle", { name: pending.manifest.name })}
              </AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-[12.5px] leading-relaxed text-ink-secondary">
                {t("settings.installDesc", {
                  transport:
                    pending.manifest.transport === "bridge"
                      ? t("settings.installBridge", { endpoint: pending.endpoint })
                      : t("settings.installSidecar"),
                })}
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
                {t("settings.installCaps", { caps: pending.manifest.capabilities.join(", ") })}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <Button variant="ghost" size="sm">
                    {t("settings.cancel")}
                  </Button>
                </AlertDialog.Cancel>
                <AlertDialog.Action asChild>
                  <Button variant="primary" size="sm" onClick={confirmInstall}>
                    {t("settings.installButton")}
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
                {t("settings.confirmRemove")}
              </p>
              <AlertDialog.Title className="mt-1.5 text-[17px] font-semibold tracking-[-0.01em] text-ink">
                {t("settings.removeTitle", { name: pendingRemove.manifest.name })}
              </AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-[12.5px] leading-relaxed text-ink-secondary">
                {t("settings.removeDesc")}
              </AlertDialog.Description>
              {pendingRemove.manifest.sessionDirHint && (
                <p className="mt-3 rounded-[12px] bg-inset px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted">
                  {t("settings.sessionDir", { dir: pendingRemove.manifest.sessionDirHint })}
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <AlertDialog.Cancel asChild>
                  <Button variant="ghost" size="sm">
                    {t("settings.cancel")}
                  </Button>
                </AlertDialog.Cancel>
                <AlertDialog.Action asChild>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      removeExtension(pendingRemove.manifest.id);
                      toast(t("settings.removedToast"), {
                        description: t("settings.removedToastDesc"),
                      });
                      setPendingRemove(null);
                    }}
                  >
                    {t("settings.removeButton")}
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
