import { isAnimatedImage } from "./imagePolicy.ts";

/**
 * Upscale de alta qualidade para o zoom do lightbox.
 *
 * `sharp` (libvips) é nativo de Node e não corre dentro do webview do Tauri;
 * além disso, nenhum resampler recupera detalhe que não existe no ficheiro.
 * O que realmente evita o aspecto "blurry" é (1) fazer o resample em canvas
 * com `imageSmoothingQuality: "high"`, (2) aplicar um unsharp mask ligeiro e
 * (3) apresentar o resultado ~1:1 em píxeis de ecrã, em vez de deixar o CSS
 * `scale()` bilinear interpolá-lo. Os bytes são lidos por `fetch(url)` → blob
 * (mesmo caminho do download), para o canvas não ficar "tainted" em URLs de
 * bridge e permitir `getImageData`/`toBlob`.
 */

export const MAX_UPSCALE_EDGE = 2200;
export const SHARPEN_AMOUNT = 0.32;
export const MIN_SHARPEN_ZOOM = 1.25;
/** Acima disto o unsharp mask custa mais do que o benefício visual. */
const SHARPEN_MAX_PIXELS = 2_400_000;

export interface UpscaleDimensions {
  width: number;
  height: number;
}

/** Dimensões-alvo do bitmap ampliado, ou null quando não há ganho (ou não é upscale). */
export function computeUpscaleDimensions(
  width: number,
  height: number,
  zoom: number,
  maxEdge: number = MAX_UPSCALE_EDGE,
): UpscaleDimensions | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  if (!Number.isFinite(zoom) || zoom <= 1.01 || !Number.isFinite(maxEdge) || maxEdge <= 0) {
    return null;
  }
  const scale = Math.min(zoom, maxEdge / Math.max(width, height));
  if (scale <= 1) return null;
  const outWidth = Math.max(1, Math.round(width * scale));
  const outHeight = Math.max(1, Math.round(height * scale));
  if (outWidth <= width && outHeight <= height) return null;
  return { width: outWidth, height: outHeight };
}

/** Convolução 3×3 do tipo unsharp mask (mesma ideia do `sharp().sharpen()`). */
export function applyUnsharpMask(
  imageData: ImageData,
  amount: number = SHARPEN_AMOUNT,
): void {
  const { width, height, data } = imageData;
  const center = 1 + 4 * amount;
  const side = -amount;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) {
    const up = Math.max(0, y - 1) * width;
    const mid = y * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 1);
      const right = Math.min(width - 1, x + 1);
      const i = (mid + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[i + c] =
          center * data[i + c] +
          side *
            (data[(mid + left) * 4 + c] +
              data[(mid + right) * 4 + c] +
              data[(up + x) * 4 + c] +
              data[(down + x) * 4 + c]);
      }
      out[i + 3] = data[i + 3];
    }
  }
  imageData.data.set(out);
}

export interface UpscaleResult {
  url: string;
  width: number;
  height: number;
  revoke: () => void;
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function decodeBlob(blob: Blob, signal?: AbortSignal): Promise<DecodedSource> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
      if (signal?.aborted) {
        onAbort();
        return;
      }
      const el = new Image();
      const cleanup = () => {
        el.onload = null;
        el.onerror = null;
        signal?.removeEventListener("abort", onAbort);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      el.onload = () => {
        cleanup();
        resolve(el);
      };
      el.onerror = () => {
        cleanup();
        reject(new Error("Could not decode image"));
      };
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    canvas.toBlob(
      (blob) => {
        signal?.removeEventListener("abort", onAbort);
        if (signal?.aborted) onAbort();
        else if (blob) resolve(blob);
        else reject(new Error("Canvas encoding failed"));
      },
      "image/png",
    );
  });
}

/**
 * Gera uma versão ampliada e nitidificada de `url`. Devolve `null` quando não
 * há upscale (zoom ≤ 1, imagem animada/vetorial, demasiado grande ou erro de
 * rede/CORS) — nesse caso o lightbox mostra o original com `image-rendering`.
 */
export async function upscaleImage(
  url: string,
  zoom: number,
  signal?: AbortSignal,
): Promise<UpscaleResult | null> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    const header = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
    if (isAnimatedImage(header, blob.type)) return null;

    const decoded = await decodeBlob(blob, signal);
    try {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const dims = computeUpscaleDimensions(decoded.width, decoded.height, zoom);
      if (!dims) return null;
      const pixels = dims.width * dims.height;
      const canvas = document.createElement("canvas");
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext("2d", {
        willReadFrequently: pixels <= SHARPEN_MAX_PIXELS,
      });
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.clearRect(0, 0, dims.width, dims.height);
      ctx.drawImage(decoded.source, 0, 0, dims.width, dims.height);
      if (pixels <= SHARPEN_MAX_PIXELS && zoom >= MIN_SHARPEN_ZOOM) {
        const imageData = ctx.getImageData(0, 0, dims.width, dims.height);
        applyUnsharpMask(imageData);
        ctx.putImageData(imageData, 0, 0);
      }
      const output = await canvasToBlob(canvas, signal);
      const objectUrl = URL.createObjectURL(output);
      return {
        url: objectUrl,
        width: dims.width,
        height: dims.height,
        revoke: () => URL.revokeObjectURL(objectUrl),
      };
    } finally {
      decoded.close();
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return null;
  }
}
