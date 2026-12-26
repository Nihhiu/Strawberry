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

function SectionLabel({ children }: { children: string }) {
  return (
    <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
      {children}
    </p>
  );
}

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
    <div className="space-y-5">
      <div className="border-b border-line pb-3">
        <h3 className="font-display text-[24px] leading-none text-ink">{t("settings.tabAbout")}</h3>
      </div>

      <section
        data-setting-id="setting-about-version"
        className="flex scroll-mt-4 items-center gap-3.5"
      >
        <div className="flex size-14 shrink-0 items-center justify-center rounded-[18px] border border-line-soft bg-inset/60">
          <BrandMark size={36} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-display text-[20px] leading-none text-ink">Strawberry</p>
            <span className="rounded-full bg-inset px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
              v{version}
            </span>
          </div>
        </div>
      </section>

      <section
        data-setting-id="setting-about-project"
        className="scroll-mt-4 border-t border-line pt-5"
      >
        <SectionLabel>{t("settings.aboutProject")}</SectionLabel>
        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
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
      </section>

      <section
        data-setting-id="setting-about-updates"
        className="scroll-mt-4 border-t border-line pt-5"
      >
        <SectionLabel>{t("settings.aboutUpdates")}</SectionLabel>
        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
          {t("settings.aboutUpdatesDesc")}
        </p>
        <div className="mt-3">
          <ExternalButton
            label={t("settings.aboutReleases")}
            href={ABOUT_LINKS.releases}
            icon={RefreshCw}
          />
        </div>
      </section>

      <section
        data-setting-id="setting-about-support"
        className="scroll-mt-4 border-t border-line pt-5"
      >
        <SectionLabel>{t("settings.aboutSupport")}</SectionLabel>
        <p className="mt-2 text-[11.5px] leading-relaxed text-ink-secondary">
          {t("settings.aboutSupportDesc")}
        </p>
        <div className="mt-3">
          <ExternalButton
            label={t("settings.aboutLinktree")}
            href={ABOUT_LINKS.linktree}
            icon={Heart}
          />
        </div>
      </section>
    </div>
  );
}
