import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { useProfileStore } from "../../lib/profile";

const LANGUAGES = [
  { id: "pt", native: "Português", locale: "PT-PT", key: "prefs.languagePt" as const },
  { id: "en", native: "English", locale: "EN", key: "prefs.languageEn" as const },
] as const;

/** Seletor PT-PT / EN partilhado entre onboarding e Settings. */
export function LanguagePicker({
  compact = false,
  hideLabel = false,
}: {
  compact?: boolean;
  hideLabel?: boolean;
}) {
  const { t } = useI18n();
  const language = useProfileStore((s) => s.language);
  const setLanguage = useProfileStore((s) => s.setLanguage);

  return (
    <div className="space-y-2">
      {(hideLabel || !compact) && (
        <div>
          {!hideLabel && <p className="text-[13px] font-semibold text-ink">{t("prefs.languageLabel")}</p>}
          {!compact && (
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
              {t("prefs.languageHelper")}
            </p>
          )}
        </div>
      )}
      <div role="group" aria-label={t("prefs.languageLabel")} className="grid grid-cols-2 gap-2">
        {LANGUAGES.map((item) => {
          const active = language === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setLanguage(item.id)}
              className={cn(
                "focus-aura flex items-center justify-between gap-2 rounded-[14px] border px-3.5 text-left transition-all duration-150",
                compact ? "py-2.5" : "py-3",
                active
                  ? "border-berry/45 bg-berry/[0.06] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent-berry)_24%,transparent)]"
                  : "border-line bg-panel hover:border-line-soft hover:bg-inset/60",
              )}
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-ink">
                  {item.native}
                </span>
                <span className="mt-0.5 block text-[10.5px] text-ink-muted">{item.locale}</span>
              </span>
              {active && <Check className="size-4 shrink-0 text-berry" strokeWidth={2.4} aria-hidden />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
