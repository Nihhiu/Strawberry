import {
  IMAGE_PRESETS,
  buildCompressionAttempts,
  computeTargetDimensions,
  nextOutputName,
  type ImageCompressionPreset,
} from "./imagePolicy";

/**
 * Pipeline de compressão no browser (canvas): descodifica respeitando a
 * orientação EXIF, redimensiona só para baixo, escolhe o formato (JPEG opaco,
 * WebP/PNG com transparência) e, quando é preciso caber num limite, percorre
 * uma escada de qualidade/dimensões. Os metadados EXIF/GPS não sobrevivem ao
 * redesenho no canvas. Funciona só em browser (não importar em testes Node).
 */

export class ImageCompressionError extends Error {
  readonly code: "too-large" | "decode" | "encode";

  constructor(code: ImageCompressionError["code"], message: string) {
    super(message);
    this.name = "ImageCompressionError";
    this.code = code;
  }
}

export interface CompressImageOptions {
  /** Limite em bytes que o resultado tem de respeitar quando `mustFit`. */
  limitBytes: number;
  preset: ImageCompressionPreset;
  /** Se true e o original exceder `limitBytes`, tenta até caber no limite. */
  mustFit: boolean;
  signal?: AbortSignal;
}

export interface CompressImageResult {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
  name: string;
  /** true = nenhuma saída foi mais leve (ou não cabia no limite); envia o original. */
  keptOriginal: boolean;
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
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

function loadImageElement(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const img = new Image();
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = () => {
      cleanup();
      reject(new ImageCompressionError("decode", "Could not decode image"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    img.decoding = "async";
    img.src = url;
  });
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

function bitmapSource(bitmap: ImageBitmap): DecodedSource {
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
}

/**
 * Lê as dimensões (já com orientação EXIF aplicada, tal como o browser mostra)
 * sem descodificar o bitmap completo. Em Chromium um `<img>` não pintado só
 * descodifica o cabeçalho até ser necessário, pelo que isto evita alocar o
 * RGBA da fonte em resolução máxima só para saber o tamanho alvo.
 */
async function probeImageDimensions(
  file: File,
  signal?: AbortSignal,
): Promise<{ width: number; height: number } | null> {
  if (typeof Image === "undefined" || typeof URL === "undefined") return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url, signal);
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    img.src = "";
    if (width > 0 && height > 0) return { width, height };
    return null;
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeImage(
  file: File,
  signal?: AbortSignal,
  resize?: { width: number; height: number },
): Promise<DecodedSource> {
  throwIfAborted(signal);
  if (typeof createImageBitmap === "function") {
    let bitmapPromise: Promise<ImageBitmap> | undefined;
    try {
      // `from-image` aplica a orientação EXIF, tal como o browser a mostra.
      const options: ImageBitmapOptions = { imageOrientation: "from-image" };
      if (resize) {
        // Descodifica já no tamanho máximo do preset, sem passar pelo RGBA
        // em resolução total. `resizeQuality: "high"` mantém o downscale suave.
        options.resizeWidth = Math.max(1, resize.width);
        options.resizeHeight = Math.max(1, resize.height);
        options.resizeQuality = "high";
      }
      bitmapPromise = createImageBitmap(file, options);
      const bitmap = await raceAbort(bitmapPromise, signal);
      return bitmapSource(bitmap);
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
      // Opções/descodificador alternativo: cai para <img> (ex.: browser antigo).
    }
  }
  throwIfAborted(signal);
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url, signal);
    if (!img.naturalWidth || !img.naturalHeight) {
      throw new ImageCompressionError("decode", "Empty image dimensions");
    }
    let closed = false;
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => {
        if (closed) return;
        closed = true;
        // Limpar o `src` liberta o bitmap descodificado do <img> de imediato.
        img.src = "";
        URL.revokeObjectURL(url);
      },
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

let webpEncodeSupport: boolean | null = null;

export function supportsWebpEncoding(): boolean {
  if (webpEncodeSupport !== null) return webpEncodeSupport;
  const probe = document.createElement("canvas");
  try {
    probe.width = 1;
    probe.height = 1;
    webpEncodeSupport = probe.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    webpEncodeSupport = false;
  } finally {
    probe.width = 0;
    probe.height = 0;
  }
  return webpEncodeSupport;
}

function sourceHasAlpha(
  source: CanvasImageSource,
  width: number,
  height: number,
  mimeType: string,
): boolean {
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  if (mime === "image/jpeg" || mime === "image/jpg") return false;
  const probe = document.createElement("canvas");
  try {
    const sample = 64;
    const scale = Math.min(1, sample / Math.max(width, height));
    const sampleWidth = Math.max(1, Math.round(width * scale));
    const sampleHeight = Math.max(1, Math.round(height * scale));
    probe.width = sampleWidth;
    probe.height = sampleHeight;
    const probeCtx = probe.getContext("2d", { willReadFrequently: true });
    if (!probeCtx) return false;
    probeCtx.drawImage(source, 0, 0, sampleWidth, sampleHeight);
    const data = probeCtx.getImageData(0, 0, sampleWidth, sampleHeight).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 255) return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    probe.width = 0;
    probe.height = 0;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
  signal?: AbortSignal,
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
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
          if (signal?.aborted) {
            reject(abortError());
            return;
          }
          if (blob) resolve(blob);
          else reject(new ImageCompressionError("encode", "Canvas encoding returned no blob"));
        },
        mimeType,
        quality,
      );
    } catch (error) {
      cleanup();
      reject(
        error instanceof ImageCompressionError
          ? error
          : new ImageCompressionError("encode", "Canvas encoding failed"),
      );
    }
  });
}

function normalizeMime(type: string, fallback: string): string {
  const clean = type.split(";")[0].trim().toLowerCase();
  return clean || fallback;
}

export async function compressImage(
  file: File,
  options: CompressImageOptions,
): Promise<CompressImageResult> {
  const { preset, limitBytes, signal } = options;
  const spec = IMAGE_PRESETS[preset] ?? IMAGE_PRESETS.balanced;
  const mustFit = options.mustFit && Number.isFinite(limitBytes) && file.size > limitBytes;
  const attempts = buildCompressionAttempts(preset, mustFit);

  // Com createImageBitmap, sonda primeiro só as dimensões e descodifica já no
  // tamanho máximo do preset (evita o RGBA da fonte em resolução total).
  const probeDims =
    typeof createImageBitmap === "function" ? await probeImageDimensions(file, signal) : null;
  throwIfAborted(signal);
  const resizeTarget = probeDims
    ? computeTargetDimensions(probeDims.width, probeDims.height, spec.maxEdge)
    : null;
  const decoded = await decodeImage(file, signal, resizeTarget ?? undefined);
  try {
    throwIfAborted(signal);
    const sourceWidth = probeDims?.width ?? decoded.width;
    const sourceHeight = probeDims?.height ?? decoded.height;
    const originalMime = normalizeMime(file.type, "");
    const hasAlpha = sourceHasAlpha(decoded.source, decoded.width, decoded.height, originalMime);
    const outputMime = hasAlpha
      ? supportsWebpEncoding()
        ? "image/webp"
        : "image/png"
      : "image/jpeg";
    // PNG ignora `quality`: não vale a pena repetir a mesma dimensão 3 vezes.
    const effectiveAttempts =
      outputMime === "image/png"
        ? attempts.filter(
            (attempt, index) => attempts.findIndex((a) => a.edgeFactor === attempt.edgeFactor) === index,
          )
        : attempts;

    const canvas = document.createElement("canvas");
    let chosen: { blob: Blob; width: number; height: number } | null = null;

    try {
      for (const attempt of effectiveAttempts) {
        throwIfAborted(signal);
        const edge = Math.max(1, Math.round(spec.maxEdge * attempt.edgeFactor));
        const dims = computeTargetDimensions(sourceWidth, sourceHeight, edge);
        if (!dims) throw new ImageCompressionError("decode", "Invalid image dimensions");
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new ImageCompressionError("encode", "Canvas 2D context unavailable");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.clearRect(0, 0, dims.width, dims.height);
        if (outputMime === "image/jpeg") {
          // JPEG não tem transparência: fundo branco em vez de preto.
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, dims.width, dims.height);
        }
        ctx.drawImage(decoded.source, 0, 0, dims.width, dims.height);
        throwIfAborted(signal);
        const blob = await canvasToBlob(canvas, outputMime, attempt.quality, signal);
        throwIfAborted(signal);
        if (mustFit) {
          if (blob.size <= limitBytes) {
            chosen = { blob, width: dims.width, height: dims.height };
            break;
          }
        } else {
          if (blob.size < file.size) chosen = { blob, width: dims.width, height: dims.height };
          break;
        }
      }
    } finally {
      // Liberta já o backing store do canvas (2D context pode ser reutilizado
      // entre tentativas, mas não depois de devolvermos o blob final).
      canvas.width = 0;
      canvas.height = 0;
    }

    if (chosen) {
      const mimeType = normalizeMime(chosen.blob.type, outputMime);
      return {
        blob: chosen.blob,
        width: chosen.width,
        height: chosen.height,
        mimeType,
        name: nextOutputName(file.name || "image", mimeType),
        keptOriginal: false,
      };
    }

    if (mustFit) {
      throw new ImageCompressionError(
        "too-large",
        `Couldn't compress image under the ${limitBytes} byte limit`,
      );
    }

    return {
      blob: file,
      width: sourceWidth,
      height: sourceHeight,
      mimeType: originalMime || normalizeMime(file.type, "image/jpeg"),
      name: file.name,
      keptOriginal: true,
    };
  } finally {
    decoded.close();
  }
}
