import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { isLanguage, LANGUAGES, languageLocale } from "../../lib/languages";
import { useProfileStore } from "../../lib/profile";
import {
  Dropdown,
  DropdownContent,
  DropdownLabel,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownTrigger,
} from "../ui/Dropdown";

/** Seletor de idioma em dropdown, partilhado entre onboarding e Settings. */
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
  const current = LANGUAGES.find((item) => item.id === language) ?? LANGUAGES[0];
  // A → Z pelo nome visível (autónimo), no locale da língua atual.
  const sortedLanguages = [...LANGUAGES].sort((a, b) =>
    a.nativeName.localeCompare(b.nativeName, languageLocale(language)),
  );

  return (
    <div className="space-y-2">
      {(!hideLabel || !compact) && (
        <div>
          {!hideLabel && <p className="text-[13px] font-semibold text-ink">{t("prefs.languageLabel")}</p>}
          {!compact && (
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-muted">
              {t("prefs.languageHelper")}
            </p>
          )}
        </div>
      )}
      <Dropdown>
        <DropdownTrigger
          className={cn("w-full", compact ? "py-2.5" : "py-3")}
          aria-label={t("prefs.languageLabel")}
        >
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold text-ink">
              {current.nativeName}
            </span>
            <span className="mt-0.5 block text-[10.5px] font-normal text-ink-muted">
              {current.code}
            </span>
          </span>
        </DropdownTrigger>
        <DropdownContent className="w-[240px] min-w-0 max-w-[calc(100vw-2rem)]">
          <DropdownLabel>{t("prefs.languageLabel")}</DropdownLabel>
          <DropdownRadioGroup
            value={language}
            aria-label={t("prefs.languageLabel")}
            onValueChange={(value) => {
              if (isLanguage(value)) setLanguage(value);
            }}
          >
            {sortedLanguages.map((item) => (
              <DropdownRadioItem key={item.id} value={item.id} description={item.code}>
                {item.nativeName}
              </DropdownRadioItem>
            ))}
          </DropdownRadioGroup>
        </DropdownContent>
      </Dropdown>
    </div>
  );
}
