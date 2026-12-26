import { useEffect } from "react";
import pt from "../locales/pt.json";
import en from "../locales/en.json";
import { htmlLang, useProfileStore, type Language } from "./profile";

export type TranslationKey = keyof typeof pt;
export type Dictionary = Record<TranslationKey, string>;

const dictionaries: Record<Language, Partial<Dictionary>> = { pt, en };

export const DICTIONARY: Record<Language, Partial<Dictionary>> = dictionaries;

export function t(
  language: Language,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  // Locale files may be partial while a translation is in progress; fall back
  // to English, then the Portuguese source dictionary.
  const value = DICTIONARY[language][key] ?? DICTIONARY.en[key] ?? pt[key] ?? key;
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

export function useI18n() {
  const language = useProfileStore((s) => s.language);
  useEffect(() => {
    document.documentElement.lang = htmlLang(language);
  }, [language]);
  return {
    language,
    t: (key: TranslationKey, vars?: Record<string, string | number>) => t(language, key, vars),
  };
}
