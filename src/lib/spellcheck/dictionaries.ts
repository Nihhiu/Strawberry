/**
 * On-demand Hunspell dictionary sources.
 *
 * Each language is downloaded once from jsDelivr (pinned npm package versions
 * from wooorm/dictionaries), stored in IndexedDB and read from that local
 * cache on every later run — so a downloaded dictionary keeps working offline.
 * See NOTICE.md in `src/assets/dictionaries/` for sources and licences.
 */
import type { DictionaryId } from "./types";

export interface DictionarySource {
  aff: string;
  dic: string;
}

interface DictionaryPackage {
  name: string;
  version: string;
}

const DICTIONARY_PACKAGES: Record<DictionaryId, DictionaryPackage> = {
  pt: { name: "dictionary-pt-pt", version: "2.0.0" },
  en: { name: "dictionary-en", version: "4.0.0" },
  es: { name: "dictionary-es", version: "4.0.0" },
  fr: { name: "dictionary-fr", version: "3.0.0" },
  de: { name: "dictionary-de", version: "3.0.0" },
  it: { name: "dictionary-it", version: "2.0.0" },
  nl: { name: "dictionary-nl", version: "2.0.0" },
  pl: { name: "dictionary-pl", version: "2.0.0" },
};

const CDN_BASE = "https://cdn.jsdelivr.net/npm";
const CACHE_DB_NAME = "strawberry-spellcheck-dictionaries";
const CACHE_DB_VERSION = 1;
const CACHE_STORE = "dictionaries";
const DOWNLOAD_TIMEOUT_MS = 30_000;

interface CachedDictionary {
  version: string;
  aff: string;
  dic: string;
}

const pending = new Map<DictionaryId, Promise<DictionarySource>>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const opening = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  dbPromise = opening;
  void opening.then((db) => {
    if (!db) dbPromise = null;
  });
  return opening;
}

async function readCachedDictionary(
  id: DictionaryId,
  version: string,
): Promise<DictionarySource | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(CACHE_STORE, "readonly");
      transaction.onabort = () => resolve(null);
      const request = transaction.objectStore(CACHE_STORE).get(id);
      request.onsuccess = () => {
        const value = request.result as Partial<CachedDictionary> | undefined;
        if (
          value &&
          value.version === version &&
          typeof value.aff === "string" &&
          typeof value.dic === "string" &&
          value.aff.length > 0 &&
          value.dic.length > 0
        ) {
          resolve({ aff: value.aff, dic: value.dic });
        } else {
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCachedDictionary(
  id: DictionaryId,
  version: string,
  source: DictionarySource,
): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(CACHE_STORE, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
      transaction.objectStore(CACHE_STORE).put(
        { version, aff: source.aff, dic: source.dic } satisfies CachedDictionary,
        id,
      );
    } catch {
      resolve();
    }
  });
}

async function fetchDictionaryFile(url: string): Promise<string> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Dictionary request failed (${response.status}): ${url}`);
    }
    return await response.text();
  } catch (error) {
    if (timedOut) throw new Error(`Dictionary request timed out: ${url}`);
    throw error;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function dictionaryUrl(meta: DictionaryPackage, file: "index.aff" | "index.dic"): string {
  return `${CDN_BASE}/${meta.name}@${meta.version}/${file}`;
}

async function loadUncachedDictionary(id: DictionaryId): Promise<DictionarySource> {
  const meta = DICTIONARY_PACKAGES[id];
  const cached = await readCachedDictionary(id, meta.version);
  if (cached) return cached;

  const [aff, dic] = await Promise.all([
    fetchDictionaryFile(dictionaryUrl(meta, "index.aff")),
    fetchDictionaryFile(dictionaryUrl(meta, "index.dic")),
  ]);
  if (!aff.trim() || !dic.trim()) {
    throw new Error(`Empty dictionary download: ${id}`);
  }
  const source = { aff, dic };
  await writeCachedDictionary(id, meta.version, source);
  return source;
}

/**
 * Load one language's raw aff/dic pair: local IndexedDB cache first, then
 * jsDelivr download + cache write. Concurrent callers share one request.
 */
export function loadDictionarySource(id: DictionaryId): Promise<DictionarySource> {
  const inFlight = pending.get(id);
  if (inFlight) return inFlight;
  const promise = loadUncachedDictionary(id).finally(() => {
    pending.delete(id);
  });
  pending.set(id, promise);
  return promise;
}
