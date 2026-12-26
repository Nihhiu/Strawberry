import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertDialog, Dialog } from "radix-ui";
import {
  AtSign,
  Bell,
  Check,
  Gauge,
  Info,
  Plus,
  Puzzle,
  RotateCcw,
  Search,
  Sparkles,
  SunMoon,
  Trash2,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { extensionDescription } from "../../lib/extensions/description";
import {
  BUILTIN_MANIFESTS,
  DEFAULT_EXTENSION_ENDPOINT,
  validateManifest,
  type InstalledExtension,
} from "../../lib/extensions/manifest";
import { useProfileStore } from "../../lib/profile";
import { consumeSettingsTab, subscribeSettingsTab } from "../../lib/settingsNavigation";
import { useAppStore } from "../../lib/store";
import {
  getOsPermissionStatus,
  isNotificationToastTarget,
  requestOsPermission,
  supportsOsNotifications,
  testNotification,
  useNotificationsStore,
} from "../../lib/notifications";
import { AboutTab } from "../preferences/AboutTab";
import { AccountsTab } from "./AccountsTab";
import { AddExtensionDialog } from "./AddExtensionDialog";
import { AccordionCard } from "../ui/AccordionCard";
import { ExtensionIcon } from "../ui/ExtensionIcon";
import { GlassPicker } from "../preferences/GlassPicker";
import { ImageCompressionSettings } from "../preferences/ImageCompressionSettings";
import { ReadReceiptsSettings } from "../preferences/ReadReceiptsSettings";
import { SendDelaySettings } from "../preferences/SendDelaySettings";
import { LanguagePicker } from "../preferences/LanguagePicker";
import { NameField } from "../preferences/NameField";
import { NotificationSoundControls } from "../preferences/NotificationSoundControls";
import { PerformanceSettings } from "../preferences/PerformanceSettings";
import { SidebarLayoutPicker } from "../preferences/SidebarLayoutPicker";
import { ThemePicker } from "../preferences/ThemePicker";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Switch } from "../ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/Tabs";
import { useSpellcheckStore } from "../../lib/spellcheck/store";
import { SpellcheckedTextarea } from "../spellcheck/SpellcheckedTextarea";

const TAB_ORDER = [
  "profile",
  "appearance",
  "notifications",
  "accounts",
  "extensions",
  "features",
  "performance",
  "about",
] as const;

type SearchEntry = {
  id: string;
  tab: (typeof TAB_ORDER)[number];
  title: string;
  keywords: string;
  targetId?: string;
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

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

function SectionLabel({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  /** `secondary` raises contrast for informative labels in the newer surfaces. */
  tone?: "muted" | "secondary";
}) {
  return (
    <p
      className={cn(
        "font-mono text-[9px] font-medium uppercase tracking-[0.12em]",
        tone === "secondary" ? "text-ink-secondary" : "text-ink-muted",
      )}
    >
      {children}
    </p>
  );
}

/** Cabeçalho único e direto de cada separador: só o título, sem descrição. */
function TabHeader({ children }: { children: ReactNode }) {
  return (
    <div className="border-b border-line pb-3">
      <h3 className="font-display text-[24px] leading-none text-ink">{children}</h3>
    </div>
  );
}

/** Perfil: mesmos controlos do passo 1 do onboarding + rever boas-vindas. */
function ProfileTab({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const resetOnboarding = useProfileStore((s) => s.resetOnboarding);

  return (
    <div className="space-y-5">
      <TabHeader>{t("settings.tabProfile")}</TabHeader>
      <div data-setting-id="setting-profile-name" className="scroll-mt-4">
        <NameField hideHelper />
      </div>
      <div data-setting-id="setting-profile-language" className="border-t border-line pt-5 scroll-mt-4">
        <LanguagePicker compact />
      </div>
      <div data-setting-id="setting-profile-revisit" className="border-t border-line pt-5 scroll-mt-4">
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5"
          onClick={() => {
            resetOnboarding();
            onClose();
          }}
        >
          <RotateCcw className="size-3.5" aria-hidden />
          {t("settings.revisit")}
        </Button>
      </div>
    </div>
  );
}

/** Aparência: ThemePicker, GlassPicker e SidebarLayoutPicker. */
function AppearanceTab() {
  const { t } = useI18n();
  return (
    <div className="space-y-5">
      <TabHeader>{t("settings.tabAppearance")}</TabHeader>
      <div data-setting-id="setting-theme" className="scroll-mt-4">
        <ThemePicker />
      </div>
      <div data-setting-id="setting-glass" className="border-t border-line pt-5 scroll-mt-4">
        <GlassPicker />
      </div>
      <div data-setting-id="setting-sidebar-layout" className="border-t border-line pt-5 scroll-mt-4">
        <SidebarLayoutPicker />
      </div>
    </div>
  );
}

/** Linha compacta de extensão: ícone, nome, versão, nº de contas e menu mínimo. */
function ExtensionRow({
  ext,
  onRequestRemove,
}: {
  ext: InstalledExtension;
  onRequestRemove: (ext: InstalledExtension, trigger: HTMLElement) => void;
}) {
  const { t, language } = useI18n();
  const accountCount = useAppStore(
    (s) => s.accounts.filter((a) => a.extensionId === ext.manifest.id).length,
  );
  const [expanded, setExpanded] = useState(false);
  const description = extensionDescription(ext.manifest, language);

  return (
    <AccordionCard
      settingId={`setting-ext-${ext.manifest.id}`}
      open={expanded}
      onOpenChange={setExpanded}
      toggleAriaLabel={t("settings.detailsAria", { name: ext.manifest.platform.name })}
      toggleTitle={t("settings.details")}
      header={
        <>
          <ExtensionIcon manifest={ext.manifest} size={32} rounded="soft" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-ink">
              {ext.manifest.platform.name}
            </p>
            <p className="font-mono text-[10px] text-ink-muted">v{ext.manifest.version}</p>
          </div>
        </>
      }
      actions={
        accountCount > 0 ? (
          <span className="shrink-0 rounded-full bg-inset px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-ink-muted">
            {accountCount}
          </span>
        ) : null
      }
      trailing={
        <button
          type="button"
          aria-label={t("ext.removeAria", { name: ext.manifest.platform.name })}
          title={t("settings.removeButton")}
          className="focus-aura inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-error transition-colors hover:bg-error-bg"
          onClick={(event) => onRequestRemove(ext, event.currentTarget)}
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      }
      bodyClassName="space-y-2"
    >
      {description && (
        <p className="text-[11.5px] leading-relaxed text-ink-secondary">
          {description}
        </p>
      )}
      {ext.manifest.permissions.length > 0 && (
        <p className="text-[10.5px] leading-relaxed text-warning">
          {t("settings.permissions", { list: ext.manifest.permissions.join(" · ") })}
        </p>
      )}
    </AccordionCard>
  );
}


/** Notificações: lista única e convencional (mensagens, SO, pré-visualização, som). */
function NotificationsTab() {
  const { t } = useI18n();
  const enabled = useNotificationsStore((s) => s.enabled);
  const setEnabled = useNotificationsStore((s) => s.setEnabled);
  const osEnabled = useNotificationsStore((s) => s.osEnabled);
  const setOsEnabled = useNotificationsStore((s) => s.setOsEnabled);
  const showPreview = useNotificationsStore((s) => s.showPreview);
  const setShowPreview = useNotificationsStore((s) => s.setShowPreview);
  const osSupported = supportsOsNotifications();
  const [osDenied, setOsDenied] = useState(false);

  useEffect(() => {
    let active = true;
    void getOsPermissionStatus().then((status) => {
      if (active) setOsDenied(status === "denied");
    });
    return () => {
      active = false;
    };
  }, [osSupported, osEnabled]);

  return (
    <section data-setting-id="setting-notifications" className="scroll-mt-4">
      <TabHeader>{t("settings.tabNotifications")}</TabHeader>

      <div className="flex items-start justify-between gap-4 py-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{t("settings.notifMaster")}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{t("settings.notifMasterDesc")}</p>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t("settings.notifMaster")} />
      </div>

      <div
        data-setting-id="setting-notifications-os"
        className="flex items-start justify-between gap-4 border-t border-line py-4"
      >
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{t("settings.notifOs")}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{t("settings.notifOsDesc")}</p>
          {!osSupported ? (
            <p className="mt-1 text-[11px] text-ink-muted">{t("settings.notifOsBrowser")}</p>
          ) : osDenied ? (
            <p className="mt-1 text-[11px] text-ink-muted">{t("settings.notifOsBlocked")}</p>
          ) : null}
        </div>
        <Switch
          checked={osEnabled}
          disabled={!osSupported}
          aria-label={t("settings.notifOs")}
          onCheckedChange={(v) => {
            if (!v) {
              setOsEnabled(false);
              return;
            }
            void requestOsPermission().then((p) => {
              if (p === "granted") {
                setOsDenied(false);
                setOsEnabled(true);
                toast.success(t("settings.notifPermissionGranted"));
              } else {
                setOsDenied(true);
                toast.error(t("settings.notifPermissionDenied"));
              }
            });
          }}
        />
      </div>

      <div
        data-setting-id="setting-notifications-preview"
        className="flex items-start justify-between gap-4 border-t border-line py-4"
      >
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{t("settings.notifPreview")}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{t("settings.notifPreviewDesc")}</p>
        </div>
        <Switch
          checked={showPreview}
          onCheckedChange={setShowPreview}
          aria-label={t("settings.notifPreview")}
        />
      </div>

      <div data-setting-id="setting-notifications-sound" className="border-t border-line py-4">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{t("settings.notifSound")}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{t("settings.notifSoundDesc")}</p>
        </div>
        <NotificationSoundControls className="mt-3" />
      </div>

      <div className="border-t border-line py-4">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void testNotification(t("settings.notifTestTitle"), t("settings.notifTestBody"))}
        >
          {t("settings.notifTest")}
        </Button>
      </div>
    </section>
  );
}

const SPELL_DICTIONARIES = [
  {
    id: "pt" as const,
    code: "PT-PT",
    labelKey: "settings.spellDictPt" as const,
    shortKey: "settings.spellDictPtShort" as const,
    descKey: "settings.spellDictPtDesc" as const,
  },
  {
    id: "en" as const,
    code: "EN",
    labelKey: "settings.spellDictEn" as const,
    shortKey: "settings.spellDictEnShort" as const,
    descKey: "settings.spellDictEnDesc" as const,
  },
];

const SPELL_DEMO_FIELD_CLASS =
  "block w-full resize-none rounded-[12px] border border-line-soft bg-panel px-3 py-2.5 text-[13px] leading-[1.5] text-ink outline-none focus-visible:outline-none";

/**
 * Live spellcheck demo: the very same SpellcheckedTextarea used by the composer.
 * Starts as a lightweight static preview so opening Settings never mounts the
 * real textarea or loads dictionaries until the user interacts with the field.
 */
function SpellcheckDemo() {
  const { t, language } = useI18n();
  const [text, setText] = useState(() => t("settings.spellDemoSample"));
  const [activated, setActivated] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Start from the sample in the current UI language when the interface changes.
  useEffect(() => {
    setText(t("settings.spellDemoSample"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  useEffect(() => {
    if (!activated) return;
    textareaRef.current?.focus({ preventScroll: true });
  }, [activated]);

  if (!activated) {
    return (
      <textarea
        readOnly
        spellCheck={false}
        rows={3}
        value={t("settings.spellDemoSample")}
        aria-label={t("settings.spellDemoAria")}
        onFocus={() => setActivated(true)}
        onClick={() => setActivated(true)}
        className={SPELL_DEMO_FIELD_CLASS}
      />
    );
  }

  return (
    <SpellcheckedTextarea
      value={text}
      onValueChange={setText}
      textareaRef={textareaRef}
      rows={3}
      aria-label={t("settings.spellDemoAria")}
      className={SPELL_DEMO_FIELD_CLASS}
    />
  );
}

/** Funcionalidades → Escrita: spell check master switch, active dictionaries and live demo. */
function FeaturesTab() {
  const { t } = useI18n();
  const enabled = useSpellcheckStore((s) => s.enabled);
  const setEnabled = useSpellcheckStore((s) => s.setEnabled);
  const ptActive = useSpellcheckStore((s) => s.dictionaries.pt);
  const enActive = useSpellcheckStore((s) => s.dictionaries.en);
  const toggleDictionary = useSpellcheckStore((s) => s.toggleDictionary);
  const [lockedHint, setLockedHint] = useState(false);
  const hintTimerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(hintTimerRef.current);
    },
    [],
  );

  const activeCount = (ptActive ? 1 : 0) + (enActive ? 1 : 0);

  function showLockedHint() {
    setLockedHint(true);
    window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setLockedHint(false), 2400);
  }

  return (
    <section data-setting-id="setting-features" className="scroll-mt-4">
      <TabHeader>{t("settings.tabFeatures")}</TabHeader>

      <div data-setting-id="setting-spellcheck" className="scroll-mt-4">
        <div className="pt-4">
          <SectionLabel tone="secondary">{t("settings.spellSection")}</SectionLabel>
        </div>

        <div className="flex items-start justify-between gap-4 py-4">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">{t("settings.spellMaster")}</p>
            <p className="mt-0.5 text-[12px] leading-snug text-ink-secondary">
              {t("settings.spellMasterDesc")}
            </p>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            aria-label={t("settings.spellMaster")}
          />
        </div>

        <div
          data-setting-id="setting-spellcheck-dictionaries"
          className={cn(
            "scroll-mt-4 border-t border-line py-4 transition-opacity duration-200",
            !enabled && "opacity-55",
          )}
        >
          <SectionLabel tone="secondary">{t("settings.spellDictionaries")}</SectionLabel>
          <div
            role="group"
            aria-label={t("settings.spellDictionaries")}
            className="mt-2.5 grid grid-cols-2 gap-2"
          >
            {SPELL_DICTIONARIES.map((item) => {
              const active = item.id === "pt" ? ptActive : enActive;
              const locked = active && activeCount <= 1;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  aria-disabled={!enabled || locked || undefined}
                  disabled={!enabled}
                  onClick={() => {
                    if (locked) {
                      showLockedHint();
                      return;
                    }
                    toggleDictionary(item.id);
                  }}
                  className={cn(
                    "focus-aura flex items-center justify-between gap-1.5 rounded-[14px] border px-3 py-2.5 text-left transition-all duration-150 sm:gap-2 sm:px-3.5 sm:py-3",
                    active
                      ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                      : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
                    !enabled && "cursor-not-allowed",
                    enabled && locked && "cursor-default",
                  )}
                >
                  <span className="min-w-0">
                    {/* Short label on narrow screens keeps both cards on one title line. */}
                    <span className="block text-[13px] font-semibold leading-snug text-ink">
                      <span className="sm:hidden">{t(item.shortKey)}</span>
                      <span className="hidden sm:inline">{t(item.labelKey)}</span>
                    </span>
                    <span className="mt-0.5 block font-mono text-[9px] uppercase leading-[1.4] tracking-[0.08em] text-ink-secondary sm:text-[9.5px] sm:tracking-[0.1em]">
                      {item.code}
                      <span className="hidden sm:inline"> · {t(item.descKey)}</span>
                    </span>
                  </span>
                  {active && (
                    <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-secondary">
            {t("settings.spellHelper")}
          </p>
          {/* Visible hint only while locked; the persistent sr-only live region
              announces it without reserving any empty space. */}
          {lockedHint && (
            <p className="mt-1.5 text-[11px] font-medium text-ink-secondary">
              {t("settings.spellLastDictHint")}
            </p>
          )}
          <span className="sr-only" role="status" aria-live="polite">
            {lockedHint ? t("settings.spellLastDictHint") : ""}
          </span>
        </div>

        <div data-setting-id="setting-spellcheck-demo" className="scroll-mt-4 border-t border-line py-4">
          <SectionLabel tone="secondary">{t("settings.spellTryTitle")}</SectionLabel>
          <div className="mt-2.5 rounded-[16px] border border-line-soft bg-inset/50 p-3">
            <SpellcheckDemo />
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
            {t("settings.spellTryHint")}
          </p>
        </div>
      </div>

      <SendDelaySettings />
      <ReadReceiptsSettings />
      <ImageCompressionSettings />
    </section>
  );
}

/**
 * Settings dialog (Radix Dialog): Perfil + Aparência + Notificações + Contas
 * + Extensões + Funcionalidades + Desempenho + Sobre, com pesquisa local. O
 * separador por defeito é `profile`.
 */
export function SettingsDialog() {
  const { t, language } = useI18n();
  const open = useAppStore((s) => s.extensionsOpen);
  const setOpen = useAppStore((s) => s.setExtensionsOpen);
  const extensions = useAppStore((s) => s.extensions);
  const installExtension = useAppStore((s) => s.installExtension);
  const removeExtension = useAppStore((s) => s.removeExtension);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const importTriggerRef = useRef<HTMLElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [tab, setTab] = useState<string>("profile");
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pendingTargetId, setPendingTargetId] = useState<string | null>(null);
  const [pending, setPending] = useState<InstalledExtension | null>(null);
  const [pendingRemove, setPendingRemove] = useState<InstalledExtension | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const wasOpenRef = useRef(false);
  const confirmReturnRef = useRef<{ element: HTMLElement | null; selector: string | null } | null>(null);

  useEffect(() => subscribeSettingsTab(setTab), []);

  useEffect(() => {
    if (!open) return;
    const requested = consumeSettingsTab();
    if (requested) setTab(requested);
  }, [open]);

  const tabMeta = useMemo(
    () => [
      { value: "profile", label: t("settings.tabProfile"), icon: User },
      { value: "appearance", label: t("settings.tabAppearance"), icon: SunMoon },
      { value: "notifications", label: t("settings.tabNotifications"), icon: Bell },
      { value: "accounts", label: t("settings.tabAccounts"), icon: AtSign },
      { value: "extensions", label: t("settings.tabExtensions"), icon: Puzzle },
      { value: "features", label: t("settings.tabFeatures"), icon: Sparkles },
      { value: "performance", label: t("settings.tabPerformance"), icon: Gauge },
      { value: "about", label: t("settings.tabAbout"), icon: Info },
    ],
    [t],
  );

  const installedIds = useMemo(() => new Set(extensions.map((e) => e.manifest.id)), [extensions]);
  const availableBuiltins = useMemo(
    () => BUILTIN_MANIFESTS.filter((m) => !installedIds.has(m.id)),
    [installedIds],
  );

  const searchIndex = useMemo<SearchEntry[]>(() => {
    const connectable = extensions.filter(
      (ext) => ext.manifest.auth.type === "qr" || ext.manifest.auth.type === "cookies",
    );
    return [
      {
        id: "profile-name",
        tab: "profile",
        title: t("prefs.nameLabel"),
        keywords: "nome name perfil profile identidade",
        targetId: "setting-profile-name",
      },
      {
        id: "profile-language",
        tab: "profile",
        title: t("prefs.languageLabel"),
        keywords: "idioma language portugues english",
        targetId: "setting-profile-language",
      },
      {
        id: "profile-revisit",
        tab: "profile",
        title: t("settings.revisit"),
        keywords: "boas-vindas welcome onboarding",
        targetId: "setting-profile-revisit",
      },
      {
        id: "appearance-theme",
        tab: "appearance",
        title: t("prefs.themeLabel"),
        keywords: "tema theme claro escuro light dark sistema system",
        targetId: "setting-theme",
      },
      {
        id: "appearance-glass",
        tab: "appearance",
        title: t("prefs.glassLabel"),
        keywords: "vidro glass material frost mica liquid",
        targetId: "setting-glass",
      },
      {
        id: "appearance-sidebar",
        tab: "appearance",
        title: t("prefs.sidebarLabel"),
        keywords: "sidebar layout organizacao organisation",
        targetId: "setting-sidebar-layout",
      },
      {
        id: "notifications",
        tab: "notifications",
        title: t("settings.tabNotifications"),
        keywords: "notificacoes notifications mensagens messages som sound",
        targetId: "setting-notifications",
      },
      {
        id: "notifications-os",
        tab: "notifications",
        title: t("settings.notifOs"),
        keywords: "notificacoes notifications sistema os permissao permission bloqueado blocked",
        targetId: "setting-notifications-os",
      },
      {
        id: "notifications-preview",
        tab: "notifications",
        title: t("settings.notifPreview"),
        keywords: "previsualizacao preview mensagem message texto privacidade privacy",
        targetId: "setting-notifications-preview",
      },
      {
        id: "notifications-sound",
        tab: "notifications",
        title: t("settings.notifSound"),
        keywords: "som sound strawberry none nenhum system sistema silencioso silent classico classic thorns discoberry aetherberry",
        targetId: "setting-notifications-sound",
      },
      {
        id: "accounts",
        tab: "accounts",
        title: t("settings.tabAccounts"),
        keywords: "contas accounts signin signout login logout sessao session",
        targetId: "setting-accounts",
      },
      ...connectable.map((ext) => ({
        id: `account-${ext.manifest.id}`,
        tab: "accounts" as const,
        title: ext.manifest.platform.name,
        keywords: `${ext.manifest.name} ${ext.manifest.platform.name} ${ext.manifest.auth.type} conta account signin signout login logout`,
        targetId: `setting-account-${ext.manifest.id}`,
      })),
      {
        id: "extensions-add",
        tab: "extensions",
        title: t("settings.addExtension"),
        keywords: "adicionar add + importar import manifesto manifest json extensao extension",
        targetId: "setting-add-extension",
      },
      ...availableBuiltins.map((manifest) => ({
        id: `add-${manifest.id}`,
        tab: "extensions" as const,
        title: manifest.platform.name,
        keywords: `${manifest.name} ${manifest.platform.name} adicionar add extensao extension`,
        targetId: "setting-add-extension",
      })),
      ...extensions.map((ext) => ({
        id: `ext-${ext.manifest.id}`,
        tab: "extensions" as const,
        title: ext.manifest.name,
        keywords: `${ext.manifest.name} ${ext.manifest.platform.name} ${ext.manifest.version} ${extensionDescription(ext.manifest, language)} ${ext.manifest.description ?? ""} ${ext.manifest.capabilities.join(" ")} extensao extension`,
        targetId: `setting-ext-${ext.manifest.id}`,
      })),
      {
        id: "features",
        tab: "features",
        title: t("settings.tabFeatures"),
        keywords:
          "funcionalidades features escrita writing ortografia spellcheck dicionario dictionary",
        targetId: "setting-features",
      },
      {
        id: "setting-spellcheck",
        tab: "features",
        title: t("settings.spellMaster"),
        keywords:
          "dicionario dicionarios dictionary ortografia corretor verificacao ortografica spellcheck spell check escrever escrita writing portugues portuguese ingles english sugestoes suggestions",
        targetId: "setting-spellcheck",
      },
      {
        id: "setting-spellcheck-dictionaries",
        tab: "features",
        title: t("settings.spellDictionaries"),
        keywords:
          "dicionario dicionarios dictionary portugues portuguese ingles english pt pt-pt en idioma spelling ortografia",
        targetId: "setting-spellcheck-dictionaries",
      },
      {
        id: "setting-spellcheck-demo",
        tab: "features",
        title: t("settings.spellTryTitle"),
        keywords:
          "experimente try demo exemplo spellcheck ortografia sugestoes suggestions escrever escrita writing",
        targetId: "setting-spellcheck-demo",
      },
      {
        id: "setting-send-delay",
        tab: "features",
        title: t("settings.sendSection"),
        keywords:
          "envio sending envio atrasado delayed send juntar join anular undo cancelar cancel contagem countdown pausa pause segundos seconds",
        targetId: "setting-send-delay",
      },
      {
        id: "setting-undo-send",
        tab: "features",
        title: t("settings.undoSendLabel"),
        keywords:
          "anular envio undo send atrasado delayed segundos seconds 5 10 20 imediato immediate cancelar editar tempo",
        targetId: "setting-undo-send",
      },
      {
        id: "setting-join-send",
        tab: "features",
        title: t("settings.joinSendLabel"),
        keywords:
          "juntar join enviar send combinar combine linhas lines paragrafos paragraphs curtas short mensagem unica one message enter",
        targetId: "setting-join-send",
      },
      {
        id: "setting-read-receipts",
        tab: "features",
        title: t("settings.readReceiptsLabel"),
        keywords:
          "leitura read receipts seen vista privacidade privacy confirmacao confirmation servidor server remetente sender azul",
        targetId: "setting-read-receipts",
      },
      {
        id: "setting-images",
        tab: "features",
        title: t("settings.mediaSection"),
        keywords:
          "imagens images anexos attachments fotos photos compressao compression comprimir compress limite limit qualidade quality",
        targetId: "setting-images",
      },
      {
        id: "setting-images-mode",
        tab: "features",
        title: t("settings.mediaModeLabel"),
        keywords:
          "modo mode comprimir compress sempre always nunca never limite limit exceder over anexos images imagens fotos photos",
        targetId: "setting-images-mode",
      },
      {
        id: "setting-images-quality",
        tab: "features",
        title: t("settings.mediaQualityLabel"),
        keywords:
          "qualidade quality preset compressor poupar espaco save space equilibrada balanced nitida sharper imagens images fotos photos",
        targetId: "setting-images-quality",
      },
      {
        id: "performance",
        tab: "performance",
        title: t("settings.tabPerformance"),
        keywords:
          "desempenho performance otimizacao optimization ram memoria memory efeitos effects visual lento slow fraco weak pc computador aparencia appearance",
        targetId: "setting-performance",
      },
      {
        id: "setting-performance-mode",
        tab: "performance",
        title: t("settings.performance.master"),
        keywords:
          "preset presets perfil profile padrao default leve light equilibrado balanced maximo maximum modo de desempenho performance mode master visual efeitos effects rapido fast lento slow",
        targetId: "setting-performance-mode",
      },
      {
        id: "setting-performance-refraction",
        tab: "performance",
        title: t("settings.performance.refraction"),
        keywords:
          "refracao refraction liquido liquid vidro glass filtro filter svg efeitos effects visual",
        targetId: "setting-performance-refraction",
      },
      {
        id: "setting-performance-backdrop-blur",
        tab: "performance",
        title: t("settings.performance.backdropBlur"),
        keywords:
          "desfoque desfoques blur backdrop-filter fundo background vidro glass efeitos effects pesado heavy",
        targetId: "setting-performance-backdrop-blur",
      },
      {
        id: "setting-performance-ambient-animations",
        tab: "performance",
        title: t("settings.performance.ambientAnimations"),
        keywords:
          "animações animacoes ambient animations blobs loops decorativas decorative efeitos effects",
        targetId: "setting-performance-ambient-animations",
      },
      {
        id: "setting-performance-typing-glow",
        tab: "performance",
        title: t("settings.performance.typingGlow"),
        keywords:
          "brilho glow digitacao typing campos text fields efeitos effects animacoes animations",
        targetId: "setting-performance-typing-glow",
      },
      {
        id: "setting-performance-spellcheck-ui",
        tab: "performance",
        title: t("settings.performance.spellcheckUiLanguage"),
        keywords:
          "spellcheck ortografia dicionario dictionary idioma language interface ui escrita writing",
        targetId: "setting-performance-spellcheck-ui",
      },
      {
        id: "setting-performance-suspend-background",
        tab: "performance",
        title: t("settings.performance.suspendBackground"),
        keywords:
          "suspender suspend contas accounts segundo plano background oculta hidden minimizada minimized notificacoes notifications mensagens messages",
        targetId: "setting-performance-suspend-background",
      },
      {
        id: "setting-performance-limit-signal-memory",
        tab: "performance",
        title: t("settings.performance.limitSignalMemory"),
        keywords:
          "signal signal-cli jvm memoria memory limite limit ram arranque start bridge",
        targetId: "setting-performance-limit-signal-memory",
      },
      {
        id: "about",
        tab: "about",
        title: t("settings.tabAbout"),
        keywords: "sobre about versao version strawberry licenca license gpl",
        targetId: "setting-about-version",
      },
      {
        id: "about-project",
        tab: "about",
        title: t("settings.aboutGithub"),
        keywords: "github repositorio repository codigo open source issues problema problema reportar licenca license gpl",
        targetId: "setting-about-project",
      },
      {
        id: "about-updates",
        tab: "about",
        title: t("settings.aboutUpdates"),
        keywords: "atualizacoes updates releases lancamentos versao version verificar check",
        targetId: "setting-about-updates",
      },
      {
        id: "about-support",
        tab: "about",
        title: t("settings.aboutSupport"),
        keywords: "apoiar support linktree projetos projects doar donate",
        targetId: "setting-about-support",
      },
    ];
  }, [availableBuiltins, extensions, language, t]);

  const searchResults = useMemo(() => {
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    const labels = Object.fromEntries(tabMeta.map((meta) => [meta.value, meta.label]));
    const bilingualTabLabels: Record<string, string> = {
      profile: "perfil profile",
      appearance: "aparencia appearance",
      notifications: "notificacoes notifications som sound",
      accounts: "contas accounts",
      extensions: "extensoes extensions",
      features: "funcionalidades features",
      performance:
        "desempenho performance otimizacao optimization rapido fast lento slow ram memoria memory efeitos effects pc computador",
      about: "sobre about versao version github licenca license apoio support atualizacoes updates",
    };
    return TAB_ORDER.map((tabId) => ({
      tab: tabId,
      label: labels[tabId],
      entries: searchIndex.filter((entry) => {
        if (entry.tab !== tabId) return false;
        const haystack = normalize(`${entry.title} ${entry.keywords} ${bilingualTabLabels[tabId]}`);
        return terms.every((term) => haystack.includes(term));
      }),
    })).filter((group) => group.entries.length > 0);
  }, [query, searchIndex, tabMeta]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setPendingTargetId(null);
      return;
    }
    setTab("profile");
    setAddOpen(false);
    setQuery("");
    setPendingTargetId(null);
    setImportError(null);
    const frame = window.requestAnimationFrame(() => contentRef.current?.scrollTo({ top: 0 }));
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!query.trim()) contentRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    if (!pendingTargetId) return;
    const frame = window.requestAnimationFrame(() => {
      const target = [...(contentRef.current?.querySelectorAll<HTMLElement>("[data-setting-id]") ?? [])]
        .find((node) => node.dataset.settingId === pendingTargetId);
      if (target) {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
        document
          .querySelectorAll<HTMLElement>("[data-setting-highlight]")
          .forEach((node) => delete node.dataset.settingHighlight);
        target.dataset.settingHighlight = "true";
        if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => {
          delete target.dataset.settingHighlight;
        }, 1400);
      }
      setPendingTargetId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingTargetId, tab, query]);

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

  function selectResult(entry: SearchEntry) {
    setQuery("");
    if (entry.targetId === "setting-add-extension") setAddOpen(true);
    setPendingTargetId(entry.targetId ?? null);
    setTab(entry.tab);
  }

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
      setPending({ manifest });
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

  const shortcut = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘K"
    : "Ctrl K";

  return (
    <>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="settings-overlay fixed inset-0 z-[70] bg-[#120b0f]/50 backdrop-blur-[3px]" />
          <Dialog.Content
            ref={dialogRef}
            tabIndex={-1}
            onInteractOutside={(event) => {
              if (isNotificationToastTarget(event.target)) event.preventDefault();
            }}
            onFocusOutside={(event) => {
              if (isNotificationToastTarget(event.target)) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              if (query.trim()) {
                event.preventDefault();
                setQuery("");
                setPendingTargetId(null);
              }
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
            className="settings-panel fixed left-1/2 top-1/2 z-[71] flex h-[min(680px,86vh)] w-[min(820px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[28px] border border-line bg-panel text-ink shadow-float outline-none max-md:h-[min(92dvh,820px)] max-md:rounded-[24px]"
          >
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <Dialog.Title className="font-display text-[28px] leading-none tracking-[-0.01em] text-ink">
                {t("settings.title")}
              </Dialog.Title>
              <Dialog.Description className="sr-only">{t("settings.description")}</Dialog.Description>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={t("settings.close")}
                  title={t("settings.close")}
                  className="focus-aura inline-flex size-9 shrink-0 items-center justify-center rounded-[11px] text-ink-secondary transition-colors hover:bg-inset hover:text-ink"
                >
                  <X className="size-[18px]" aria-hidden />
                </button>
              </Dialog.Close>
            </header>

            <Tabs
              value={tab}
              onValueChange={(value) => {
                setAddOpen(false);
                setQuery("");
                setPendingTargetId(null);
                setTab(value);
              }}
              orientation={isMobile ? "horizontal" : "vertical"}
              className="flex min-h-0 flex-1 flex-col gap-0 md:flex-row"
            >
              <aside className="flex shrink-0 flex-col gap-2 overflow-x-hidden border-b border-line bg-inset/50 p-2.5 md:w-[208px] md:border-b-0 md:border-r md:p-3">
                <Input
                  inputRef={searchRef}
                  inputSize="sm"
                  leading={<Search />}
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  placeholder={t("settings.searchPlaceholder")}
                  aria-label={t("settings.searchLabel")}
                  trailing={
                    <kbd className="hidden rounded-[6px] border border-line-soft bg-inset px-1.5 py-0.5 font-mono text-[9px] font-medium text-ink-muted md:inline-flex">
                      {shortcut}
                    </kbd>
                  }
                />
                <TabsList className="scrollbar-none flex w-full items-center gap-1 overflow-x-auto rounded-none border-0 bg-transparent p-0 md:flex-col md:items-stretch md:gap-1 md:overflow-visible">
                  {tabMeta.map(({ value, label, icon: Icon }) => (
                    <TabsTrigger
                      key={value}
                      value={value}
                      className="flex flex-none items-center gap-2 rounded-[12px] px-3 py-2.5 text-[12.5px] md:flex-none md:justify-start"
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
                      {value === "extensions" && extensions.length > 0 && (
                        <span className="ml-auto hidden h-5 min-w-5 shrink-0 items-center justify-center rounded-[7px] bg-inset px-1.5 font-mono text-[9.5px] font-semibold text-ink-muted md:inline-flex">
                          {extensions.length}
                        </span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </aside>

              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div ref={contentRef} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
                  {query.trim() ? (
                    <div className="p-4 outline-none sm:p-5">
                      <SectionLabel>{t("settings.searchResults")}</SectionLabel>
                      {searchResults.length === 0 ? (
                        <p className="mt-4 text-[12.5px] text-ink-muted">{t("settings.searchEmpty")}</p>
                      ) : (
                        <div className="mt-3 space-y-5">
                          {searchResults.map((group) => {
                            const meta = tabMeta.find((m) => m.value === group.tab);
                            const Icon = meta?.icon;
                            return (
                              <div key={group.tab}>
                                <SectionLabel>{group.label}</SectionLabel>
                                <div className="mt-2 space-y-1">
                                  {group.entries.map((entry) => (
                                    <button
                                      key={entry.id}
                                      type="button"
                                      onClick={() => selectResult(entry)}
                                      className="focus-aura flex w-full items-center gap-2.5 rounded-[12px] border border-transparent px-2.5 py-2 text-left transition-colors hover:border-line-soft hover:bg-inset/70"
                                    >
                                      {Icon && <Icon className="size-3.5 shrink-0 text-ink-muted" aria-hidden />}
                                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">
                                        {entry.title}
                                      </span>
                                      <span className="shrink-0 font-mono text-[9.5px] text-ink-muted">
                                        {group.label}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* ------------------------------ Profile ------------------------------ */}
                      <TabsContent value="profile" className="min-w-0 p-4 outline-none sm:p-5">
                        <ProfileTab onClose={() => setOpen(false)} />
                      </TabsContent>

                      {/* ------------------------------ Appearance --------------------------- */}
                      <TabsContent value="appearance" className="min-w-0 p-4 outline-none sm:p-5">
                        <AppearanceTab />
                      </TabsContent>

                      {/* ------------------------------ Notifications ------------------------------ */}
                      <TabsContent value="notifications" className="min-w-0 p-4 outline-none sm:p-5">
                        <NotificationsTab />
                      </TabsContent>

                      {/* ------------------------------ Accounts ----------------------------- */}
                      <TabsContent value="accounts" className="min-w-0 p-4 outline-none sm:p-5">
                        <AccountsTab onGoToExtensions={() => setTab("extensions")} />
                      </TabsContent>

                      {/* ------------------------------ Extensions -------------------------- */}
                      <TabsContent value="extensions" className="min-w-0 p-4 outline-none sm:p-5">
                        <div className="space-y-5">
                          <TabHeader>{t("settings.tabExtensions")}</TabHeader>

                          <section data-setting-id="setting-add-extension" className="scroll-mt-4">
                            <Button
                              variant="secondary"
                              size="sm"
                              data-settings-import
                              aria-expanded={addOpen}
                              className="h-9 gap-1.5 rounded-[12px] px-3 text-[12.5px]"
                              onClick={(event) => {
                                importTriggerRef.current = event.currentTarget;
                                setAddOpen(true);
                              }}
                            >
                              <Plus className="size-4" aria-hidden />
                              {t("settings.addExtension")}
                            </Button>

                            <AddExtensionDialog
                              open={addOpen}
                              onOpenChange={setAddOpen}
                              onSelectManifest={(ext) => {
                                setAddOpen(false);
                                confirmReturnRef.current = {
                                  element: importTriggerRef.current,
                                  selector: "[data-settings-import]",
                                };
                                setPending(ext);
                              }}
                              onInstalled={() => setAddOpen(false)}
                            />

                            {importError && (
                              <p
                                role="alert"
                                className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-1.5 text-[11px] leading-snug text-error"
                              >
                                {importError}
                              </p>
                            )}
                          </section>

                          {extensions.length > 0 && (
                            <section data-setting-id="setting-installed" className="scroll-mt-4 space-y-2">
                              {extensions.map((ext) => (
                                <ExtensionRow
                                  key={ext.manifest.id}
                                  ext={ext}
                                  onRequestRemove={(target, trigger) => {
                                    confirmReturnRef.current = { element: trigger, selector: null };
                                    setPendingRemove(target);
                                  }}
                                />
                              ))}
                            </section>
                          )}

                        </div>
                      </TabsContent>

                      {/* ------------------------------ Features ----------------------------- */}
                      <TabsContent value="features" className="min-w-0 p-4 outline-none sm:p-5">
                        <FeaturesTab />
                      </TabsContent>

                      {/* ---------------------------- Performance ---------------------------- */}
                      <TabsContent value="performance" className="min-w-0 p-4 outline-none sm:p-5">
                        <PerformanceSettings />
                      </TabsContent>

                      {/* ------------------------------- About -------------------------------- */}
                      <TabsContent value="about" className="min-w-0 p-4 outline-none sm:p-5">
                        <AboutTab />
                      </TabsContent>
                    </>
                  )}
                </div>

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
                      ? t("settings.installBridge", { endpoint: pending.manifest.endpoint ?? DEFAULT_EXTENSION_ENDPOINT })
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
