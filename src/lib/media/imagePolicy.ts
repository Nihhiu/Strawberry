/**
 * Política de compressão de imagens (pura, sem DOM/browser): modos, presets,
 * limites de extensão e deteção de formatos que não devem ser recomprimidos.
 * O pipeline de canvas vive em `compressImage.ts`; aqui só há decisões testáveis
 * em Node (`imagePolicy.test.mjs`).
 */

export const IMAGE_COMPRESSION_MODES = ["limit", "always", "never"] as const;
export type ImageCompressionMode = (typeof IMAGE_COMPRESSION_MODES)[number];

export const IMAGE_COMPRESSION_PRESETS = ["smaller", "balanced", "sharper"] as const;
export type ImageCompressionPreset = (typeof IMAGE_COMPRESSION_PRESETS)[number];

/** Limite por omissão quando a extensão não declara `limits.imageBytes`. */
export const DEFAULT_IMAGE_LIMIT_BYTES = 10 * 1024 * 1024;
/** Teto de segurança: um manifesto não pode declarar um limite arbitrariamente alto. */
export const MAX_IMAGE_LIMIT_BYTES = 100 * 1024 * 1024;
/**
 * Acima disto o ficheiro nem chega a ser descodificado (proteção de memória).
 * Um bitmap RGBA ocupa ~4 bytes por píxel, pelo que um ficheiro comprimido de
 * 25 MiB já pode descodificar para centenas de MiB; 25 MiB cobre fotos normais
 * de 12–24 MP sem abrir a porta a picos de memória descontrolados.
 */
export const MAX_IMAGE_SOURCE_BYTES = 25 * 1024 * 1024;

export interface ImagePresetSpec {
  /** Lado maior máximo, em píxeis. Nunca amplia imagens mais pequenas. */
  maxEdge: number;
  /** Qualidade lossy (0–1) para JPEG/WebP. PNG não usa. */
  quality: number;
}

export const IMAGE_PRESETS: Record<ImageCompressionPreset, ImagePresetSpec> = {
  smaller: { maxEdge: 1280, quality: 0.65 },
  balanced: { maxEdge: 1920, quality: 0.8 },
  sharper: { maxEdge: 2560, quality: 0.9 },
};

export function isImageCompressionMode(value: unknown): value is ImageCompressionMode {
  return typeof value === "string" && (IMAGE_COMPRESSION_MODES as readonly string[]).includes(value);
}

export function isImageCompressionPreset(value: unknown): value is ImageCompressionPreset {
  return typeof value === "string" && (IMAGE_COMPRESSION_PRESETS as readonly string[]).includes(value);
}

/** Limite efetivo em bytes: inteiro positivo declarado pela extensão, limitado
 *  ao teto da app; qualquer valor inválido/ausente cai no default de 10 MiB. */
export function effectiveImageLimitBytes(declared?: unknown): number {
  if (typeof declared === "number" && Number.isSafeInteger(declared) && declared > 0) {
    return Math.min(declared, MAX_IMAGE_LIMIT_BYTES);
  }
  return DEFAULT_IMAGE_LIMIT_BYTES;
}

/** Estado inicial da checkbox "Comprimir" ao anexar uma imagem estática. */
export function shouldCompressOnAttach(
  mode: ImageCompressionMode,
  sizeBytes: number,
  limitBytes: number = DEFAULT_IMAGE_LIMIT_BYTES,
): boolean {
  if (mode === "always") return true;
  if (mode === "never") return false;
  return sizeBytes > effectiveImageLimitBytes(limitBytes);
}

/** Reduz proporcionalmente para caber em `maxEdge` no lado maior; nunca amplia. */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const longest = Math.max(width, height);
  const edge = Number.isFinite(maxEdge) && maxEdge > 0 ? maxEdge : longest;
  const scale = Math.min(1, edge / longest);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface CompressionAttempt {
  /** Fator aplicado ao `maxEdge` do preset (1 = dimensão máxima do preset). */
  edgeFactor: number;
  /** Qualidade lossy do encode. */
  quality: number;
}

/**
 * Escada de tentativas. Sem obrigação de caber no limite há só uma tentativa
 * (preset tal e qual). Para caber no limite: primeiro baixa qualidade nas
 * dimensões do preset, depois reduz dimensões; a primeira saída ≤ limite ganha.
 */
export function buildCompressionAttempts(
  preset: ImageCompressionPreset,
  mustFit: boolean,
): CompressionAttempt[] {
  const spec = IMAGE_PRESETS[preset] ?? IMAGE_PRESETS.balanced;
  if (!mustFit) return [{ edgeFactor: 1, quality: spec.quality }];
  const qualities: number[] = [];
  for (const raw of [spec.quality, Math.max(0.5, spec.quality - 0.12), 0.5]) {
    const quality = Math.round(Math.min(1, Math.max(0.1, raw)) * 100) / 100;
    if (!qualities.includes(quality)) qualities.push(quality);
  }
  const attempts: CompressionAttempt[] = [];
  for (const edgeFactor of [1, 0.75, 0.55]) {
    for (const quality of qualities) attempts.push({ edgeFactor, quality });
  }
  return attempts;
}

const OUTPUT_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const IMAGE_EXTENSION_FORMATS: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".ico": "image/x-icon",
};

/**
 * Ajusta a extensão do nome para corresponder ao formato codificado.
 * Sem extensão, acrescenta a do formato; extensões que não são de imagem
 * conhecida ficam intactas.
 */
export function nextOutputName(name: string, mimeType: string): string {
  const normalized = mimeType.split(";")[0].trim().toLowerCase();
  const targetExt = OUTPUT_EXTENSIONS[normalized];
  if (!targetExt) return name;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return `${name}.${targetExt}`;
  const ext = name.slice(dot).toLowerCase();
  const currentFormat = IMAGE_EXTENSION_FORMATS[ext];
  if (!currentFormat) return name;
  if (
    currentFormat === normalized &&
    (ext === `.${targetExt}` || (normalized === "image/jpeg" && ext === ".jpeg"))
  ) {
    return name;
  }
  return `${name.slice(0, dot)}.${targetExt}`;
}

function normalizeMime(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

function hasAscii(bytes: Uint8Array, text: string, start: number, end: number): boolean {
  if (text.length === 0 || bytes.length < text.length) return false;
  const codes: number[] = [];
  for (let i = 0; i < text.length; i++) codes.push(text.charCodeAt(i));
  const limit = Math.min(end, bytes.length) - codes.length;
  for (let i = Math.max(0, start); i <= limit; i++) {
    let match = true;
    for (let j = 0; j < codes.length; j++) {
      if (bytes[i + j] !== codes[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPngHeader(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  return PNG_SIGNATURE.every((byte, i) => bytes[i] === byte);
}

/**
 * Deteta formatos animados/vetoriais que ficam como estão: GIF, SVG, APNG
 * (chunk `acTL`) e WebP animado (chunks `ANIM`/`ANMF`). Basta o cabeçalho
 * (primeiros ~1 KiB) do ficheiro.
 */
export function isAnimatedImage(headerBytes: Uint8Array | undefined, mimeType = ""): boolean {
  const mime = normalizeMime(mimeType);
  if (mime === "image/gif" || mime === "image/svg+xml" || mime === "image/apng") return true;
  if (!headerBytes || headerBytes.length === 0) return false;
  if (hasAscii(headerBytes, "GIF87a", 0, 6) || hasAscii(headerBytes, "GIF89a", 0, 6)) return true;
  if (isPngHeader(headerBytes)) {
    // `acTL` é o chunk de controlo de animação do APNG, antes de `IDAT`.
    if (hasAscii(headerBytes, "acTL", 8, 1024)) return true;
  }
  if (hasAscii(headerBytes, "RIFF", 0, 4) && hasAscii(headerBytes, "WEBP", 8, 12)) {
    if (hasAscii(headerBytes, "ANIM", 12, 1024) || hasAscii(headerBytes, "ANMF", 12, 1024)) return true;
  }
  return false;
}

/** Imagem raster estática que o pipeline canvas pode recomprimir. */
export function isCompressibleImage(mimeType: string, headerBytes?: Uint8Array): boolean {
  const mime = normalizeMime(mimeType);
  if (!mime.startsWith("image/")) return false;
  if (mime === "image/gif" || mime === "image/svg+xml" || mime === "image/apng") return false;
  return !isAnimatedImage(headerBytes, mime);
}

export function formatBytes(sizeBytes: number): string {
  const safe = Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : 0;
  const mb = safe / (1024 * 1024);
  if (mb >= 1) {
    const rounded = Math.round(mb * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(safe / 1024))} KB`;
}

/** Poupança percentual inteira (0–100), para o feedback "−85%". */
export function sizeSavingsPercent(originalBytes: number, compressedBytes: number): number {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0 || !Number.isFinite(compressedBytes)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((1 - compressedBytes / originalBytes) * 100)));
}
