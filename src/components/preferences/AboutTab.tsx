import { useEffect, useRef, useState } from "react";
import {
  Check,
  Code2,
  ExternalLink,
  Heart,
  MessageSquarePlus,
  RefreshCw,
  Scale,
} from "lucide-react";
import { ABOUT_LINKS, getAppVersion } from "../../lib/about";
import { checkForAppUpdate, type AppUpdateCheck } from "../../lib/appUpdates";
import { useI18n } from "../../lib/i18n";
import { openExternalUrl } from "../../lib/links";
import { BrandMark } from "../ui/BrandMark";
import { Button } from "../ui/Button";
import { SettingsPage, SettingsSection } from "./SettingsLayout";

function ExternalButton({
  label,
  href,
  icon: Icon,
  variant = "secondary",
}: {
  label: string;
  href: string;
  icon: typeof Code2;
  variant?: "secondary" | "ghost";
}) {
  return (
    <Button
      variant={variant}
      size="sm"
      className="gap-1.5"
      onClick={() => void openExternalUrl(href)}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {label}
      <ExternalLink className="size-3 shrink-0 text-ink-muted" aria-hidden />
    </Button>
  );
}

/** Definições → Sobre: versão, projeto (GitHub/licença), atualizações e apoio. */
export function AboutTab() {
  const { t } = useI18n();
  const [version, setVersion] = useState(__APP_VERSION__);
  const [updateCheck, setUpdateCheck] = useState<AppUpdateCheck | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateError, setUpdateError] = useState(false);
  const versionRef = useRef(version);
  const mountedRef = useRef(true);

  useEffect(() => {
    versionRef.current = version;
  }, [version]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getAppVersion().then((nativeVersion) => {
      if (active) setVersion(nativeVersion);
    });
    return () => {
      active = false;
    };
  }, []);

  async function checkUpdates(manual: boolean) {
    setCheckingUpdates(true);
    if (manual) setUpdateError(false);
    try {
      const result = await checkForAppUpdate(versionRef.current);
      if (!mountedRef.current) return;
      setUpdateCheck(result);
      setUpdateError(false);
    } catch {
      if (!mountedRef.current) return;
      // A verificação automática (ao entrar no separador) é silenciosa; só um
      // pedido explícito do utilizador mostra o erro.
      if (manual) {
        setUpdateCheck(null);
        setUpdateError(true);
      }
    } finally {
      if (mountedRef.current) setCheckingUpdates(false);
    }
  }

  // Verifica ao entrar no separador, tal como as extensões verificam ao abrir
  // as definições; o botão volta a verificar quando pedido.
  useEffect(() => {
    void checkUpdates(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateAvailable = updateCheck?.kind === "update-available" ? updateCheck : null;
  const upToDate = updateCheck?.kind === "up-to-date";

  return (
    <SettingsPage title={t("settings.tabAbout")} settingId="setting-about">
      <SettingsSection settingId="setting-about-version">
        <div className="flex items-center gap-3.5">
          <div className="flex size-14 shrink-0 items-center justify-center rounded-[18px] border border-line-soft bg-inset/60">
            <BrandMark size={36} />
          </div>
          <div className="flex items-center gap-2">
            <p className="font-display text-[20px] leading-none text-ink">Strawberry</p>
            <span className="rounded-full bg-inset px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
              v{version}
            </span>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title={t("settings.aboutProject")} settingId="setting-about-project">
        <p className="text-[12px] leading-snug text-ink-muted">
          {t("settings.aboutProjectDesc")}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <ExternalButton
            label={t("settings.aboutGithub")}
            href={ABOUT_LINKS.repository}
            icon={Code2}
          />
          <ExternalButton
            label={t("settings.aboutIssues")}
            href={ABOUT_LINKS.issues}
            icon={MessageSquarePlus}
            variant="ghost"
          />
          <ExternalButton
            label={t("settings.aboutLicense")}
            href={ABOUT_LINKS.license}
            icon={Scale}
            variant="ghost"
          />
        </div>
      </SettingsSection>

      <SettingsSection title={t("settings.aboutUpdates")} settingId="setting-about-updates">
        {updateError ? (
          <p role="alert" className="text-[12px] leading-snug text-error">
            {t("settings.aboutUpdateError")}
          </p>
        ) : upToDate ? (
          <p className="flex items-center gap-1.5 text-[12px] leading-snug text-ink-muted">
            <Check className="size-3.5 shrink-0 text-success" strokeWidth={2.6} aria-hidden />
            {t("settings.aboutUpToDate", { version })}
          </p>
        ) : updateAvailable ? (
          <p className="text-[12px] leading-snug text-ink-muted">
            {t("settings.aboutUpdateAvailable", { version: updateAvailable.version })}
          </p>
        ) : updateCheck?.kind === "no-releases" ? (
          <p className="text-[12px] leading-snug text-ink-muted">
            {t("settings.aboutNoReleases")}
          </p>
        ) : (
          <p className="text-[12px] leading-snug text-ink-muted">{t("settings.aboutUpdatesDesc")}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={checkingUpdates}
            className="gap-1.5"
            onClick={() => void checkUpdates(true)}
          >
            {checkingUpdates ? (
              <RefreshCw className="size-3.5 shrink-0 animate-spin" aria-hidden />
            ) : upToDate ? (
              <Check className="size-3.5 shrink-0 text-success" strokeWidth={2.6} aria-hidden />
            ) : (
              <RefreshCw className="size-3.5 shrink-0" aria-hidden />
            )}
            {checkingUpdates ? t("settings.aboutCheckingUpdates") : t("settings.aboutCheckUpdates")}
          </Button>
          <ExternalButton
            label={t("settings.aboutReleases")}
            href={updateAvailable?.url ?? ABOUT_LINKS.releases}
            icon={RefreshCw}
          />
        </div>
      </SettingsSection>

      <SettingsSection title={t("settings.aboutSupport")} settingId="setting-about-support">
        <p className="text-[12px] leading-snug text-ink-muted">
          {t("settings.aboutSupportDesc")}
        </p>
        <div className="mt-3">
          <ExternalButton
            label={t("settings.aboutLinktree")}
            href={ABOUT_LINKS.linktree}
            icon={Heart}
          />
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
