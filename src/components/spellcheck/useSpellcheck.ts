import { useEffect, useMemo, useState } from "react";
import {
  areDictionariesReady,
  ensureDictionaries,
  isWordValid,
  subscribeEngine,
} from "../../lib/spellcheck/engine";
import { usePerformanceSettings } from "../../lib/performanceSettings";
import { useProfileStore } from "../../lib/profile";
import { useSpellcheckStore } from "../../lib/spellcheck/store";
import { tokenize, type Token } from "../../lib/spellcheck/tokenize";
import type { DictionaryId } from "../../lib/spellcheck/types";

/** Reactive spellcheck settings (persisted store slices, primitive selectors). */
export function useSpellcheckSettings() {
  const enabled = useSpellcheckStore((s) => s.enabled);
  const pt = useSpellcheckStore((s) => s.dictionaries.pt);
  const en = useSpellcheckStore((s) => s.dictionaries.en);
  const personalWords = useSpellcheckStore((s) => s.personalWords);
  const ignoredWords = useSpellcheckStore((s) => s.ignoredWords);
  const uiLanguageOnly = usePerformanceSettings((s) => s.spellcheckUiLanguageOnly);
  const language = useProfileStore((s) => s.language);

  const activeIds = useMemo<DictionaryId[]>(() => {
    const ids: DictionaryId[] = [];
    if (pt) ids.push("pt");
    if (en) ids.push("en");
    if (uiLanguageOnly) return ids.filter((id) => id === language);
    return ids;
  }, [pt, en, uiLanguageOnly, language]);

  return { enabled, activeIds, personalWords, ignoredWords };
}

export interface SpellcheckIssueOptions {
  text: string;
  enabled: boolean;
  activeIds: DictionaryId[];
  personalWords: string[];
  ignoredWords: string[];
  /** Blur finalizes the token at the end of the draft. */
  finalizeAll: boolean;
  /** Lazy-load the dictionaries only once the user actually enters non-empty text. */
  shouldLoad: boolean;
}

/**
 * Flagged tokens for `text`. Synchronous once the engine + dictionaries are
 * ready; recomputes on text, settings, personal/ignored words and blur changes.
 */
export function useSpellcheckIssues({
  text,
  enabled,
  activeIds,
  personalWords,
  ignoredWords,
  finalizeAll,
  shouldLoad,
}: SpellcheckIssueOptions): Token[] {
  const [engineTick, setEngineTick] = useState(0);
  const activeKey = activeIds.join(",");

  useEffect(() => subscribeEngine(() => setEngineTick((tick) => tick + 1)), []);

  useEffect(() => {
    if (!enabled || !shouldLoad) return;
    void ensureDictionaries(activeIds).catch((error: unknown) => {
      console.warn("[spellcheck] dictionaries failed to load", error);
    });
    // `activeKey` captures the dictionary set; `engineTick` retries once ready.
  }, [enabled, shouldLoad, activeKey, engineTick, activeIds]);

  return useMemo(() => {
    if (!enabled) return [];
    if (!areDictionariesReady(activeIds)) return [];
    const personal = new Set(personalWords);
    const ignored = new Set(ignoredWords);
    const flagged: Token[] = [];
    for (const token of tokenize(text)) {
      if (!finalizeAll && !token.finalized) continue;
      const lower = token.text.toLocaleLowerCase();
      if (personal.has(lower) || ignored.has(lower)) continue;
      if (!isWordValid(token.text, activeIds)) flagged.push(token);
    }
    return flagged;
    // engineTick re-evaluates the memo once a dictionary instance becomes ready.
  }, [text, enabled, activeIds, personalWords, ignoredWords, finalizeAll, engineTick]);
}
