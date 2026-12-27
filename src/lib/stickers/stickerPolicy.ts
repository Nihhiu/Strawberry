/**
 * Política pura de stickers (sem DOM/browser): formatos aceites, limites e
 * decisão de normalização. A execução (canvas/vídeo) vive em
 * `normalizeSticker.ts`; as decisões ficam aqui para serem testáveis em Node
 * (`stickerPolicy.test.mjs`), tal como `imagePolicy.ts`.
 *
 * Um sticker nasce normalizado uma única vez, ao entrar na biblioteca:
 * estáticos viram WebP ≤512 px; animados/vídeo mantêm os bytes se já
 * estiverem dentro dos limites (o canvas achataria a animação).
 */
import {
  MAX_IMAGE_SOURCE_BYTES,
  isAnimatedImage,
  isCompressibleImage,
} from "../media/imagePolicy.ts";

/** Lado maior máximo de um sticker (padrão 512×512 do WhatsApp/Telegram). */
export const MAX_STICKER_EDGE = 512;
/** Teto do resultado de um sticker estático já convertido. */
export const MAX_STATIC_STICKER_BYTES = 512 * 1024;
/** Teto de um sticker animado/GIF/WebP que mantém os bytes originais. */
export const MAX_ANIMATED_STICKER_BYTES = 1024 * 1024;
/** Teto de um vídeo-sticker curto que mantém os bytes originais. */
export const MAX_VIDEO_STICKER_BYTES = 1024 * 1024;
/** Duração máxima de um vídeo-sticker. */
export const MAX_VIDEO_STICKER_MS = 5000;

export type StickerRejectReason =
  | "unsupported-format"
  | "too-large-source"
  | "too-large-dimensions"
  | "too-large-file"
  | "too-long";

export type StickerDecision =
  | { action: "convert-static" }
  | { action: "keep-animated" }
  | { action: "keep-video" }
  | { action: "reject"; reason: StickerRejectReason };

export interface StickerCandidate {
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  /** Só vídeo: duração conhecida quando o probe a apurou. */
  durationMs?: number;
  /** Cabeçalho (~1 KiB) para detetar WebP/APNG animados sem mime fiável. */
  headerBytes?: Uint8Array;
}

const STATIC_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const VIDEO_STICKER_MIMES = new Set(["video/webm", "video/mp4"]);

function normalizeMime(mimeType = ""): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

function exceedsEdge(c: StickerCandidate): boolean {
  return (
    (typeof c.width === "number" && c.width > MAX_STICKER_EDGE) ||
    (typeof c.height === "number" && c.height > MAX_STICKER_EDGE)
  );
}

/**
 * Decide o destino de um candidato. Dimensões/duração ausentes não rejeitam
 * aqui: o probe em `normalizeSticker` apura-as antes de voltar a decidir —
 * na dúvida, rejeitar às cegas perderia stickers válidos.
 */
export function evaluateStickerCandidate(c: StickerCandidate): StickerDecision {
  const mime = normalizeMime(c.mimeType);
  const size = typeof c.sizeBytes === "number" && c.sizeBytes > 0 ? c.sizeBytes : 0;

  if (mime.startsWith("video/")) {
    if (!VIDEO_STICKER_MIMES.has(mime)) return { action: "reject", reason: "unsupported-format" };
    if (exceedsEdge(c)) return { action: "reject", reason: "too-large-dimensions" };
    if (size > MAX_VIDEO_STICKER_BYTES) return { action: "reject", reason: "too-large-file" };
    if (typeof c.durationMs === "number" && c.durationMs > MAX_VIDEO_STICKER_MS) {
      return { action: "reject", reason: "too-long" };
    }
    return { action: "keep-video" };
  }

  if (!mime.startsWith("image/")) return { action: "reject", reason: "unsupported-format" };

  // SVG fora: scripts/referências externas e rasterização variável — como
  // anexo normal continua a poder ser enviado.
  if (mime === "image/svg+xml") return { action: "reject", reason: "unsupported-format" };

  if (isAnimatedImage(c.headerBytes, mime)) {
    if (exceedsEdge(c)) return { action: "reject", reason: "too-large-dimensions" };
    if (size > MAX_ANIMATED_STICKER_BYTES) return { action: "reject", reason: "too-large-file" };
    return { action: "keep-animated" };
  }

  if (!STATIC_IMAGE_MIMES.has(mime) || !isCompressibleImage(mime, c.headerBytes)) {
    return { action: "reject", reason: "unsupported-format" };
  }
  if (size > MAX_IMAGE_SOURCE_BYTES) return { action: "reject", reason: "too-large-source" };
  return { action: "convert-static" };
}

/** Metadados de um sticker guardado (sem bytes — esses vivem no IndexedDB). */
export interface StoredStickerMeta {
  /** Hash dos bytes normalizados: identidade e chave de dedupe. */
  id: string;
  name: string;
  mimeType: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  createdAt: number;
  lastUsedAt: number;
  useCount: number;
}

/** Ordem do picker: usados mais recentemente primeiro, depois mais recentes. */
export function sortStickers<T extends Pick<StoredStickerMeta, "createdAt" | "lastUsedAt">>(
  stickers: readonly T[],
): T[] {
  return [...stickers].sort(
    (a, b) => b.lastUsedAt - a.lastUsedAt || b.createdAt - a.createdAt,
  );
}

/** true quando o sticker já está na biblioteca (para o menu mostrar "guardado"). */
export function isStickerSaved(
  stickers: readonly Pick<StoredStickerMeta, "id">[],
  id: string,
): boolean {
  return stickers.some((s) => s.id === id);
}
