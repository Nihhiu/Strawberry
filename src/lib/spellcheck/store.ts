import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DICTIONARY_IDS, type DictionaryId } from "./types";

export const SPELLCHECK_STORAGE_KEY = "strawberry-spellcheck-v1";

export interface SpellcheckState {
  /** Master switch: when off no word is flagged and no suggestion popover opens. */
  enabled: boolean;
  /** Active dictionaries (at least one always stays active). */
  dictionaries: Record<DictionaryId, boolean>;
  /** Persisted personal dictionary (lowercased, trimmed). */
  personalWords: string[];
  /** Session-only "Ignore" list (never persisted). */
  ignoredWords: string[];
  setEnabled: (enabled: boolean) => void;
  toggleDictionary: (id: DictionaryId) => void;
  addPersonalWord: (word: string) => void;
  removePersonalWord: (word: string) => void;
  ignoreWord: (word: string) => void;
}

function normalizeWord(word: string): string {
  return word.trim().toLocaleLowerCase();
}

function activeCount(dictionaries: Record<DictionaryId, boolean>): number {
  return DICTIONARY_IDS.reduce((count, id) => count + (dictionaries[id] ? 1 : 0), 0);
}

const DEFAULT_DICTIONARIES: Record<DictionaryId, boolean> = {
  pt: true,
  en: true,
  es: false,
  fr: false,
  de: false,
  it: false,
  nl: false,
  pl: false,
};

export const useSpellcheckStore = create<SpellcheckState>()(
  persist(
    (set, get) => ({
      enabled: true,
      dictionaries: { ...DEFAULT_DICTIONARIES },
      personalWords: [],
      ignoredWords: [],
      setEnabled: (enabled) => set({ enabled }),
      toggleDictionary: (id) => {
        const { dictionaries } = get();
        const next = !dictionaries[id];
        // The last active dictionary can never be turned off.
        if (!next && activeCount(dictionaries) <= 1 && dictionaries[id]) return;
        set({ dictionaries: { ...dictionaries, [id]: next } });
      },
      addPersonalWord: (word) => {
        const value = normalizeWord(word);
        if (!value) return;
        const { personalWords, ignoredWords } = get();
        set({
          personalWords: personalWords.includes(value) ? personalWords : [...personalWords, value],
          ignoredWords: ignoredWords.filter((w) => w !== value),
        });
      },
      removePersonalWord: (word) => {
        const value = normalizeWord(word);
        set({ personalWords: get().personalWords.filter((w) => w !== value) });
      },
      ignoreWord: (word) => {
        const value = normalizeWord(word);
        if (!value) return;
        const { ignoredWords } = get();
        set({
          ignoredWords: ignoredWords.includes(value) ? ignoredWords : [...ignoredWords, value],
        });
      },
    }),
    {
      name: SPELLCHECK_STORAGE_KEY,
      version: 1,
      partialize: ({ enabled, dictionaries, personalWords }) => ({
        enabled,
        dictionaries,
        personalWords,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<SpellcheckState>;
        const savedDicts =
          saved.dictionaries && typeof saved.dictionaries === "object"
            ? (saved.dictionaries as Record<string, unknown>)
            : null;
        let dictionaries: Record<DictionaryId, boolean> = { ...current.dictionaries };
        if (savedDicts) {
          for (const id of DICTIONARY_IDS) {
            if (typeof savedDicts[id] === "boolean") dictionaries[id] = savedDicts[id];
          }
          // Old/corrupt snapshots may have no active dictionary; fall back to defaults.
          if (activeCount(dictionaries) === 0) dictionaries = { ...current.dictionaries };
        }
        return {
          ...current,
          ...saved,
          enabled: typeof saved.enabled === "boolean" ? saved.enabled : current.enabled,
          dictionaries,
          personalWords: Array.isArray(saved.personalWords)
            ? saved.personalWords.map(normalizeWord).filter(Boolean)
            : current.personalWords,
          ignoredWords: [],
          // Actions always come from the live store, never from storage.
          setEnabled: current.setEnabled,
          toggleDictionary: current.toggleDictionary,
          addPersonalWord: current.addPersonalWord,
          removePersonalWord: current.removePersonalWord,
          ignoreWord: current.ignoreWord,
        };
      },
    },
  ),
);
