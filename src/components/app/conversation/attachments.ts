import type { TranslationKey } from "../../../lib/i18n";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface PendingAttachment {
  id: string;
  name: string;
  meta: string;
  kind?: "image" | "audio" | "voice" | "file";
  mimeType?: string;
  durationMs?: number;
  sizeBytes?: number;
  width?: number;
  height?: number;
  dataBase64?: string;
  previewUrl?: string;
  error?: string;
}

function formatFileMeta(mimeType: string, sizeBytes: number) {
  const kind = mimeType.split("/").pop()?.toUpperCase() || "FILE";
  return `${kind} · ${sizeBytes >= 1024 * 1024 ? `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`}`;
}

function bufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Duração de um ficheiro de áudio local (metadados do browser); undefined
 *  se demorar/falhar — a duração é um extra, nunca bloqueia o anexo. */
function audioDurationMs(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement("audio");
    const finish = (v: number | undefined) => resolve(v);
    const timer = window.setTimeout(() => finish(undefined), 3000);
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : undefined);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };
    el.src = url;
  });
}

export async function pendingFromFile(
  file: File,
  tr: (key: TranslationKey) => string,
): Promise<PendingAttachment> {
  const isImage = file.type.startsWith("image/");
  const isAudio = file.type.startsWith("audio/");
  const base: PendingAttachment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name || tr("chat.pastedImage"),
    meta: formatFileMeta(file.type, file.size),
    kind: isImage ? "image" : isAudio ? "audio" : "file",
    mimeType: file.type || undefined,
    sizeBytes: file.size,
    // Preview local (imagem ou player de áudio otimista) na bolha antes da
    // bridge devolver a sua URL; forWire() retira blob: antes do envio.
    previewUrl: isImage || isAudio ? URL.createObjectURL(file) : undefined,
  };
  if (file.size > MAX_IMAGE_BYTES) {
    return { ...base, error: tr("chat.imageTooLarge") };
  }
  try {
    const [dataBase64, dims, durationMs] = await Promise.all([
      file.arrayBuffer().then(bufferToBase64),
      typeof createImageBitmap === "function"
        ? createImageBitmap(file).then((b) => ({ width: b.width, height: b.height })).catch(() => null)
        : Promise.resolve(null),
      isAudio && base.previewUrl ? audioDurationMs(base.previewUrl) : Promise.resolve(undefined),
    ]);
    return { ...base, dataBase64, width: dims?.width, height: dims?.height, durationMs };
  } catch {
    return { ...base, error: tr("chat.fileUnreadable") };
  }
}
