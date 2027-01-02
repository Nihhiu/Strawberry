import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion, type Transition } from "motion/react";
import { AlertDialog, Dialog } from "radix-ui";
import {
  AlertCircle,
  AtSign,
  Bell,
  Check,
  Info,
  LoaderCircle,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Sparkles,
  SunMoon,
  Trash2,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { isAndroidRuntime } from "../../lib/platform";
import { useI18n } from "../../lib/i18n";
import { fadeTransition, reducedTransition } from "../../lib/messageMotion";
import { extensionDescription } from "../../lib/extensions/description";
import {
  fetchCatalog,
  findCatalogUpdates,
  OFFICIAL_CATALOG_URL,
  selectCatalogPackage,
  type CatalogEntry,
} from "../../lib/extensions/catalog";
import { detectHostTarget } from "../../lib/extensions/hostTarget";
import {
  androidNativeInstall,
  androidSidecarBlocked,
  nativeAndroidLocalBridgeDir,
} from "../../lib/extensions/nativeProviders";
import { downloadPackageBytes, installExtensionPackage } from "../../lib/extensions/install";
import { extensionInstallErrorText } from "../../lib/extensions/installErrorText";
import {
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
  isTauriRuntime,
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
import { TypingIndicatorSettings } from "../preferences/TypingIndicatorSettings";
import { LanguagePicker } from "../preferences/LanguagePicker";
import { NameField } from "../preferences/NameField";
import { NotificationSoundControls } from "../preferences/NotificationSoundControls";
import {
  PerformanceAppearanceSettings,
  PerformanceSystemSettings,
  SpellcheckUiLanguageSetting,
  requestPerformanceAdvancedOpen,
} from "../preferences/PerformanceSettings";
import { useFormattingSettings } from "../../lib/formattingSettings";
import { usePerformanceSettings } from "../../lib/performanceSettings";
import { SettingsPage, SettingsRow, SettingsSection } from "../preferences/SettingsLayout";
import { ChatLayoutPicker } from "../preferences/ChatLayoutPicker";
import { SidebarLayoutPicker } from "../preferences/SidebarLayoutPicker";
import { ThemePicker } from "../preferences/ThemePicker";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Switch } from "../ui/Switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/Tabs";
import { Dropdown, DropdownCheckboxItem, DropdownContent, DropdownLabel, DropdownTrigger } from "../ui/Dropdown";
import { ensureDictionaries, getDictionaryStatus } from "../../lib/spellcheck/engine";
import { useSpellcheckStore } from "../../lib/spellcheck/store";
import {
  DICTIONARY_IDS,
  DICTIONARY_LANGUAGES,
  type DictionaryId,
} from "../../lib/spellcheck/types";
import { useDictionaryStatuses, useSpellcheckSettings } from "../spellcheck/useSpellcheck";
import { languageLocale } from "../../lib/languages";

const TAB_ORDER = [
  "profile",
  "appearance",
  "notifications",
  "features",
  "accounts",
  "extensions",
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

/**
 * REGRA DA APP: não podem existir eyebrows em lado nenhum — nada de
 * micro-labels em maiúsculas com fonte mono e tracking largo por cima de
 * títulos ou secções. Usa sempre texto normal em caixa de frase.
 */

/** Perfil: nome, idioma e rever boas-vindas. */
function ProfileTab({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const resetOnboarding = useProfileStore((s) => s.resetOnboarding);

  return (
    <SettingsPage title={t("settings.tabProfile")} settingId="setting-profile">
      <SettingsSection title={t("prefs.nameLabel")} settingId="setting-profile-name">
        <NameField hideHelper hideLabel />
      </SettingsSection>
      <SettingsSection title={t("prefs.languageLabel")} settingId="setting-profile-language">
        <LanguagePicker compact hideLabel />
      </SettingsSection>
      <SettingsSection settingId="setting-profile-revisit">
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
      </SettingsSection>
    </SettingsPage>
  );
}

/** Aparência: tema, vidro, sidebar e desempenho visual. */
function AppearanceTab() {
  const { t } = useI18n();
  return (
    <SettingsPage title={t("settings.tabAppearance")} settingId="setting-appearance">
      <SettingsSection title={t("prefs.themeLabel")} settingId="setting-theme">
        <ThemePicker hideLabel />
      </SettingsSection>
      <SettingsSection title={t("prefs.glassLabel")} settingId="setting-glass">
        <GlassPicker hideLabel />
      </SettingsSection>
      <SettingsSection title={t("prefs.sidebarLabel")} settingId="setting-sidebar-layout">
        <SidebarLayoutPicker hideLabel />
      </SettingsSection>
      <SettingsSection title={t("prefs.chatLayoutLabel")} settingId="setting-chat-layout">
        <ChatLayoutPicker hideLabel />
      </SettingsSection>
      <SettingsSection title={t("settings.performance.master")} settingId="setting-performance">
        <PerformanceAppearanceSettings />
      </SettingsSection>
    </SettingsPage>
  );
}

/** Linha compacta de extensão: ícone, nome, versão, nº de contas e menu mínimo. */
function ExtensionRow({
  ext,
  updateVersion,
  updating,
  onUpdate,
  onRequestRemove,
}: {
  ext: InstalledExtension;
  updateVersion?: string;
  updating?: boolean;
  onUpdate?: () => void;
  onRequestRemove: (ext: InstalledExtension, trigger: HTMLElement) => void;
}) {
  const { t, language } = useI18n();
  const accountCount = useAppStore(
    (s) => s.accounts.filter((a) => a.extensionId === ext.manifest.id).length,
  );
  const [expanded, setExpanded] = useState(false);
  const description = extensionDescription(ext.manifest, language);
  const unsupportedOnAndroid = androidSidecarBlocked(ext.manifest, isAndroidRuntime());
  const nativeOnAndroid = androidNativeInstall(ext.manifest, isAndroidRuntime());
  // Com atualização disponível, em mobile as ações (Atualizar + contagem)
  // passam para uma segunda linha dentro do cabeçalho: inline, o botão +
  // chevron + lixeira esmagavam o nome da extensão até desaparecer (320px).
  const hasUpdate = Boolean(updateVersion && onUpdate);

  return (
    <AccordionCard
      settingId={`setting-ext-${ext.manifest.id}`}
      open={expanded}
      onOpenChange={setExpanded}
      toggleAriaLabel={t("settings.detailsAria", { name: ext.manifest.platform.name })}
      toggleTitle={t("settings.details")}
      headerClassName={hasUpdate ? "max-sm:flex-wrap max-sm:gap-y-2" : undefined}
      header={
        <>
          <ExtensionIcon manifest={ext.manifest} size={32} rounded="soft" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-ink">
              {ext.manifest.platform.name}
            </p>
            <p className="whitespace-nowrap font-mono text-[10px] text-ink-muted">
              v{ext.manifest.version}
              {updateVersion ? ` → v${updateVersion}` : ""}
            </p>
          </div>
        </>
      }
      actions={
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5",
            hasUpdate && "max-sm:order-5 max-sm:basis-full max-sm:shrink max-sm:pl-[42px]",
          )}
        >
          {updateVersion && onUpdate ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={updating || unsupportedOnAndroid}
              title={unsupportedOnAndroid ? t("catalog.androidUnsupportedDesc") : undefined}
              onClick={onUpdate}
              className="h-8 gap-1 rounded-[9px] px-2 text-[10.5px]"
            >
              {updating ? (
                <LoaderCircle className="size-3 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="size-3" aria-hidden />
              )}
              {updating ? t("catalog.updating") : t("catalog.update")}
            </Button>
          ) : null}
          {accountCount > 0 ? (
            <span className="shrink-0 rounded-full bg-inset px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-ink-muted">
              {accountCount}
            </span>
          ) : null}
        </span>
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
      {unsupportedOnAndroid && (
        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-warning">
          <Smartphone className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t("catalog.androidUnsupportedDesc")}</span>
        </p>
      )}
      {nativeOnAndroid && (
        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-secondary">
          <Smartphone className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t("catalog.androidNativeDesc")}</span>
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
  const keepRunningInBackground = useNotificationsStore((s) => s.keepRunningInBackground);
  const setKeepRunningInBackground = useNotificationsStore((s) => s.setKeepRunningInBackground);
  const showPreview = useNotificationsStore((s) => s.showPreview);
  const setShowPreview = useNotificationsStore((s) => s.setShowPreview);
  const badgeEnabled = useNotificationsStore((s) => s.badgeEnabled);
  const setBadgeEnabled = useNotificationsStore((s) => s.setBadgeEnabled);
  const suspendInBackground = usePerformanceSettings((s) => s.suspendBridgesInBackground);
  const setPerformanceSetting = usePerformanceSettings((s) => s.setSetting);
  const osSupported = supportsOsNotifications();
  const badgeSupported = isTauriRuntime();
  const backgroundSupported = isTauriRuntime() && !isAndroidRuntime();
  const [osDenied, setOsDenied] = useState(false);
  const enableOsNotifications = () => {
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
  };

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
    <SettingsPage
      title={t("settings.tabNotifications")}
      settingId="setting-notifications"
    >
      <SettingsSection title={t("settings.notifSectionAlerts")}>
        <SettingsRow
          settingId="setting-notifications-master"
          title={t("settings.notifMaster")}
          description={t("settings.notifMasterDesc")}
          trailing={
            <Switch
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label={t("settings.notifMaster")}
            />
          }
        />
        <SettingsRow
          settingId="setting-notifications-os"
          title={t("settings.notifOs")}
          description={t("settings.notifOsDesc")}
          trailing={
            <Switch
              checked={osEnabled}
              disabled={!osSupported}
              aria-label={t("settings.notifOs")}
              onCheckedChange={(v) => {
                if (!v) {
                  setOsEnabled(false);
                  return;
                }
                enableOsNotifications();
              }}
            />
          }
        >
          {!osSupported ? (
            <p className="mt-1 text-[11px] text-ink-muted">{t("settings.notifOsBrowser")}</p>
          ) : osDenied ? (
            <p className="mt-1 text-[11px] text-ink-muted">{t("settings.notifOsBlocked")}</p>
          ) : null}
        </SettingsRow>
        <SettingsRow
          settingId="setting-notifications-preview"
          title={t("settings.notifPreview")}
          description={t("settings.notifPreviewDesc")}
          trailing={
            <Switch
              checked={showPreview}
              onCheckedChange={setShowPreview}
              aria-label={t("settings.notifPreview")}
            />
          }
        />
        <SettingsRow
          settingId="setting-notifications-badge"
          title={t("settings.notifBadge")}
          description={t("settings.notifBadgeDesc")}
          trailing={
            <Switch
              checked={badgeEnabled && badgeSupported}
              disabled={!badgeSupported}
              onCheckedChange={setBadgeEnabled}
              aria-label={t("settings.notifBadge")}
            />
          }
        >
          {!badgeSupported ? (
            <p className="mt-1 text-[11px] text-ink-muted">{t("settings.notifBadgeBrowser")}</p>
          ) : null}
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={t("settings.notifSectionBackground")}>
        <SettingsRow
          settingId="setting-notifications-background"
          title={t("settings.notifBackground")}
          description={t("settings.notifBackgroundDesc")}
          trailing={
            <Switch
              checked={keepRunningInBackground && backgroundSupported}
              disabled={!backgroundSupported}
              onCheckedChange={setKeepRunningInBackground}
              aria-label={t("settings.notifBackground")}
            />
          }
        >
          {!backgroundSupported ? (
            <p className="mt-1 text-[11px] text-ink-muted">
              {t("settings.notifBackgroundBrowser")}
            </p>
          ) : keepRunningInBackground && (suspendInBackground || !osEnabled) ? (
            <div className="mt-2 space-y-2">
              {suspendInBackground ? (
                <>
                  <p className="text-[11.5px] leading-relaxed text-warning">
                    {t("settings.notifBackgroundSuspendWarning")}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPerformanceSetting("suspendBridgesInBackground", false)}
                  >
                    {t("settings.notifBackgroundDisableSuspend")}
                  </Button>
                </>
              ) : null}
              {!osEnabled ? (
                <>
                  <p className="text-[11.5px] leading-relaxed text-warning">
                    {t("settings.notifBackgroundOsWarning")}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={enableOsNotifications}
                  >
                    {t("settings.notifBackgroundEnableOs")}
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title={t("settings.notifSectionSound")}>
        <div data-setting-id="setting-notifications-sound" className="scroll-mt-4">
          <p className="text-[13px] font-semibold text-ink">{t("settings.notifSound")}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">
            {t("settings.notifSoundDesc")}
          </p>
          <NotificationSoundControls className="mt-3" />
        </div>
        <div className="mt-4 border-t border-line pt-4">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void testNotification(t("settings.notifTestTitle"), t("settings.notifTestBody"))
            }
          >
            {t("settings.notifTest")}
          </Button>
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}

/** Funcionalidades: escrita, envio, confirmações de leitura, imagens e aplicação. */
function FormattingCheckSettings() {
  const { t } = useI18n();
  const checked = useFormattingSettings((state) => state.formattingCheck);
  const setChecked = useFormattingSettings((state) => state.setFormattingCheck);
  return (
    <SettingsRow
      title={t("settings.formattingCheck")}
      description={t("settings.formattingCheckDesc")}
      trailing={
        <Switch
          checked={checked}
          onCheckedChange={setChecked}
          aria-label={t("settings.formattingCheck")}
        />
      }
    />
  );
}

function FeaturesTab() {
  const { t, language } = useI18n();
  const { enabled, activeIds } = useSpellcheckSettings();
  const statuses = useDictionaryStatuses();
  const setEnabled = useSpellcheckStore((s) => s.setEnabled);
  const dictionaries = useSpellcheckStore((s) => s.dictionaries);
  const toggleDictionary = useSpellcheckStore((s) => s.toggleDictionary);
  const [lockedHint, setLockedHint] = useState(false);
  const hintTimerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(hintTimerRef.current);
    },
    [],
  );

  // Prefetch active dictionaries while the settings tab is open. Statuses are
  // deliberately not dependencies: an error must wait for an explicit retry.
  useEffect(() => {
    if (!enabled) return;
    const needed = activeIds.filter((id) => {
      const status = getDictionaryStatus(id);
      return status !== "ready" && status !== "loading";
    });
    if (needed.length === 0) return;
    void ensureDictionaries(needed).catch(() => {
      // Failure is surfaced in the dictionary section with a retry action.
    });
  }, [enabled, activeIds]);

  const activeCount = DICTIONARY_IDS.reduce(
    (count, id) => count + (dictionaries[id] ? 1 : 0),
    0,
  );
  // A → Z pelo nome visível traduzido, no locale da língua atual.
  const sortedDictionaries = [...DICTIONARY_LANGUAGES].sort((a, b) =>
    t(a.labelKey).localeCompare(t(b.labelKey), languageLocale(language)),
  );
  const activeDictionaries = sortedDictionaries.filter((item) => dictionaries[item.id]);
  const loadingDictionaries = activeDictionaries.filter(
    (item) => activeIds.includes(item.id) && statuses[item.id] === "loading",
  );
  const failedDictionaries = activeDictionaries.filter(
    (item) => activeIds.includes(item.id) && statuses[item.id] === "error",
  );

  function showLockedHint() {
    setLockedHint(true);
    window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setLockedHint(false), 2400);
  }

  function handleToggle(id: DictionaryId) {
    if (dictionaries[id] && activeCount <= 1) {
      showLockedHint();
      return;
    }
    toggleDictionary(id);
  }

  function retryDownloads() {
    const failedIds = activeIds.filter((id) => getDictionaryStatus(id) === "error");
    if (failedIds.length === 0) return;
    void ensureDictionaries(failedIds).catch(() => {
      // The failure state and retry button stay visible.
    });
  }

  return (
    <SettingsPage title={t("settings.tabFeatures")} settingId="setting-features">
      <SettingsSection title={t("settings.spellSection")} settingId="setting-spellcheck">
        <FormattingCheckSettings />
        <SettingsRow
          title={t("settings.spellMaster")}
          description={t("settings.spellMasterDesc")}
          trailing={
            <Switch
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label={t("settings.spellMaster")}
            />
          }
        />
        <SpellcheckUiLanguageSetting />
        <div
          data-setting-id="setting-spellcheck-dictionaries"
          className={cn(
            "mt-4 scroll-mt-4 border-t border-line pt-4 transition-opacity duration-200",
            !enabled && "opacity-55",
          )}
        >
          <p className="text-[13px] font-semibold text-ink">{t("settings.spellDictionaries")}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {activeDictionaries.map((item) => {
              const locked = activeCount <= 1;
              const label = t(item.labelKey);
              const status = statuses[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed="true"
                  aria-label={t("settings.spellRemoveDictionary", { language: label })}
                  aria-disabled={!enabled || locked || undefined}
                  aria-busy={status === "loading" || undefined}
                  disabled={!enabled}
                  onClick={() => handleToggle(item.id)}
                  className={cn(
                    "focus-aura group inline-flex items-center gap-2 rounded-[14px] border border-berry/45 bg-berry/[0.06] px-3 py-2.5 text-left shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)] transition-all duration-150 hover:border-berry/60",
                    !enabled && "cursor-not-allowed",
                    enabled && locked && "cursor-default",
                  )}
                >
                  <span className="text-[13px] font-semibold leading-snug text-ink">{label}</span>
                  <span className="text-[10.5px] font-medium leading-none text-ink-muted">
                    {item.code}
                  </span>
                  {status === "loading" && (
                    <LoaderCircle
                      className="size-3.5 shrink-0 animate-spin text-ink-secondary"
                      strokeWidth={2}
                      aria-hidden
                    />
                  )}
                  {status === "error" && (
                    <AlertCircle
                      className="size-3.5 shrink-0 text-warning"
                      strokeWidth={2}
                      aria-hidden
                    />
                  )}
                  <X
                    className="size-3.5 shrink-0 text-ink-muted transition-colors duration-150 group-hover:text-berry"
                    strokeWidth={2.2}
                    aria-hidden
                  />
                </button>
              );
            })}
            <Dropdown>
              <DropdownTrigger
                disabled={!enabled}
                className={cn(
                  "rounded-[14px] border-dashed px-3 py-2.5 text-[13px] font-semibold text-ink-secondary hover:text-ink",
                  !enabled && "cursor-not-allowed",
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Plus className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
                  {t("settings.spellAddDictionary")}
                </span>
              </DropdownTrigger>
              <DropdownContent
                align="start"
                className="w-[260px] min-w-0 max-w-[calc(100vw-2rem)]"
              >
                <DropdownLabel>{t("settings.spellAvailableLanguages")}</DropdownLabel>
                {sortedDictionaries.map((item) => (
                  <DropdownCheckboxItem
                    key={item.id}
                    checked={dictionaries[item.id]}
                    description={item.code}
                    onCheckedChange={() => handleToggle(item.id)}
                    onSelect={(event) => event.preventDefault()}
                  >
                    {t(item.labelKey)}
                  </DropdownCheckboxItem>
                ))}
              </DropdownContent>
            </Dropdown>
          </div>
          <p className="mt-2.5 text-[11.5px] leading-snug text-ink-muted">
            {t("settings.spellHelper")}
          </p>
          {enabled && loadingDictionaries.length > 0 && (
            <p
              className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-snug text-ink-secondary"
              role="status"
            >
              <LoaderCircle
                className="mt-[1px] size-3.5 shrink-0 animate-spin"
                strokeWidth={2}
                aria-hidden
              />
              <span>
                {t("settings.spellDownloading", {
                  languages: loadingDictionaries.map((item) => t(item.labelKey)).join(", "),
                })}
              </span>
            </p>
          )}
          {enabled && failedDictionaries.length > 0 && (
            <div
              className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5"
              role="alert"
            >
              <p className="flex items-start gap-1.5 text-[11.5px] leading-snug text-warning">
                <AlertCircle
                  className="mt-[1px] size-3.5 shrink-0"
                  strokeWidth={2}
                  aria-hidden
                />
                <span>
                  {t("settings.spellDownloadFailed", {
                    languages: failedDictionaries.map((item) => t(item.labelKey)).join(", "),
                  })}
                </span>
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="h-7 rounded-[9px] px-2.5 text-[11.5px]"
                onClick={retryDownloads}
              >
                {t("settings.spellRetry")}
              </Button>
            </div>
          )}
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
      </SettingsSection>

      <SettingsSection title={t("settings.messagesSection")} settingId="setting-messages">
        <SendDelaySettings />
        <ReadReceiptsSettings />
        <TypingIndicatorSettings />
      </SettingsSection>

      <SettingsSection title={t("settings.mediaSection")} settingId="setting-images">
        <ImageCompressionSettings />
      </SettingsSection>

      <SettingsSection
        title={t("settings.performance.systemSection")}
        settingId="setting-performance-system"
      >
        <PerformanceSystemSettings />
      </SettingsSection>
    </SettingsPage>
  );
}

/** Efeitos de navegação do painel ativo: repor o scroll e focar/realçar um
 *  resultado de pesquisa assim que o painel entra (depois do fade-out do
 *  anterior), sem provocar deslocamento visível durante a transição. */
function SettingsPanelEffects({
  contentRef,
  pendingTargetId,
  onTargetHandled,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  pendingTargetId: string | null;
  onTargetHandled: () => void;
}) {
  const isInitialMount = useRef(true);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
    isInitialMount.current = true;
    return () => {
      isInitialMount.current = false;
    };
  }, [contentRef]);

  useEffect(() => {
    if (!pendingTargetId) return;
    const frame = window.requestAnimationFrame(() => {
      const target = [...(contentRef.current?.querySelectorAll<HTMLElement>("[data-setting-id]") ?? [])]
        .find((node) => node.dataset.settingId === pendingTargetId);
      if (target) {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({
          behavior: isInitialMount.current || reduce ? "auto" : "smooth",
          block: "center",
        });
        document
          .querySelectorAll<HTMLElement>("[data-setting-highlight]")
          .forEach((node) => delete node.dataset.settingHighlight);
        target.dataset.settingHighlight = "true";
        if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => {
          delete target.dataset.settingHighlight;
        }, 1400);
      }
      isInitialMount.current = false;
      onTargetHandled();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingTargetId, contentRef, onTargetHandled]);

  return null;
}

/**
 * Settings dialog (Radix Dialog): Perfil + Aparência + Notificações +
 * Funcionalidades + Contas + Extensões + Sobre, com pesquisa local. O
 * separador por defeito é `profile`.
 */
export function SettingsDialog() {
  const { t, language } = useI18n();
  const open = useAppStore((s) => s.extensionsOpen);
  const setOpen = useAppStore((s) => s.setExtensionsOpen);
  const extensions = useAppStore((s) => s.extensions);
  const installExtension = useAppStore((s) => s.installExtension);
  const removeExtension = useAppStore((s) => s.removeExtension);
  const disconnectExtensionAccounts = useAppStore((s) => s.disconnectExtensionAccounts);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const tabsListRef = useRef<HTMLDivElement>(null);
  const importTriggerRef = useRef<HTMLElement | null>(null);
  const [tab, setTab] = useState<string>("profile");
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pendingTargetId, setPendingTargetId] = useState<string | null>(null);
  const [pending, setPending] = useState<InstalledExtension | null>(null);
  const [pendingRemove, setPendingRemove] = useState<InstalledExtension | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Record<string, { version: string; entry: CatalogEntry }>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updatesChecked, setUpdatesChecked] = useState(false);
  const checkingUpdatesRef = useRef(false);
  const [updateMessage, setUpdateMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const reduceMotion = useReducedMotion() ?? false;
  const exitTransition: Transition = reduceMotion
    ? reducedTransition()
    : { duration: 0.18, ease: "easeIn" };
  const panelMotion = {
    initial: { opacity: 0 },
    animate: {
      opacity: 1,
      transition: reduceMotion ? reducedTransition() : fadeTransition(0.22),
    },
    exit: { opacity: 0, transition: exitTransition },
  };
  const wasOpenRef = useRef(false);
  const confirmReturnRef = useRef<{ element: HTMLElement | null; selector: string | null } | null>(null);

  useEffect(() => subscribeSettingsTab(setTab), []);

  // Em mobile os separadores são uma faixa horizontal com scroll: manter o
  // separador ativo visível (centrado) quando muda por clique, pesquisa ou
  // navegação programática, para nunca ficar "fora" sem se perceber onde está.
  useEffect(() => {
    if (!open || !isMobile) return;
    const list = tabsListRef.current;
    const active = list?.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
    if (!list || !active) return;
    const target = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2;
    list.scrollTo({
      left: Math.max(0, target),
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [open, tab, isMobile, reduceMotion]);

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
      { value: "features", label: t("settings.tabFeatures"), icon: Sparkles },
      { value: "accounts", label: t("settings.tabAccounts"), icon: AtSign },
      { value: "extensions", label: t("settings.tabExtensions"), icon: Puzzle },
      { value: "about", label: t("settings.tabAbout"), icon: Info },
    ],
    [t],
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
        id: "appearance-chat-layout",
        tab: "appearance",
        title: t("prefs.chatLayoutLabel"),
        keywords: "mensagens messages chat bolhas bubbles discord layout agrupado",
        targetId: "setting-chat-layout",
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
        id: "notifications-background",
        tab: "notifications",
        title: t("settings.notifBackground"),
        keywords:
          "segundo plano background executar fechar janela fechada closed bandeja tray minimizar minimize sair quit notificacoes notifications",
        targetId: "setting-notifications-background",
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
          "funcionalidades features escrita writing ortografia spellcheck dicionario dictionary desempenho performance segundo plano background memoria memory",
        targetId: "setting-features",
      },
      {
        id: "setting-spellcheck",
        tab: "features",
        title: t("settings.spellMaster"),
        keywords:
          "dicionario dicionarios dictionary ortografia corretor verificacao ortografica spellcheck spell check escrever escrita writing portugues portuguese ingles english espanhol spanish frances french alemao german italiano italian neerlandes dutch polaco polish sugestoes suggestions",
        targetId: "setting-spellcheck",
      },
      {
        id: "setting-spellcheck-dictionaries",
        tab: "features",
        title: t("settings.spellDictionaries"),
        keywords:
          "dicionario dicionarios dictionary portugues portuguese ingles english espanhol spanish frances french alemao german italiano italian neerlandes dutch polaco polish pt pt-pt en es fr de it nl pl idiomas languages idioma language spelling ortografia",
        targetId: "setting-spellcheck-dictionaries",
      },
      {
        id: "setting-send-delay",
        tab: "features",
        title: t("settings.messagesSection"),
        keywords:
          "mensagens messages envio sending envio atrasado delayed send juntar join anular undo cancelar cancel contagem countdown pausa pause segundos seconds",
        targetId: "setting-send-delay",
      },
      {
        id: "setting-undo-send",
        tab: "features",
        title: t("settings.sendDelayLabel"),
        keywords:
          "atraso envio delay send anular undo atrasado delayed segundos seconds 5 10 20 imediato immediate cancelar editar tempo",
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
        id: "setting-typing-indicator",
        tab: "features",
        title: t("settings.sendTypingLabel"),
        keywords:
          "escrita escrita a escrever typing indicator indicador composing presenca presence escrever writing",
        targetId: "setting-typing-indicator",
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
        tab: "appearance",
        title: t("settings.performance.master"),
        keywords:
          "desempenho performance otimizacao optimization ram memoria memory efeitos effects visual lento slow fraco weak pc computador aparencia appearance",
        targetId: "setting-performance",
      },
      {
        id: "setting-performance-refraction",
        tab: "appearance",
        title: t("settings.performance.refraction"),
        keywords:
          "refracao refraction liquido liquid vidro glass filtro filter svg efeitos effects visual",
        targetId: "setting-performance-refraction",
      },
      {
        id: "setting-performance-backdrop-blur",
        tab: "appearance",
        title: t("settings.performance.backdropBlur"),
        keywords:
          "desfoque desfoques blur backdrop-filter fundo background vidro glass efeitos effects pesado heavy",
        targetId: "setting-performance-backdrop-blur",
      },
      {
        id: "setting-performance-ambient-animations",
        tab: "appearance",
        title: t("settings.performance.ambientAnimations"),
        keywords:
          "animações animacoes ambient animations blobs loops decorativas decorative efeitos effects",
        targetId: "setting-performance-ambient-animations",
      },
      {
        id: "setting-performance-typing-glow",
        tab: "appearance",
        title: t("settings.performance.typingGlow"),
        keywords:
          "brilho glow digitacao typing campos text fields efeitos effects animacoes animations",
        targetId: "setting-performance-typing-glow",
      },
      {
        id: "setting-performance-spellcheck-ui",
        tab: "features",
        title: t("settings.performance.spellcheckUiLanguage"),
        keywords:
          "spellcheck ortografia dicionario dictionary idioma language interface ui escrita writing",
        targetId: "setting-performance-spellcheck-ui",
      },
      {
        id: "setting-performance-suspend-background",
        tab: "features",
        title: t("settings.performance.suspendBackground"),
        keywords:
          "suspender suspend contas accounts segundo plano background oculta hidden minimizada minimized notificacoes notifications mensagens messages",
        targetId: "setting-performance-suspend-background",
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
  }, [extensions, language, t]);

  async function refreshUpdates(manual: boolean) {
    // Uma verificação de cada vez: abrir o painel e mudar de separador em
    // sequência não dispara pedidos sobrepostos que se atropelam.
    if (checkingUpdatesRef.current) return;
    checkingUpdatesRef.current = true;
    setCheckingUpdates(true);
    if (manual) setUpdateMessage(null);
    try {
      const result = await fetchCatalog(OFFICIAL_CATALOG_URL);
      const installed = useAppStore.getState().extensions;
      const found = findCatalogUpdates(result.entries, installed);
      const next: Record<string, { version: string; entry: CatalogEntry }> = {};
      for (const [id, entry] of found) {
        if (entry.manifest) next[id] = { version: entry.manifest.version, entry };
      }
      setUpdates(next);
      // O estado da verificação vive no próprio botão "Updates" (check quando
      // está tudo atualizado, contador quando há updates) — sem banner verde.
      setUpdatesChecked(true);
    } catch {
      setUpdatesChecked(false);
      if (manual) setUpdateMessage({ kind: "error", text: t("catalog.errFetch") });
      // Falha transitória não apaga updates já conhecidos.
    } finally {
      checkingUpdatesRef.current = false;
      setCheckingUpdates(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void refreshUpdates(false);
    // Verifica o catálogo oficial/guardado ao abrir as definições (antes de o
    // utilizador chegar ao separador de extensões) e quando o número de
    // extensões instaladas muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, extensions.length]);

  async function onUpdateExtension(ext: InstalledExtension) {
    const update = updates[ext.manifest.id];
    const entry = update?.entry;
    const manifest = entry?.manifest;
    if (!entry || !manifest || updatingId) return;
    if (androidSidecarBlocked(ext.manifest, isAndroidRuntime())) {
      setUpdateMessage({ kind: "error", text: t("catalog.androidUnsupportedDesc") });
      return;
    }
    const nativeOnAndroid = androidNativeInstall(manifest, isAndroidRuntime());
    setUpdatingId(ext.manifest.id);
    setUpdateMessage(null);
    try {
      if (nativeOnAndroid) {
        // Nativo Android: sem download/extract — o host já tem o núcleo.
        installExtension({
          manifest: { ...manifest, localBridgeDir: nativeAndroidLocalBridgeDir(manifest.id) },
        });
      } else if (entry.kind === "remote" && manifest.endpoint) {
        installExtension({ manifest: { ...manifest, endpoint: manifest.endpoint } });
      } else if (entry.kind === "package") {
        const pkg = selectCatalogPackage(entry, await detectHostTarget());
        if (!pkg) {
          setUpdateMessage({ kind: "error", text: t("catalog.noPackageForPlatform") });
          return;
        }
        await installExtensionPackage(await downloadPackageBytes(pkg.url), {
          expectedId: manifest.id,
          expectedVersion: manifest.version,
          expectedSha256: pkg.sha256,
          beforeReplace: async () => {
            await disconnectExtensionAccounts(manifest.id);
          },
          install: installExtension,
        });
      } else {
        setUpdateMessage({
          kind: "error",
          text: entry.unavailableReason === "requer-pacote" ? t("catalog.needsPackage") : t("catalog.noEndpoint"),
        });
        return;
      }
      const text = t("catalog.updated", { name: manifest.name, version: manifest.version });
      setUpdates((prev) => {
        const next = { ...prev };
        delete next[manifest.id];
        return next;
      });
      toast.success(t("catalog.updatedToast"), { description: text });
      setUpdateMessage({ kind: "ok", text });
    } catch (err) {
      setUpdateMessage({ kind: "error", text: extensionInstallErrorText(err, t) });
    } finally {
      setUpdatingId(null);
    }
  }

  const searchResults = useMemo(() => {
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    const labels = Object.fromEntries(tabMeta.map((meta) => [meta.value, meta.label]));
    const bilingualTabLabels: Record<string, string> = {
      profile: "perfil profile",
      appearance:
        "aparencia appearance desempenho performance efeitos effects visual lento slow fraco weak pc computador",
      notifications: "notificacoes notifications som sound",
      accounts: "contas accounts",
      extensions: "extensoes extensions",
      features:
        "funcionalidades features escrita writing spellcheck desempenho performance segundo plano background memoria memory signal",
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
    setUpdateMessage(null);
    setUpdatesChecked(false);
    const frame = window.requestAnimationFrame(() => contentRef.current?.scrollTo({ top: 0 }));
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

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
    if (
      entry.targetId === "setting-performance-refraction" ||
      entry.targetId === "setting-performance-backdrop-blur" ||
      entry.targetId === "setting-performance-ambient-animations" ||
      entry.targetId === "setting-performance-typing-glow"
    ) {
      requestPerformanceAdvancedOpen();
    }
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
      if (androidSidecarBlocked(manifest, isAndroidRuntime())) {
        setImportError(t("catalog.androidUnsupportedDesc"));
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
    if (androidSidecarBlocked(pending.manifest, isAndroidRuntime())) {
      setImportError(t("catalog.androidUnsupportedDesc"));
      setPending(null);
      return;
    }
    installExtension(
      androidNativeInstall(pending.manifest, isAndroidRuntime())
        ? {
            manifest: {
              ...pending.manifest,
              localBridgeDir: nativeAndroidLocalBridgeDir(pending.manifest.id),
            },
          }
        : pending,
    );
    toast.success(t("settings.installedToast"), {
      description: t("settings.installedToastDesc", { name: pending.manifest.name }),
    });
    setPending(null);
  }

  // Só contam updates de extensões ainda instaladas (uma removida a meio não
  // deixa um contador fantasma no botão).
  const updateCount = extensions.filter((ext) => updates[ext.manifest.id]).length;
  const upToDate = updatesChecked && updateCount === 0;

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
                <TabsList
                  ref={tabsListRef}
                  className="scrollbar-none flex w-full items-center gap-1 overflow-x-auto overscroll-x-contain rounded-none border-0 bg-transparent p-0 md:flex-col md:items-stretch md:gap-1 md:overflow-visible"
                >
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
                  {/* Fade in/out sem deslocamento entre páginas de Settings,
                      ao mesmo ritmo da transição principal da app. */}
                  <AnimatePresence mode="wait" initial={false}>
                    {query.trim() ? (
                      <motion.div key="search" {...panelMotion} className="p-4 outline-none sm:p-5">
                        <SettingsPanelEffects
                          contentRef={contentRef}
                          pendingTargetId={pendingTargetId}
                          onTargetHandled={() => setPendingTargetId(null)}
                        />
                        <p className="text-[12px] font-semibold text-ink-muted">
                          {t("settings.searchResults")}
                        </p>
                        {searchResults.length === 0 ? (
                          <p className="mt-4 text-[12.5px] text-ink-muted">{t("settings.searchEmpty")}</p>
                        ) : (
                          <div className="mt-3 space-y-5">
                            {searchResults.map((group) => {
                              const meta = tabMeta.find((m) => m.value === group.tab);
                              const Icon = meta?.icon;
                              return (
                                <div key={group.tab}>
                                  <p className="text-[12px] font-semibold text-ink-muted">
                                    {group.label}
                                  </p>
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
                      </motion.div>
                    ) : (
                      <TabsContent key={tab} value={tab} forceMount asChild>
                        <motion.div {...panelMotion} className="min-w-0 p-4 outline-none sm:p-5">
                          <SettingsPanelEffects
                            contentRef={contentRef}
                            pendingTargetId={pendingTargetId}
                            onTargetHandled={() => setPendingTargetId(null)}
                          />
                          {tab === "profile" && <ProfileTab onClose={() => setOpen(false)} />}
                          {tab === "appearance" && <AppearanceTab />}
                          {tab === "notifications" && <NotificationsTab />}
                          {tab === "features" && <FeaturesTab />}
                          {tab === "accounts" && (
                            <AccountsTab onGoToExtensions={() => setTab("extensions")} />
                          )}
                          {tab === "about" && <AboutTab />}
                          {tab === "extensions" && (
                            <SettingsPage title={t("settings.tabExtensions")}>
                              <SettingsSection settingId="setting-add-extension">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                    variant="primary"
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
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={checkingUpdates || updatingId !== null}
                                    className="h-9 gap-1.5 rounded-[12px] px-3 text-[12.5px]"
                                    title={
                                      updateCount > 0
                                        ? t("catalog.updatesAvailable", { count: updateCount })
                                        : upToDate
                                          ? t("catalog.upToDate")
                                          : undefined
                                    }
                                    onClick={() => void refreshUpdates(true)}
                                  >
                                    {checkingUpdates ? (
                                      <RefreshCw className="size-3.5 animate-spin" aria-hidden />
                                    ) : upToDate ? (
                                      <Check className="size-3.5 text-success" strokeWidth={2.6} aria-hidden />
                                    ) : (
                                      <RefreshCw className="size-3.5" aria-hidden />
                                    )}
                                    {checkingUpdates ? t("catalog.checkingUpdates") : t("catalog.checkUpdates")}
                                    {updateCount > 0 && !checkingUpdates && (
                                      <span
                                        aria-hidden
                                        className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-berry px-1 font-mono text-[9px] font-semibold text-ink-on-accent"
                                      >
                                        {updateCount}
                                      </span>
                                    )}
                                    {updateCount > 0 ? (
                                      <span className="sr-only">
                                        {t("catalog.updatesAvailable", { count: updateCount })}
                                      </span>
                                    ) : upToDate ? (
                                      <span className="sr-only">{t("catalog.upToDate")}</span>
                                    ) : null}
                                  </Button>
                                </div>

                                {updateMessage && (
                                  <p
                                    role="status"
                                    className={cn(
                                      "mt-2 rounded-[10px] px-2.5 py-1.5 text-[11px] leading-relaxed",
                                      updateMessage.kind === "error"
                                        ? "bg-error-bg text-error"
                                        : "bg-success-bg text-success",
                                    )}
                                  >
                                    {updateMessage.text}
                                  </p>
                                )}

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
                              </SettingsSection>

                              {extensions.length === 0 ? (
                                <div className="rounded-[14px] border border-dashed border-line bg-inset/40 px-4 py-6 text-center">
                                  <p className="text-[12.5px] font-medium text-ink">
                                    {t("extensions.emptyTitle")}
                                  </p>
                                  <p className="mt-1 text-[11.5px] text-ink-muted">
                                    {t("extensions.emptyHint")}
                                  </p>
                                </div>
                              ) : (
                                <SettingsSection
                                  title={t("settings.installed", { count: extensions.length })}
                                  settingId="setting-installed"
                                >
                                  <div className="space-y-2">
                                    {extensions.map((ext) => (
                                      <ExtensionRow
                                        key={ext.manifest.id}
                                        ext={ext}
                                        updateVersion={updates[ext.manifest.id]?.version}
                                        updating={updatingId === ext.manifest.id}
                                        onUpdate={() => void onUpdateExtension(ext)}
                                        onRequestRemove={(target, trigger) => {
                                          confirmReturnRef.current = { element: trigger, selector: null };
                                          setPendingRemove(target);
                                        }}
                                      />
                                    ))}
                                  </div>
                                </SettingsSection>
                              )}
                            </SettingsPage>
                          )}
                        </motion.div>
                      </TabsContent>
                    )}
                  </AnimatePresence>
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
            <AlertDialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[81] max-h-[calc(100dvh-32px)] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-x-hidden overflow-y-auto rounded-[24px] border border-line bg-panel p-5 text-ink shadow-float outline-none sm:p-6">
              <AlertDialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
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
              <div className="mt-5 flex flex-wrap justify-end gap-2">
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
            <AlertDialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[81] max-h-[calc(100dvh-32px)] w-[min(460px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-x-hidden overflow-y-auto rounded-[24px] border border-line bg-panel p-5 text-ink shadow-float outline-none sm:p-6">
              <AlertDialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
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
              <div className="mt-5 flex flex-wrap justify-end gap-2">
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
