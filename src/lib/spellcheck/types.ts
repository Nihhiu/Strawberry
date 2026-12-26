/**
 * Hunspell dictionaries available for on-demand download and local caching.
 * `language` is the ISO 639-1 UI language this dictionary belongs to (used by
 * "spellcheck UI language only"); `code` is the display code shown next to the
 * localized dictionary name.
 */
export const DICTIONARY_LANGUAGES = [
  { id: "pt", language: "pt", code: "PT-PT", labelKey: "settings.spellDictPt" },
  { id: "en", language: "en", code: "EN", labelKey: "settings.spellDictEn" },
  { id: "es", language: "es", code: "ES", labelKey: "settings.spellDictEs" },
  { id: "fr", language: "fr", code: "FR", labelKey: "settings.spellDictFr" },
  { id: "de", language: "de", code: "DE", labelKey: "settings.spellDictDe" },
  { id: "it", language: "it", code: "IT", labelKey: "settings.spellDictIt" },
  { id: "nl", language: "nl", code: "NL", labelKey: "settings.spellDictNl" },
  { id: "pl", language: "pl", code: "PL", labelKey: "settings.spellDictPl" },
] as const;

export type DictionaryId = (typeof DICTIONARY_LANGUAGES)[number]["id"];

export const DICTIONARY_IDS: readonly DictionaryId[] = DICTIONARY_LANGUAGES.map((item) => item.id);

export function dictionaryInfo(id: DictionaryId) {
  return DICTIONARY_LANGUAGES.find((item) => item.id === id) ?? DICTIONARY_LANGUAGES[0];
}
