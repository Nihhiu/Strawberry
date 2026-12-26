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

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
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

/**
 * Convolução 3×3 do tipo unsharp mask (mesma ideia do `sharp().sharpen()`).
 * Processa linha a linha com dois buffers do tamanho de uma linha em vez de
 * uma cópia integral `width*height*4` (poupa ~13 MiB num upscale 2200px).
 * O resultado numérico é idêntico ao da cópia integral.
 */
export function applyUnsharpMask(
  imageData: ImageData,
  amount: number = SHARPEN_AMOUNT,
): void {
  const { width, height, data } = imageData;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return;
  }
  const center = 1 + 4 * amount;
  const side = -amount;
  const rowBytes = width * 4;
  const prevRow = new Uint8ClampedArray(rowBytes);
  const outRow = new Uint8ClampedArray(rowBytes);
  prevRow.set(data.subarray(0, rowBytes));
  for (let y = 0; y < height; y++) {
    const midOffset = y * rowBytes;
    const downOffset = Math.min(height - 1, y + 1) * rowBytes;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 1);
      const right = Math.min(width - 1, x + 1);
      const x4 = x * 4;
      const mid = midOffset + x4;
      const leftEdge = midOffset + left * 4;
      const rightEdge = midOffset + right * 4;
      const down = downOffset + x4;
      for (let c = 0; c < 3; c++) {
        outRow[x4 + c] =
          center * data[mid + c] +
          side *
            (data[leftEdge + c] +
              data[rightEdge + c] +
              prevRow[x4 + c] +
              data[down + c]);
      }
      outRow[x4 + 3] = data[mid + 3];
    }
    // Guardar a linha original y (que passa a ser a linha "up" de y+1) antes
    // de a substituir pela linha processada.
    prevRow.set(data.subarray(midOffset, midOffset + rowBytes));
    data.set(outRow, midOffset);
  }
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
    let bitmapPromise: Promise<ImageBitmap> | undefined;
    try {
      bitmapPromise = createImageBitmap(blob, { imageOrientation: "from-image" });
      const bitmap = await raceAbort(bitmapPromise, signal);
      let closed = false;
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => {
          if (closed) return;
          closed = true;
          try {
            bitmap.close();
          } catch {
            /* já fechado */
          }
        },
      };
    } catch (error) {
      if (bitmapPromise) {
        void bitmapPromise.then(
          (bitmap) => {
            try {
              bitmap.close();
            } catch {
              /* já fechado */
            }
          },
          () => undefined,
        );
      }
      if (isAbortError(error)) throw error;
      // Descodificador alternativo: cai para <img>.
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const cleanup = () => {
        el.onload = null;
        el.onerror = null;
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        cleanup();
        reject(abortError());
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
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
    let closed = false;
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => {
        if (closed) return;
        closed = true;
        img.src = "";
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      canvas.toBlob(
        (blob) => {
          cleanup();
          if (signal?.aborted) reject(abortError());
          else if (blob) resolve(blob);
          else reject(new Error("Canvas encoding failed"));
        },
        "image/png",
      );
    } catch (error) {
      cleanup();
      reject(error);
    }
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
    let blob: Blob | null = await res.blob();
    const header = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
    if (isAnimatedImage(header, blob.type)) return null;

    const decoded = await decodeBlob(blob, signal);
    // O bitmap já está descodificado; libertar a referência ao blob comprimido
    // durante o unsharp mask e o encode PNG.
    blob = null;
    let canvas: HTMLCanvasElement | null = null;
    try {
      if (signal?.aborted) throw abortError();
      const dims = computeUpscaleDimensions(decoded.width, decoded.height, zoom);
      if (!dims) return null;
      const pixels = dims.width * dims.height;
      canvas = document.createElement("canvas");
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
      // A fonte já está no canvas: libertar o bitmap antes do unsharp/encode.
      decoded.close();
      if (pixels <= SHARPEN_MAX_PIXELS && zoom >= MIN_SHARPEN_ZOOM) {
        let imageData: ImageData | null = ctx.getImageData(0, 0, dims.width, dims.height);
        applyUnsharpMask(imageData);
        ctx.putImageData(imageData, 0, 0);
        imageData = null;
      }
      const output = await canvasToBlob(canvas, signal);
      if (signal?.aborted) throw abortError();
      const objectUrl = URL.createObjectURL(output);
      let revoked = false;
      return {
        url: objectUrl,
        width: dims.width,
        height: dims.height,
        revoke: () => {
          if (revoked) return;
          revoked = true;
          URL.revokeObjectURL(objectUrl);
        },
      };
    } finally {
      decoded.close();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  }
}
