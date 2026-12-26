/**
 * Available UI languages. Each id matches a JSON dictionary in `src/locales/`
 * (for example `pt` → `src/locales/pt.json`). Add a language here, add its
 * JSON file and import it in `i18n.ts`; profile validation, the language
 * dropdown and date/number locales follow automatically.
 */
export const LANGUAGES = [
  {
    id: "pt",
    nativeName: "Português",
    englishName: "Portuguese",
    code: "PT-PT",
    locale: "pt-PT",
    htmlLang: "pt-PT",
  },
  {
    id: "en",
    nativeName: "English",
    englishName: "English",
    code: "EN",
    locale: "en-GB",
    htmlLang: "en",
  },
] as const satisfies readonly {
  id: string;
  nativeName: string;
  englishName: string;
  code: string;
  locale: string;
  htmlLang: string;
}[];

export type Language = (typeof LANGUAGES)[number]["id"];

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && LANGUAGES.some((language) => language.id === value);
}

export function getLanguage(language: Language) {
  return LANGUAGES.find((item) => item.id === language) ?? LANGUAGES[0];
}

/** Locale for Intl/date formatting (for example `pt-PT`, `en-GB`). */
export function languageLocale(language: Language): string {
  return getLanguage(language).locale;
}

/** BCP 47 tag for the document root `lang` attribute. */
export function languageHtmlLang(language: Language): string {
  return getLanguage(language).htmlLang;
}

/** Resolve a browser language tag (for example `en-US`) to an available UI language. */
export function languageFromTag(tag: string | undefined): Language | undefined {
  if (!tag) return undefined;
  const normalized = tag.toLowerCase().replace(/_/g, "-");
  const exact = LANGUAGES.find(
    (language) =>
      language.locale.toLowerCase() === normalized ||
      language.htmlLang.toLowerCase() === normalized ||
      language.id.toLowerCase() === normalized,
  );
  if (exact) return exact.id;
  const base = normalized.split("-")[0];
  return LANGUAGES.find((language) => language.id.toLowerCase() === base)?.id;
}
