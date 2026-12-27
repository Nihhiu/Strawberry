/**
 * Normalização de stickers no browser (canvas + probe de vídeo).
 *
 * - Estáticos: decode (respeitando EXIF) → canvas ≤512 px → WebP (PNG se o
 *   encode WebP não existir), escada de qualidade para caber no teto.
 * - Animados (GIF/WebP/APNG) e vídeo curto: bytes intactos quando a política
 *   (`stickerPolicy.ts`) aceita — recomprimir achataria a animação.
 *
 * Só browser: não importar em testes Node (ver `stickerPolicy.test.mjs`).
 */
import { computeTargetDimensions, nextOutputName } from "../media/imagePolicy";
import { supportsWebpEncoding } from "../media/compressImage";
import {
  MAX_STATIC_STICKER_BYTES,
  MAX_STICKER_EDGE,
  evaluateStickerCandidate,
  type StickerRejectReason,
} from "./stickerPolicy";

export class StickerError extends Error {
  readonly code: StickerRejectReason | "decode" | "encode";

  constructor(code: StickerError["code"], message: string) {
    super(message);
    this.name = "StickerError";
    this.code = code;
  }
}

export interface NormalizedSticker {
  blob: Blob;
  /** Primeiro frame estático (≤512 px) para o picker em reduced-motion. */
  posterBlob?: Blob;
  name: string;
  mimeType: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  animated: boolean;
  video: boolean;
}

export interface NormalizeStickerOptions {
  name?: string;
  /** Mime quando o Blob vem sem tipo (ex.: fetch de bridge antiga). */
  mimeType?: string;
  signal?: AbortSignal;
}

const STATIC_ATTEMPTS = [
  { edge: MAX_STICKER_EDGE, quality: 0.85 },
  { edge: MAX_STICKER_EDGE, quality: 0.7 },
  { edge: 384, quality: 0.7 },
  { edge: 256, quality: 0.6 },
];

function withMime(blob: Blob, mimeType?: string): Blob {
  const type = blob.type || mimeType || "";
  return type && type !== blob.type ? new Blob([blob], { type }) : blob;
}

async function readHeader(blob: Blob): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  } catch {
    return undefined;
  }
}

async function probeImageDimensions(
  blob: Blob,
): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      const dims = { width: bitmap.width, height: bitmap.height };
      try {
        bitmap.close();
      } catch {
        /* já fechado */
      }
      if (dims.width > 0 && dims.height > 0) return dims;
    } catch {
      /* cai para <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      const timer = window.setTimeout(() => resolve(null), 3000);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve(
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? { width: img.naturalWidth, height: img.naturalHeight }
            : null,
        );
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideo(
  blob: Blob,
): Promise<{ width: number; height: number; durationMs?: number } | null> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement("video");
      const timer = window.setTimeout(() => resolve(null), 3000);
      video.preload = "metadata";
      video.muted = true;
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve(
          video.videoWidth > 0 && video.videoHeight > 0
            ? {
                width: video.videoWidth,
                height: video.videoHeight,
                durationMs: Number.isFinite(video.duration)
                  ? Math.round(video.duration * 1000)
                  : undefined,
              }
            : null,
        );
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeStatic(
  blob: Blob,
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => {
          try {
            bitmap.close();
          } catch {
            /* já fechado */
          }
        },
      };
    } catch {
      /* cai para <img> */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new StickerError("decode", "Could not decode image"));
      el.decoding = "async";
      el.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) {
      throw new StickerError("decode", "Empty image dimensions");
    }
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => {
        img.src = "";
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/** Poster quase todo transparente não mostra o sticker na grelha (frames
 * iniciais parciais de GIFs otimizados): nesses casos não guardamos poster e
 * o tile cai para a fonte animada. Amostra o canal alpha já desenhado. */
function hasVisiblePixels(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    let visible = 0;
    let sampled = 0;
    for (let i = 3; i < data.length; i += 16) {
      sampled += 1;
      if (data[i] > 8) visible += 1;
    }
    return sampled === 0 || visible / sampled >= 0.005;
  } catch {
    return true;
  }
}

async function captureImagePoster(blob: Blob): Promise<Blob | undefined> {
  let decoded: { source: CanvasImageSource; width: number; height: number; close: () => void } | undefined;
  try {
    decoded = await decodeStatic(blob);
    const dims = computeTargetDimensions(decoded.width, decoded.height, MAX_STICKER_EDGE);
    if (!dims) return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.clearRect(0, 0, dims.width, dims.height);
    ctx.drawImage(decoded.source, 0, 0, dims.width, dims.height);
    if (!hasVisiblePixels(ctx, dims.width, dims.height)) return undefined;
    return await canvasToBlob(canvas, supportsWebpEncoding() ? "image/webp" : "image/png", 0.8);
  } catch {
    return undefined;
  } finally {
    decoded?.close();
  }
}

async function captureVideoPoster(blob: Blob): Promise<Blob | undefined> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<Blob | undefined>((resolve) => {
      const video = document.createElement("video");
      const timer = window.setTimeout(() => resolve(undefined), 3000);
      const finish = (value: Blob | undefined) => {
        window.clearTimeout(timer);
        resolve(value);
      };
      video.preload = "auto";
      video.muted = true;
      video.playsInline = true;
      video.onloadeddata = () => {
        video.currentTime = Math.min(0.1, (video.duration || 0) / 2 || 0);
      };
      video.onseeked = () => {
        try {
          if (!video.videoWidth || !video.videoHeight) {
            finish(undefined);
            return;
          }
          const dims = computeTargetDimensions(
            video.videoWidth,
            video.videoHeight,
            MAX_STICKER_EDGE,
          );
          if (!dims) {
            finish(undefined);
            return;
          }
          const canvas = document.createElement("canvas");
          canvas.width = dims.width;
          canvas.height = dims.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            finish(undefined);
            return;
          }
          ctx.drawImage(video, 0, 0, dims.width, dims.height);
          if (!hasVisiblePixels(ctx, dims.width, dims.height)) {
            finish(undefined);
            return;
          }
          void canvasToBlob(canvas, supportsWebpEncoding() ? "image/webp" : "image/png", 0.8)
            .then((poster) => finish(poster))
            .catch(() => finish(undefined));
        } catch {
          finish(undefined);
        }
      };
      video.onerror = () => finish(undefined);
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new StickerError("encode", "Canvas encoding returned no blob")),
        mimeType,
        quality,
      );
    } catch {
      reject(new StickerError("encode", "Canvas encoding failed"));
    }
  });
}

/**
 * Normaliza um blob para sticker guardável. Lança `StickerError` com código
 * estável (`unsupported-format`, `too-large-*`, `too-long`, `decode`,
 * `encode`) para a UI traduzir a razão da recusa.
 */
export async function normalizeSticker(
  rawBlob: Blob,
  options: NormalizeStickerOptions = {},
): Promise<NormalizedSticker> {
  if (options.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const blob = withMime(rawBlob, options.mimeType);
  const mimeType = (blob.type || options.mimeType || "").split(";")[0].trim().toLowerCase();
  const headerBytes = mimeType.startsWith("image/") ? await readHeader(blob) : undefined;
  const isVideo = mimeType.startsWith("video/");
  const probe: { width: number; height: number; durationMs?: number } | null = isVideo
    ? await probeVideo(blob)
    : mimeType.startsWith("image/")
      ? await probeImageDimensions(blob)
      : null;

  const decision = evaluateStickerCandidate({
    mimeType,
    sizeBytes: blob.size,
    width: probe?.width,
    height: probe?.height,
    durationMs: isVideo ? probe?.durationMs : undefined,
    headerBytes,
  });
  if (decision.action === "reject") {
    throw new StickerError(decision.reason, `Sticker rejected: ${decision.reason}`);
  }

  if (decision.action === "keep-video" || decision.action === "keep-animated") {
    // Poster estático best-effort: o picker mostra-o por omissão e só troca
    // para a fonte animada em hover/focus (nunca com reduced-motion).
    const posterBlob =
      decision.action === "keep-video"
        ? await captureVideoPoster(blob)
        : await captureImagePoster(blob);
    return {
      blob,
      posterBlob,
      name: options.name || "sticker",
      mimeType,
      width: probe?.width,
      height: probe?.height,
      sizeBytes: blob.size,
      animated: decision.action === "keep-animated",
      video: decision.action === "keep-video",
    };
  }

  // Estático: converte para WebP/PNG ≤512 px preservando o rácio.
  const decoded = await decodeStatic(blob);
  try {
    const outputMime = supportsWebpEncoding() ? "image/webp" : "image/png";
    const canvas = document.createElement("canvas");
    let chosen: { blob: Blob; width: number; height: number } | null = null;
    try {
      for (const attempt of STATIC_ATTEMPTS) {
        if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
        const dims = computeTargetDimensions(decoded.width, decoded.height, attempt.edge);
        if (!dims) throw new StickerError("decode", "Invalid image dimensions");
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new StickerError("encode", "Canvas 2D context unavailable");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.clearRect(0, 0, dims.width, dims.height);
        ctx.drawImage(decoded.source, 0, 0, dims.width, dims.height);
        const encoded = await canvasToBlob(canvas, outputMime, attempt.quality);
        chosen = { blob: encoded, width: dims.width, height: dims.height };
        if (encoded.size <= MAX_STATIC_STICKER_BYTES) break;
      }
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (!chosen || chosen.blob.size > MAX_STATIC_STICKER_BYTES) {
      throw new StickerError("too-large-file", "Sticker still too large after conversion");
    }
    const outMime = chosen.blob.type || outputMime;
    return {
      blob: chosen.blob,
      name: nextOutputName(options.name || "sticker", outMime),
      mimeType: outMime,
      width: chosen.width,
      height: chosen.height,
      sizeBytes: chosen.blob.size,
      animated: false,
      video: false,
    };
  } finally {
    decoded.close();
  }
}

/** Descarrega bytes de um anexo (URL da bridge) para normalizar como sticker. */
export async function fetchStickerBlob(
  url: string,
  mimeType?: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return withMime(await res.blob(), mimeType);
}
