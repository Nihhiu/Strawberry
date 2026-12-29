import type { AttachmentRef, Message } from "./providers/types";

/**
 * Helpers puros para anexos de mensagem: tipo/tamanho legíveis a partir dos
 * dados estruturados (`name`/`mimeType`/`sizeBytes`) com fallback para o
 * `meta` antigo (que em histórico antigo pode vir errado, ex.: "ZIP · 80 KB"
 * para um `.gp`), e deteção de placeholders antigos de anexo no texto
 * (`[CIOP.gp]` / `CIOP.gp`). Sem React nem DOM — testado em
 * `attachments.test.mjs`.
 */

export type AttachmentLike = Pick<AttachmentRef, "name"> &
  Partial<Pick<AttachmentRef, "meta" | "mimeType" | "sizeBytes" | "kind">>;

const MIME_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "application/zip": "ZIP",
  "application/x-zip-compressed": "ZIP",
  "application/x-rar-compressed": "RAR",
  "application/vnd.rar": "RAR",
  "application/x-7z-compressed": "7Z",
  "application/gzip": "GZ",
  "application/x-gzip": "GZ",
  "application/x-tar": "TAR",
  "application/x-bzip2": "BZ2",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "application/vnd.ms-excel": "XLS",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.ms-powerpoint": "PPT",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
  "application/vnd.oasis.opendocument.text": "ODT",
  "application/vnd.oasis.opendocument.spreadsheet": "ODS",
  "application/vnd.oasis.opendocument.presentation": "ODP",
  "application/rtf": "RTF",
  "text/rtf": "RTF",
  "text/plain": "TXT",
  "text/csv": "CSV",
  "text/html": "HTML",
  "text/markdown": "MD",
  "application/json": "JSON",
  "application/xml": "XML",
  "text/xml": "XML",
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "image/gif": "GIF",
  "image/heic": "HEIC",
  "image/svg+xml": "SVG",
  "video/mp4": "MP4",
  "video/quicktime": "MOV",
  "video/webm": "WEBM",
  "audio/mpeg": "MP3",
  "audio/ogg": "OGG",
  "audio/wav": "WAV",
  "audio/x-wav": "WAV",
  "audio/mp4": "M4A",
  "audio/aac": "AAC",
  "audio/flac": "FLAC",
};

const ARCHIVE_TYPES = new Set(["ZIP", "RAR", "7Z", "TAR", "GZ", "BZ2", "XZ"]);
const AUDIO_TYPES = new Set(["MP3", "OGG", "WAV", "M4A", "AAC", "FLAC", "OPUS"]);
const VIDEO_TYPES = new Set(["MP4", "MOV", "WEBM", "MKV", "AVI"]);
const SPREADSHEET_TYPES = new Set(["XLS", "XLSX", "CSV", "ODS"]);
const CODE_TYPES = new Set([
  "JSON",
  "XML",
  "HTML",
  "HTM",
  "JS",
  "TS",
  "TSX",
  "JSX",
  "CSS",
  "MD",
  "YAML",
  "YML",
  "SQL",
]);

function extensionOf(name?: string): string | undefined {
  const trimmed = name?.trim() ?? "";
  if (!trimmed) return undefined;
  const base = trimmed.split(/[\\/]/).pop() ?? trimmed;
  const dot = base.lastIndexOf(".");
  // Sem extensão, ficheiro escondido (".env") ou ponto final.
  if (dot <= 0 || dot === base.length - 1) return undefined;
  const ext = base.slice(dot + 1);
  if (!/^[A-Za-z0-9]{1,6}$/.test(ext)) return undefined;
  return ext.toUpperCase();
}

function mimeTypeLabel(mimeType?: string): string | undefined {
  const normalized = mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!normalized) return undefined;
  const mapped = MIME_LABELS[normalized];
  if (mapped) return mapped;
  if (normalized === "application/octet-stream") return undefined;
  const slash = normalized.indexOf("/");
  if (slash < 0) return undefined;
  const subtype = normalized.slice(slash + 1);
  // Subtipos "vendor" longos (openxml, etc.) não são um rótulo amigável.
  if (subtype.startsWith("vnd.")) return undefined;
  const token = subtype.replace(/^x-/, "").replace(/[^a-z0-9]/g, "").toUpperCase();
  if (token.length >= 1 && token.length <= 5) return token;
  return undefined;
}

function metaParts(meta?: string): { type?: string; rest?: string } {
  const trimmed = meta?.trim() ?? "";
  if (!trimmed) return {};
  const parts = trimmed.split(/\s*[·|•]\s*/);
  const type = parts[0]?.trim() || undefined;
  const rest = parts.slice(1).join(" · ").trim() || undefined;
  return { type, rest };
}

function metaTypeLabel(meta?: string): string | undefined {
  const { type } = metaParts(meta);
  if (!type || /^\d/.test(type)) return undefined;
  if (type.includes("/")) return mimeTypeLabel(type);
  if (/^[A-Za-z0-9+_-]{1,6}$/.test(type)) return type.toUpperCase();
  // Rótulo localizado/legado (ex.: "Documento"): preserva como está.
  return type;
}

/** Tipo amigável do anexo: extensão primeiro, depois MIME curto, depois `meta`. */
export function attachmentTypeLabel(attachment: AttachmentLike): string {
  const ext = extensionOf(attachment.name);
  if (ext) return ext;
  const mime = mimeTypeLabel(attachment.mimeType);
  if (mime) return mime;
  const meta = metaTypeLabel(attachment.meta);
  if (meta) return meta;
  return "FILE";
}

function formatBytesShort(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${Math.max(1, Math.round(sizeBytes))} B`;
  const kb = sizeBytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  const mb = kb / 1024;
  if (mb < 1024) {
    const rounded = Math.round(mb * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} MB`;
  }
  const gb = mb / 1024;
  const rounded = Math.round(gb * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} GB`;
}

function metaSizeLabel(meta?: string): string | undefined {
  const match = meta?.match(/(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|KB|B)\b/i);
  if (!match) return undefined;
  return `${match[1]} ${match[2].toUpperCase()}`;
}

/** Tamanho legível: `sizeBytes` quando existe; senão o tamanho do `meta`. */
export function attachmentSizeLabel(sizeBytes?: number, meta?: string): string | undefined {
  if (typeof sizeBytes === "number" && Number.isFinite(sizeBytes) && sizeBytes > 0) {
    return formatBytesShort(sizeBytes);
  }
  return metaSizeLabel(meta);
}

/**
 * Linha de metadados do cartão de ficheiro (`GP · 80 KB`). Nunca mostra o tipo
 * errado que o `meta` antigo possa trazer: o tipo vem de `name`/`mimeType`
 * sempre que existam dados estruturados.
 */
export function attachmentFriendlyMeta(attachment: AttachmentLike): string {
  const type = attachmentTypeLabel(attachment);
  const size = attachmentSizeLabel(attachment.sizeBytes, attachment.meta);
  if (size) return `${type} · ${size}`;
  const { rest, type: metaType } = metaParts(attachment.meta);
  // Sem tamanho: só acrescenta o resto do meta se ele não for o próprio tipo.
  if (rest && rest.toLowerCase() !== type.toLowerCase() && rest.toLowerCase() !== metaType?.toLowerCase()) {
    return `${type} · ${rest}`;
  }
  return type;
}

export type AttachmentCategory =
  | "archive"
  | "audio"
  | "video"
  | "spreadsheet"
  | "code"
  | "document";

/** Categoria visual do ficheiro (para escolher o ícone na UI). */
export function attachmentCategory(attachment: AttachmentLike): AttachmentCategory {
  const type = attachmentTypeLabel(attachment);
  const mime = attachment.mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.startsWith("audio/") || AUDIO_TYPES.has(type)) return "audio";
  if (mime.startsWith("video/") || VIDEO_TYPES.has(type)) return "video";
  if (
    ARCHIVE_TYPES.has(type) ||
    mime.includes("zip") ||
    mime.includes("rar") ||
    mime.includes("compressed") ||
    mime.includes("gzip") ||
    mime.includes("tar")
  ) {
    return "archive";
  }
  if (SPREADSHEET_TYPES.has(type)) return "spreadsheet";
  if (CODE_TYPES.has(type)) return "code";
  return "document";
}

const BRACKET_PLACEHOLDER_RE = /^\[([^\[\]\r\n]{1,240})\]$/;
const BRACKET_FILENAME_RE = /^[^/\\\s][^/\\]*\.[A-Za-z0-9]{1,8}$/;

/**
 * `true` quando o texto é apenas o placeholder antigo de um anexo:
 * exatamente `nome` ou `[nome]` (trim, case-insensitive) de um dos anexos, ou
 * um `[ficheiro.ext]` isolado quando os anexos já não existem.
 */
export function isAttachmentPlaceholderText(
  text: string | null | undefined,
  attachments?: readonly Pick<AttachmentRef, "name">[] | null,
): boolean {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (attachments?.length) {
    for (const attachment of attachments) {
      const name = typeof attachment?.name === "string" ? attachment.name.trim().toLowerCase() : "";
      if (name && (lower === name || lower === `[${name}]`)) return true;
    }
  }
  const bracket = BRACKET_PLACEHOLDER_RE.exec(trimmed);
  if (bracket && BRACKET_FILENAME_RE.test(bracket[1].trim())) return true;
  return false;
}

/**
 * Texto real da mensagem para render/preview: `undefined` quando só há
 * placeholder antigo de anexo (o cartão/imagem/sticker fala por si).
 */
export function displayMessageText(
  message: Pick<Message, "text" | "attachments">,
): string | undefined {
  const text = typeof message.text === "string" ? message.text : "";
  if (!text.trim()) return undefined;
  if (isAttachmentPlaceholderText(text, message.attachments)) return undefined;
  return text;
}

const isPositiveMediaNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * Completa um anexo vindo da bridge com metadados que só a app conhece
 * (dimensões reais medidas no composer, kind/mime, duração, waveform, tamanho)
 * e com o preview local (`blob:`) quando a bridge não devolve URL. O que vem
 * da bridge ganha sempre que existe; sem isto a bolha otimista — com a
 * proporção real da imagem — saltava para a caixa 4/3 assim que o envio era
 * confirmado ou sincronizado.
 */
export function carryAttachmentMetadata(
  incoming: AttachmentRef,
  previous?: AttachmentRef,
): AttachmentRef {
  if (!previous) return incoming;
  const next: AttachmentRef = { ...incoming };
  let changed = false;
  if (!next.url && previous.url) {
    next.url = previous.url;
    changed = true;
  }
  if (!next.id && previous.id) {
    next.id = previous.id;
    changed = true;
  }
  // `file` é o genérico da bridge: não apaga um kind mais específico que a
  // app já conhecia (imagem/sticker/voz/etc.).
  if (
    (!next.kind || (next.kind === "file" && previous.kind && previous.kind !== "file")) &&
    previous.kind
  ) {
    next.kind = previous.kind;
    changed = true;
  }
  if (!next.mimeType && previous.mimeType) {
    next.mimeType = previous.mimeType;
    changed = true;
  }
  if (!isPositiveMediaNumber(next.width) && isPositiveMediaNumber(previous.width)) {
    next.width = previous.width;
    changed = true;
  }
  if (!isPositiveMediaNumber(next.height) && isPositiveMediaNumber(previous.height)) {
    next.height = previous.height;
    changed = true;
  }
  if (!isPositiveMediaNumber(next.sizeBytes) && isPositiveMediaNumber(previous.sizeBytes)) {
    next.sizeBytes = previous.sizeBytes;
    changed = true;
  }
  if (next.durationMs == null && previous.durationMs != null) {
    next.durationMs = previous.durationMs;
    changed = true;
  }
  if ((!next.waveform || next.waveform.length === 0) && previous.waveform?.length) {
    next.waveform = previous.waveform;
    changed = true;
  }
  return changed ? next : incoming;
}

/** Aplica `carryAttachmentMetadata` a uma lista; anexos alinham por índice
 *  (ordem do envio) e, se a bridge devolver menos itens, por nome. */
export function mergeAttachmentMetadata(
  incoming: AttachmentRef[] | undefined,
  previous: AttachmentRef[] | undefined,
): AttachmentRef[] | undefined {
  if (!incoming?.length) return previous?.length ? previous : incoming;
  if (!previous?.length) return incoming;
  let changed = false;
  const merged = incoming.map((attachment, index) => {
    const atIndex = previous[index];
    const prev =
      atIndex && atIndex.name === attachment.name
        ? atIndex
        : (previous.find((candidate) => candidate.name === attachment.name) ?? atIndex);
    const next = carryAttachmentMetadata(attachment, prev);
    if (next !== attachment) changed = true;
    return next;
  });
  return changed ? merged : incoming;
}
