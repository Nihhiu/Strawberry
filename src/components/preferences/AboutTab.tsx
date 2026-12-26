import { useEffect, useState } from "react";
import {
  Code2,
  ExternalLink,
  Heart,
  MessageSquarePlus,
  RefreshCw,
  Scale,
} from "lucide-react";
import { ABOUT_LINKS, getAppVersion } from "../../lib/about";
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

  useEffect(() => {
    let active = true;
    void getAppVersion().then((nativeVersion) => {
      if (active) setVersion(nativeVersion);
    });
    return () => {
      active = false;
    };
  }, []);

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
        <p className="text-[12px] leading-snug text-ink-muted">
          {t("settings.aboutUpdatesDesc")}
        </p>
        <div className="mt-3">
          <ExternalButton
            label={t("settings.aboutReleases")}
            href={ABOUT_LINKS.releases}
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
