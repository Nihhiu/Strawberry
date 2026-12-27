import type { AttachmentRef } from "../../../lib/providers/types";
import type { TranslationKey } from "../../../lib/i18n";
import {
  DEFAULT_IMAGE_LIMIT_BYTES,
  MAX_IMAGE_SOURCE_BYTES,
  effectiveImageLimitBytes,
  formatBytes,
  isCompressibleImage,
  nextOutputName,
  shouldCompressOnAttach,
  type ImageCompressionMode,
  type ImageCompressionPreset,
} from "../../../lib/media/imagePolicy";
import { compressImage, isAbortError } from "../../../lib/media/compressImage";

/** Compatível com o `t` do `useI18n` (aceita chaves com placeholders). */
export type CompressTranslator = (
  key: TranslationKey,
  vars?: Record<string, string | number>,
) => string;

export type ImageCompressionState = "idle" | "running" | "done" | "failed" | "skipped";

export interface PendingAttachment {
  id: string;
  name: string;
  meta: string;
  kind?: "image" | "audio" | "voice" | "video" | "file" | "sticker";
  mimeType?: string;
  durationMs?: number;
  /** Picos normalizados (0..1) da nota de voz já gravada (só `kind: "voice"`). */
  waveform?: number[];
  sizeBytes?: number;
  width?: number;
  height?: number;
  previewUrl?: string;
  error?: string;

  /** Origem local — NUNCA sai para a bridge (ver `toAttachmentRef`). */
  sourceFile?: File;
  /** Bytes comprimidos quando a compressão ganhou; ausente = usar `sourceFile`. */
  effectiveBlob?: Blob;
  compress?: boolean;
  compression?: ImageCompressionState;
  compressedBytes?: number;
  compressionError?: string;

  /** Snapshot do original para voltar atrás (toggle off / falha / sem ganho). */
  originalName?: string;
  originalMimeType?: string;
  originalSizeBytes?: number;
  originalWidth?: number;
  originalHeight?: number;
  originalMeta?: string;
  originalPreviewUrl?: string;
  /** Anexo já convertido (ex.: restaurado de um envio anulado) para reenviar sem File. */
  sourceRef?: AttachmentRef;
}

export interface PendingFromFileOptions {
  imageLimitBytes?: number;
  imageMode?: ImageCompressionMode;
}

export function formatFileMeta(mimeType: string, sizeBytes: number) {
  const kind = mimeType.split("/").pop()?.toUpperCase() || "FILE";
  return `${kind} · ${formatBytes(sizeBytes)}`;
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

async function readHeader(file: File, length = 1024): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await file.slice(0, length).arrayBuffer());
  } catch {
    return undefined;
  }
}

async function imageDimensions(
  file: File,
  fallbackUrl?: string,
): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      const dims = { width: bitmap.width, height: bitmap.height };
      try {
        bitmap.close();
      } catch {
        /* já fechado */
      }
      return dims;
    } catch {
      /* cai para <img> */
    }
  }
  if (!fallbackUrl) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null,
      );
    img.onerror = () => resolve(null);
    img.src = fallbackUrl;
  });
}

export async function pendingFromFile(
  file: File,
  tr: CompressTranslator,
  options: PendingFromFileOptions = {},
): Promise<PendingAttachment> {
  const isImage = file.type.startsWith("image/");
  const isAudio = file.type.startsWith("audio/");
  const isVideo = file.type.startsWith("video/");
  const imageLimitBytes = effectiveImageLimitBytes(options.imageLimitBytes);
  const base: PendingAttachment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name || tr("chat.pastedImage"),
    meta: formatFileMeta(file.type, file.size),
    kind: isImage ? "image" : isAudio ? "audio" : isVideo ? "video" : "file",
    mimeType: file.type || undefined,
    sizeBytes: file.size,
    // Preview local (imagem ou player de áudio/vídeo otimista) na bolha antes da
    // bridge devolver a sua URL; forWire() retira blob: antes do envio.
    previewUrl: isImage || isAudio || isVideo ? URL.createObjectURL(file) : undefined,
    sourceFile: file,
  };
  if (isImage && file.size > MAX_IMAGE_SOURCE_BYTES) {
    return {
      ...base,
      error: tr("chat.fileTooLarge", { limit: formatBytes(MAX_IMAGE_SOURCE_BYTES) }),
    };
  }
  // Áudio/outros mantêm o teto histórico; imagens passam a ser decididas contra
  // o limite da extensão (e comprimidas quando necessário).
  if (!isImage && file.size > DEFAULT_IMAGE_LIMIT_BYTES) {
    return {
      ...base,
      error: tr("chat.fileTooLarge", { limit: formatBytes(DEFAULT_IMAGE_LIMIT_BYTES) }),
    };
  }
  try {
    if (isImage) {
      const [header, dims] = await Promise.all([
        readHeader(file),
        imageDimensions(file, base.previewUrl),
      ]);
      const compressible = isCompressibleImage(file.type, header);
      const compress =
        compressible &&
        shouldCompressOnAttach(options.imageMode ?? "limit", file.size, imageLimitBytes);
      return {
        ...base,
        width: dims?.width,
        height: dims?.height,
        originalName: base.name,
        originalMimeType: base.mimeType,
        originalSizeBytes: file.size,
        originalWidth: dims?.width,
        originalHeight: dims?.height,
        originalMeta: base.meta,
        originalPreviewUrl: base.previewUrl,
        compress,
        compression: compressible ? "idle" : "skipped",
      };
    }
    const durationMs =
      isAudio && base.previewUrl ? await audioDurationMs(base.previewUrl) : undefined;
    return { ...base, durationMs };
  } catch {
    return { ...base, error: tr("chat.fileUnreadable") };
  }
}

export interface PendingFromVoiceInput {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  waveform: number[];
}

/**
 * Anexo pendente a partir de uma nota de voz já gravada (ver
 * `useVoiceRecorder`). O `previewUrl` (blob:) é propriedade do chamador:
 * revogá-lo na remoção/limpeza dos pendentes, como em `pendingFromFile` —
 * não criar URLs duplicadas nem revogar duas vezes.
 */
export function pendingFromVoice(recording: PendingFromVoiceInput): PendingAttachment {
  const { blob, mimeType, durationMs, waveform } = recording;
  const baseMimeType = mimeType.split(";")[0]?.trim().toLowerCase() || "audio";
  const extension =
    baseMimeType.split("/").pop()?.replace(/[^a-z0-9]/g, "") || "audio";
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: `voice-note.${extension}`,
    meta: formatFileMeta(baseMimeType, blob.size),
    kind: "voice",
    mimeType: mimeType || undefined,
    durationMs,
    ...(waveform ? { waveform: [...waveform] } : {}),
    sizeBytes: blob.size,
    previewUrl: URL.createObjectURL(blob),
    effectiveBlob: blob,
  };
}

export interface PendingFromStickerInput {
  blob: Blob;
  name: string;
  mimeType: string;
  width?: number;
  height?: number;
}

/**
 * Anexo pendente a partir de um sticker já normalizado da biblioteca local.
 * Tal como a nota de voz: `effectiveBlob` direto, sem File e sem compressão
 * (já nasceu ≤512 px) — o `previewUrl` (blob:) é revogado com os restantes
 * pendentes na remoção/envio.
 */
export function pendingFromSticker(sticker: PendingFromStickerInput): PendingAttachment {
  const mimeType = sticker.mimeType.split(";")[0]?.trim().toLowerCase();
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: sticker.name,
    meta: formatFileMeta(mimeType || sticker.blob.type, sticker.blob.size),
    kind: "sticker",
    mimeType: mimeType || sticker.blob.type || undefined,
    sizeBytes: sticker.blob.size,
    width: sticker.width,
    height: sticker.height,
    previewUrl: URL.createObjectURL(sticker.blob),
    effectiveBlob: sticker.blob,
  };
}

/**
 * Mapeamento explícito para o contrato de envio (`AttachmentRef`). Só campos
 * de wire: estados de compressão, File/Blob originais e snapshots ficam locais.
 */
export async function toAttachmentRef(pending: PendingAttachment): Promise<AttachmentRef> {
  const blob = pending.effectiveBlob ?? pending.sourceFile;
  let dataBase64: string | undefined;
  if (blob) {
    dataBase64 = bufferToBase64(await blob.arrayBuffer());
  } else if (pending.sourceRef?.dataBase64) {
    dataBase64 = pending.sourceRef.dataBase64;
  }
  return {
    name: pending.name,
    meta: pending.meta,
    ...(pending.kind ? { kind: pending.kind } : {}),
    ...(pending.mimeType ? { mimeType: pending.mimeType } : {}),
    ...(pending.durationMs !== undefined ? { durationMs: pending.durationMs } : {}),
    ...(pending.waveform !== undefined ? { waveform: pending.waveform } : {}),
    ...(pending.sizeBytes !== undefined ? { sizeBytes: pending.sizeBytes } : {}),
    ...(pending.width !== undefined ? { width: pending.width } : {}),
    ...(pending.height !== undefined ? { height: pending.height } : {}),
    ...(dataBase64 !== undefined ? { dataBase64 } : {}),
    ...(pending.previewUrl ? { url: pending.previewUrl } : {}),
  };
}

/**
 * Reconstrói um anexo local a partir de um `AttachmentRef` guardado num envio
 * pendente (para repor no composer quando o envio é anulado).
 */
export function pendingFromAttachmentRef(ref: AttachmentRef): PendingAttachment {
  const previewUrl =
    ref.url && (ref.url.startsWith("blob:") || ref.url.startsWith("data:")) ? ref.url : undefined;
  return {
    id: `restored-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: ref.name,
    meta: ref.meta,
    ...(ref.kind ? { kind: ref.kind } : {}),
    ...(ref.mimeType ? { mimeType: ref.mimeType } : {}),
    ...(ref.durationMs !== undefined ? { durationMs: ref.durationMs } : {}),
    ...(ref.waveform !== undefined ? { waveform: [...ref.waveform] } : {}),
    ...(ref.sizeBytes !== undefined ? { sizeBytes: ref.sizeBytes } : {}),
    ...(ref.width !== undefined ? { width: ref.width } : {}),
    ...(ref.height !== undefined ? { height: ref.height } : {}),
    ...(previewUrl ? { previewUrl } : {}),
    sourceRef: ref,
  };
}

/** Volta aos metadados/original (mantém `compress` como estava). Não revoga
 *  URLs — o chamador revoga o preview comprimido substituído. */
export function restorePendingOriginal(pending: PendingAttachment): PendingAttachment {
  if (pending.originalSizeBytes === undefined) return pending;
  return {
    ...pending,
    name: pending.originalName ?? pending.name,
    meta: pending.originalMeta ?? pending.meta,
    mimeType: pending.originalMimeType,
    sizeBytes: pending.originalSizeBytes,
    width: pending.originalWidth,
    height: pending.originalHeight,
    previewUrl: pending.originalPreviewUrl,
    effectiveBlob: undefined,
    compressedBytes: undefined,
    compressionError: undefined,
    compression: "idle",
  };
}

export interface CompressPendingOptions {
  limitBytes: number;
  preset: ImageCompressionPreset;
  signal?: AbortSignal;
  translate: CompressTranslator;
}

export interface CompressPendingOutcome {
  attachment: PendingAttachment;
  /** Preview novo criado para o resultado; revogar se for descartado. */
  createdPreviewUrl?: string;
}

/**
 * Comprime um pending (imagem estática) e devolve o próximo estado. Falhas de
 * compressão viram `compression: "failed"` (o original mantém-se); abort lança
 * AbortError para o composer ignorar silenciosamente.
 */
export async function compressPendingAttachment(
  pending: PendingAttachment,
  options: CompressPendingOptions,
): Promise<CompressPendingOutcome> {
  const file = pending.sourceFile;
  if (!file) {
    return {
      attachment: {
        ...restorePendingOriginal(pending),
        compress: true,
        compression: "failed",
        compressionError: options.translate("chat.compressFailed"),
      },
    };
  }
  try {
    const result = await compressImage(file, {
      limitBytes: options.limitBytes,
      preset: options.preset,
      mustFit: file.size > options.limitBytes,
      signal: options.signal,
    });
    if (result.keptOriginal) {
      return {
        attachment: {
          ...restorePendingOriginal(pending),
          compress: true,
          compression: "done",
          compressionError: undefined,
          compressedBytes: undefined,
        },
      };
    }
    const previewUrl = URL.createObjectURL(result.blob);
    const name = file.name ? result.name : nextOutputName(pending.name, result.mimeType);
    return {
      createdPreviewUrl: previewUrl,
      attachment: {
        ...pending,
        name,
        meta: formatFileMeta(result.mimeType, result.blob.size),
        mimeType: result.mimeType,
        sizeBytes: result.blob.size,
        width: result.width,
        height: result.height,
        effectiveBlob: result.blob,
        previewUrl,
        compressedBytes: result.blob.size,
        compress: true,
        compression: "done",
        compressionError: undefined,
      },
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return {
      attachment: {
        ...restorePendingOriginal(pending),
        compress: true,
        compression: "failed",
        compressionError: options.translate("chat.compressFailed"),
      },
    };
  }
}
