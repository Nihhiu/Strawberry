/**
 * Biblioteca local de stickers: bytes em IndexedDB (tal como os anexos de
 * mensagens agendadas), metadados em memória na store. Nada sai para
 * localStorage — os bytes de um sticker podem passar 1 MiB.
 *
 * Um sticker entra normalizado uma vez (`normalizeSticker`) e é reutilizado
 * tal qual em cada envio: identidade = SHA-256 dos bytes normalizados, o
 * que faz o dedupe entre "adicionar do disco" e "guardar de uma mensagem".
 */
import { create } from "zustand";
import {
  fetchStickerBlob,
  normalizeSticker,
  type NormalizedSticker,
} from "./normalizeSticker";
import { sortStickers, type StoredStickerMeta } from "./stickerPolicy";

const DB_NAME = "strawberry-stickers";
const STORE = "stickers";
const DB_VERSION = 1;

interface StoredStickerRecord extends StoredStickerMeta {
  blob: Blob;
  posterBlob?: Blob;
}

export interface StickerAssets {
  blob: Blob;
  posterBlob?: Blob;
}

interface StickerLibraryState {
  stickers: StoredStickerMeta[];
  loaded: boolean;
  load: () => Promise<void>;
  addNormalized: (normalized: NormalizedSticker) => Promise<{ sticker: StoredStickerMeta; created: boolean }>;
  saveFromBlob: (
    raw: Blob,
    options?: { name?: string; mimeType?: string; signal?: AbortSignal },
  ) => Promise<{ sticker: StoredStickerMeta; created: boolean }>;
  saveFromUrl: (
    url: string,
    options?: { name?: string; mimeType?: string },
  ) => Promise<{ sticker: StoredStickerMeta; created: boolean }>;
  touch: (id: string) => void;
  remove: (id: string) => void;
  getAssets: (id: string) => Promise<StickerAssets | null>;
  getBlob: (id: string) => Promise<Blob | null>;
}

/** Cache em memória: cobre a sessão e o IndexedDB indisponível. */
const memoryAssets = new Map<string, StickerAssets>();
let loadPromise: Promise<void> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const done = (value: T | null) => {
      if (settled) return;
      settled = true;
      try {
        db.close();
      } catch {
        /* já fechado */
      }
      resolve(value);
    };
    try {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      request.onsuccess = () => done(request.result);
      request.onerror = () => done(null);
      tx.onerror = () => done(null);
      tx.onabort = () => done(null);
    } catch {
      done(null);
    }
  });
}

function putRecord(record: StoredStickerRecord): Promise<unknown> {
  return withStore("readwrite", (store) => store.put(record));
}

async function hashBytes(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  if (typeof crypto !== "undefined" && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest("SHA-256", buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      /* cai para o fallback abaixo */
    }
  }
  // Fallback (contexto sem SubtleCrypto): FNV-1a sobre os bytes + tamanho —
  // identidade suficiente para dedupe best-effort na mesma instalação.
  const bytes = new Uint8Array(buffer);
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fnv1a-${blob.size}-${hash.toString(16).padStart(8, "0")}`;
}

function toMeta(record: StoredStickerRecord): StoredStickerMeta {
  const { blob: _blob, posterBlob: _poster, ...meta } = record;
  return meta;
}

export const useStickerLibrary = create<StickerLibraryState>()((set, get) => {
  const persistMeta = (meta: StoredStickerMeta) => {
    const assets = memoryAssets.get(meta.id);
    if (!assets) return;
    void putRecord({ ...meta, blob: assets.blob, posterBlob: assets.posterBlob });
  };

  return {
    stickers: [],
    loaded: false,

    load: async () => {
      if (get().loaded) return;
      loadPromise ??= (async () => {
        const records = await withStore<StoredStickerRecord[]>("readonly", (store) =>
          store.getAll(),
        );
        if (records) {
          for (const record of records) {
            if (record?.id && record.blob) {
              memoryAssets.set(record.id, { blob: record.blob, posterBlob: record.posterBlob });
            }
          }
          set({ stickers: sortStickers(records.map(toMeta)), loaded: true });
        } else {
          set({ loaded: true });
        }
      })();
      try {
        await loadPromise;
      } finally {
        loadPromise = null;
      }
    },

    addNormalized: async (normalized) => {
      const id = await hashBytes(normalized.blob);
      const existing = get().stickers.find((s) => s.id === id);
      if (existing) {
        // Dedupe: mesmo sticker, só regista a reutilização.
        const touched: StoredStickerMeta = {
          ...existing,
          lastUsedAt: Date.now(),
          useCount: existing.useCount + 1,
        };
        if (!memoryAssets.has(id)) {
          memoryAssets.set(id, { blob: normalized.blob, posterBlob: normalized.posterBlob });
        }
        set((s) => ({ stickers: sortStickers(s.stickers.map((x) => (x.id === id ? touched : x))) }));
        persistMeta(touched);
        return { sticker: touched, created: false };
      }
      const now = Date.now();
      const meta: StoredStickerMeta = {
        id,
        name: normalized.name,
        mimeType: normalized.mimeType,
        width: normalized.width,
        height: normalized.height,
        sizeBytes: normalized.sizeBytes,
        createdAt: now,
        lastUsedAt: now,
        useCount: 0,
      };
      memoryAssets.set(id, { blob: normalized.blob, posterBlob: normalized.posterBlob });
      set((s) => ({ stickers: sortStickers([meta, ...s.stickers]) }));
      await putRecord({ ...meta, blob: normalized.blob, posterBlob: normalized.posterBlob });
      return { sticker: meta, created: true };
    },

    saveFromBlob: async (raw, options = {}) => {
      const normalized = await normalizeSticker(raw, options);
      return get().addNormalized(normalized);
    },

    saveFromUrl: async (url, options = {}) => {
      const blob = await fetchStickerBlob(url, options.mimeType);
      return get().saveFromBlob(blob, { name: options.name, mimeType: options.mimeType });
    },

    touch: (id) => {
      const now = Date.now();
      let touched: StoredStickerMeta | undefined;
      set((s) => ({
        stickers: sortStickers(
          s.stickers.map((x) => {
            if (x.id !== id) return x;
            touched = { ...x, lastUsedAt: now, useCount: x.useCount + 1 };
            return touched;
          }),
        ),
      }));
      if (touched) persistMeta(touched);
    },

    remove: (id) => {
      memoryAssets.delete(id);
      set((s) => ({ stickers: s.stickers.filter((x) => x.id !== id) }));
      void withStore("readwrite", (store) => store.delete(id));
    },

    getAssets: async (id) => {
      const cached = memoryAssets.get(id);
      if (cached) return cached;
      const record = await withStore<StoredStickerRecord | undefined>("readonly", (store) =>
        store.get(id),
      );
      if (!record?.blob) return null;
      const assets: StickerAssets = { blob: record.blob, posterBlob: record.posterBlob };
      memoryAssets.set(id, assets);
      return assets;
    },

    getBlob: async (id) => (await get().getAssets(id))?.blob ?? null,
  };
});
