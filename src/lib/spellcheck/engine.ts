/**
 * Spellcheck engine: real Hunspell compiled to WebAssembly (`hunspell-wasm`),
 * loaded lazily on first use. Dictionaries are downloaded on demand and cached
 * locally (`dictionaries.ts`), so later runs need no network. Hunspell
 * instances are cached per dictionary; a word is valid when ANY active
 * dictionary accepts it.
 */
import { rankSuggestions, type SuggestionCandidate } from "./ranking";
import type { DictionaryId } from "./types";

type HunspellInstance = import("hunspell-wasm").Hunspell;

export type DictionaryStatus = "idle" | "loading" | "ready" | "error";

interface EngineRuntime {
  Hunspell: typeof import("hunspell-wasm").Hunspell;
  module: unknown;
}

const MAX_SUGGESTIONS = 5;
const MAX_CACHE_ENTRIES = 600;

let runtimePromise: Promise<EngineRuntime> | null = null;
let engineVersion = 0;
const instances = new Map<DictionaryId, HunspellInstance>();
const loading = new Map<DictionaryId, Promise<void>>();
const failures = new Map<DictionaryId, unknown>();
const listeners = new Set<() => void>();
const suggestionCache = new Map<string, string[]>();
const validityCache = new Map<string, boolean>();

function notify() {
  engineVersion += 1;
  for (const listener of listeners) listener();
}

/** Monotonic snapshot for `useSyncExternalStore` subscribers. */
export function getEngineVersion(): number {
  return engineVersion;
}

/** Whether a dictionary is waiting, downloading/parsing, ready, or failed. */
export function getDictionaryStatus(id: DictionaryId): DictionaryStatus {
  if (instances.has(id)) return "ready";
  if (loading.has(id)) return "loading";
  if (failures.has(id)) return "error";
  return "idle";
}

/** Subscribe to dictionary status notifications (load start, success, error). */
export function subscribeEngine(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function getRuntime(): Promise<EngineRuntime> {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const [pkg, glue, wasm] = await Promise.all([
        import("hunspell-wasm"),
        import("hunspell-wasm/wasm/hunspell.js"),
        import("hunspell-wasm/wasm/hunspell.wasm?url"),
      ]);
      // The Emscripten glue accepts a Module object; `locateFile` points it at
      // the Vite-emitted `.wasm` asset in both dev and production builds.
      const initialize = glue.default as (options: {
        locateFile: (path: string) => string;
      }) => Promise<unknown>;
      const module = await initialize({ locateFile: () => wasm.default });
      return { Hunspell: pkg.Hunspell, module };
    })().catch((error: unknown) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

async function loadDictionary(id: DictionaryId): Promise<void> {
  if (instances.has(id)) return;
  const pending = loading.get(id);
  if (pending) return pending;

  failures.delete(id);
  const promise = (async () => {
    let source: { aff: string; dic: string } | null = null;
    try {
      const [runtime, sources] = await Promise.all([getRuntime(), import("./dictionaries")]);
      source = await sources.loadDictionarySource(id);
      const instance = new runtime.Hunspell(runtime.module, source.aff, source.dic);
      instances.set(id, instance);
      failures.delete(id);
      suggestionCache.clear();
      validityCache.clear();
    } catch (error) {
      failures.set(id, error);
      throw error;
    } finally {
      // Hunspell copies the dictionaries into WASM memory; release our raw
      // string references as soon as the instance is constructed.
      if (source) {
        source.aff = "";
        source.dic = "";
        source = null;
      }
    }
  })().finally(() => {
    loading.delete(id);
    notify();
  });
  loading.set(id, promise);
  notify();
  return promise;
}

/** Load (if needed) every dictionary in `ids`. Resolves when they are usable. */
export function ensureDictionaries(ids: DictionaryId[]): Promise<void> {
  const missing = ids.filter((id) => !instances.has(id));
  if (missing.length === 0) return Promise.resolve();
  return Promise.all(missing.map((id) => loadDictionary(id))).then(() => undefined);
}

/** True when every dictionary in `ids` has a ready Hunspell instance. */
export function areDictionariesReady(ids: DictionaryId[]): boolean {
  return ids.length > 0 && ids.every((id) => instances.has(id));
}

function dictKey(ids: DictionaryId[]): string {
  return ids.slice().sort().join(",");
}

/**
 * A word is valid when any active dictionary accepts it, trying the original
 * token plus its lowercase / Capitalized / UPPERCASE variants so sentence-initial
 * and all-caps writing is never misflagged.
 */
export function isWordValid(word: string, ids: DictionaryId[]): boolean {
  const key = `${dictKey(ids)}|${word}`;
  const cached = validityCache.get(key);
  if (cached !== undefined) return cached;

  const lower = word.toLocaleLowerCase();
  const first = Array.from(lower)[0] ?? "";
  const variants = new Set<string>([word, lower, lower.toLocaleUpperCase()]);
  if (first) variants.add(first.toLocaleUpperCase() + lower.slice(first.length));

  let valid = false;
  for (const id of ids) {
    const instance = instances.get(id);
    if (!instance) continue;
    for (const variant of variants) {
      if (instance.testSpelling(variant)) {
        valid = true;
        break;
      }
    }
    if (valid) break;
  }

  if (validityCache.size > MAX_CACHE_ENTRIES) validityCache.clear();
  validityCache.set(key, valid);
  return valid;
}

/**
 * Suggestions from every active dictionary. Hunspell supplies the candidate
 * pool; `rankSuggestions` filters segmentation noise, demotes hyphenated /
 * multi-word candidates and rescores by OSA distance + linguistic hints so the
 * best correction is always first. Cached per word + dictionary set.
 */
export function suggestWords(word: string, ids: DictionaryId[]): string[] {
  const key = `${dictKey(ids)}|${word}`;
  const cached = suggestionCache.get(key);
  if (cached) return cached;

  const candidates: SuggestionCandidate[] = [];
  for (const id of ids) {
    const instance = instances.get(id);
    if (!instance) continue;
    for (const value of instance.getSpellingSuggestions(word)) {
      candidates.push({ value, dict: id });
    }
    const lower = word.toLocaleLowerCase();
    if (lower !== word) {
      for (const value of instance.getSpellingSuggestions(lower)) {
        candidates.push({ value, dict: id });
      }
    }
  }

  const result = rankSuggestions(word, candidates, MAX_SUGGESTIONS);
  if (suggestionCache.size > MAX_CACHE_ENTRIES) suggestionCache.clear();
  suggestionCache.set(key, result);
  return result;
}

/** Keep the original token's capitalization style when replacing it. */
export function matchCase(original: string, suggestion: string): string {
  if (!suggestion) return suggestion;
  const letters = original.replace(/[^\p{L}]/gu, "");
  const upperLetters = letters.toLocaleUpperCase();
  const lowerLetters = letters.toLocaleLowerCase();
  if (letters.length > 1 && letters === upperLetters && letters !== lowerLetters) {
    return suggestion.toLocaleUpperCase();
  }
  const first = Array.from(original)[0] ?? "";
  if (first && first === first.toLocaleUpperCase() && first !== first.toLocaleLowerCase()) {
    return suggestion.charAt(0).toLocaleUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}
