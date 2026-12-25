import type { AttachmentRef } from "./providers/types";

/**
 * Bytes de anexos de mensagens agendadas vivem em IndexedDB (não no
 * localStorage, que fica limitado a metadados). Assim um agendado criado com
 * uma imagem/áudio local continua a poder ser entregue depois de fechar e
 * reabrir a app.
 */

const DB_NAME = "strawberry-scheduled-attachments";
const STORE = "attachments";
const DB_VERSION = 1;

interface StoredAttachments {
  entryId: string;
  attachments: AttachmentRef[];
}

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
        db.createObjectStore(STORE, { keyPath: "entryId" });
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
    try {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/** Guarda só o que não pode viver no localStorage (bytes + preview blob/data). */
function payload(attachments: AttachmentRef[]): AttachmentRef[] {
  return attachments
    .filter((a) => a.dataBase64 || (a.url && (a.url.startsWith("blob:") || a.url.startsWith("data:"))))
    .map((a) => ({
      name: a.name,
      meta: a.meta,
      ...(a.kind ? { kind: a.kind } : {}),
      ...(a.mimeType ? { mimeType: a.mimeType } : {}),
      ...(a.durationMs !== undefined ? { durationMs: a.durationMs } : {}),
      ...(a.sizeBytes !== undefined ? { sizeBytes: a.sizeBytes } : {}),
      ...(a.width !== undefined ? { width: a.width } : {}),
      ...(a.height !== undefined ? { height: a.height } : {}),
      ...(a.id ? { id: a.id } : {}),
      ...(a.dataBase64 ? { dataBase64: a.dataBase64 } : {}),
      ...(a.url ? { url: a.url } : {}),
    }));
}

export function saveScheduledAttachments(entryId: string, attachments: AttachmentRef[]): void {
  const bytes = payload(attachments);
  if (!bytes.length) return;
  void withStore("readwrite", (store) => store.put({ entryId, attachments: bytes } satisfies StoredAttachments));
}

export async function loadScheduledAttachments(): Promise<Record<string, AttachmentRef[]>> {
  const records = await withStore<StoredAttachments[]>("readonly", (store) => store.getAll());
  const out: Record<string, AttachmentRef[]> = {};
  for (const record of records ?? []) {
    if (record?.entryId && Array.isArray(record.attachments)) {
      out[record.entryId] = record.attachments;
    }
  }
  return out;
}

export function deleteScheduledAttachments(entryId: string): void {
  void withStore("readwrite", (store) => store.delete(entryId));
}
