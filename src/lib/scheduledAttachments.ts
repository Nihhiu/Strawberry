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

/**
 * Cache em memória dos payloads acabados de agendar nesta sessão: o estado
 * `scheduledMessages` fica só com metadados (tal como depois de um reload) e
 * o envio busca os bytes aqui/IndexedDB quando precisa. Evita manter cópias
 * base64 no heap da store e cobre o caso de o IndexedDB estar indisponível.
 */
const memoryPayloads = new Map<string, AttachmentRef[]>();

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
  memoryPayloads.set(entryId, bytes);
  void withStore("readwrite", (store) => store.put({ entryId, attachments: bytes } satisfies StoredAttachments));
}

/** Ids com payload guardado (leitura leve: não carrega base64 para memória). */
export async function listScheduledAttachmentIds(): Promise<string[]> {
  const keys = await withStore<IDBValidKey[]>("readonly", (store) => store.getAllKeys());
  return (keys ?? []).filter((key): key is string => typeof key === "string");
}

/** Payload de um agendado específico (memória da sessão → IndexedDB). */
export async function loadScheduledAttachmentsFor(entryId: string): Promise<AttachmentRef[] | null> {
  const cached = memoryPayloads.get(entryId);
  if (cached) return cached;
  const record = await withStore<StoredAttachments | undefined>("readonly", (store) =>
    store.get(entryId),
  );
  return record && Array.isArray(record.attachments) ? record.attachments : null;
}

/** Carga completa (API histórica). Preferir `loadScheduledAttachmentsFor` no envio. */
export async function loadScheduledAttachments(): Promise<Record<string, AttachmentRef[]>> {
  const records = await withStore<StoredAttachments[]>("readonly", (store) => store.getAll());
  const out: Record<string, AttachmentRef[]> = {};
  for (const record of records ?? []) {
    if (record?.entryId && Array.isArray(record.attachments)) {
      out[record.entryId] = record.attachments;
    }
  }
  for (const [entryId, attachments] of memoryPayloads) {
    if (!out[entryId]) out[entryId] = attachments;
  }
  return out;
}

export function deleteScheduledAttachments(entryId: string): void {
  memoryPayloads.delete(entryId);
  void withStore("readwrite", (store) => store.delete(entryId));
}
