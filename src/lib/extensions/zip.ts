/**
 * Leitura de pacotes .zip de extensões (M4) — lógica pura, sem React/Tauri.
 *
 * ZIP mínimo e defensivo: diretório central + métodos store (0) e deflate
 * (8, via DecompressionStream do WebView/browser). ZIP64 e métodos exóticos
 * são recusados com erro explícito — nunca separamos/adivinhamos. Os paths
 * são validados aqui (sem "..", absolutos nem unidades) e outra vez no Rust
 * ao escrever para disco (defesa em profundidade — ver import_extension_files).
 */

export interface ZipEntryFile {
  path: string;
  data: Uint8Array;
}

export type ZipErrorCode =
  | "zip-invalido"
  | "zip64-nao-suportado"
  | "metodo-nao-suportado"
  | "path-inseguro"
  | "zip-grande-demais"
  | "sem-descompressao"
  | "manifest-em-falta"
  | "manifest-invalido"
  | "duplicado";

export class ZipPackageError extends Error {
  readonly code: ZipErrorCode;
  constructor(code: ZipErrorCode, message: string) {
    super(message);
    this.name = "ZipPackageError";
    this.code = code;
  }
}

const MAX_ENTRIES = 1000;
const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function decodeName(raw: Uint8Array): string {
  // Nomes de pacote são ASCII/UTF-8 simples (manifest.json, server.mjs…).
  return new TextDecoder("utf-8").decode(raw).replace(/\\/g, "/");
}

/** Path seguro dentro do pacote: relativo, sem ".."/".", sem unidade nem raiz. */
export function assertSafePackagePath(path: string): void {
  if (!path || path.length > 512) {
    throw new ZipPackageError("path-inseguro", `Caminho inválido no pacote: “${path}”.`);
  }
  if (path.startsWith("/") || /^[a-z]:/i.test(path)) {
    throw new ZipPackageError("path-inseguro", `Caminho absoluto recusado no pacote: “${path}”.`);
  }
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new ZipPackageError("path-inseguro", `Caminho com segmentos perigosos recusado: “${path}”.`);
  }
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const Ctor = (
    globalThis as { DecompressionStream?: typeof DecompressionStream }
  ).DecompressionStream;
  if (!Ctor) {
    throw new ZipPackageError(
      "sem-descompressao",
      "Este ambiente não consegue descomprimir pacotes zip (DecompressionStream indisponível).",
    );
  }
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new Ctor("deflate-raw"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/** Lê um .zip (store/deflate) para memória. Rejeita zip64 e paths perigosos. */
export async function parseZip(input: ArrayBuffer | Uint8Array): Promise<ZipEntryFile[]> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = view(bytes);
  const len = bytes.byteLength;
  if (len < 22) throw new ZipPackageError("zip-invalido", "Ficheiro demasiado pequeno para ser um zip.");

  // End of central directory: assina 0x06054b50 nos últimos 64 KB + 22.
  let eocd = -1;
  const scanFrom = Math.max(0, len - 65557);
  for (let i = len - 22; i >= scanFrom; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipPackageError("zip-invalido", "Zip inválido: diretório central não encontrado.");
  const total = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipPackageError("zip64-nao-suportado", "Pacotes ZIP64 não são suportados — reempacota sem zip64.");
  }
  if (total > MAX_ENTRIES) {
    throw new ZipPackageError("zip-grande-demais", `Pacote com demasiadas entradas (${total} > ${MAX_ENTRIES}).`);
  }
  if (cdOffset + cdSize > len) {
    throw new ZipPackageError("zip-invalido", "Zip inválido: diretório central fora do ficheiro.");
  }

  const files: ZipEntryFile[] = [];
  const seen = new Set<string>();
  let uncompressedTotal = 0;
  let p = cdOffset;
  for (let n = 0; n < total; n++) {
    if (p + 46 > len || dv.getUint32(p, true) !== 0x02014b50) {
      throw new ZipPackageError("zip-invalido", "Zip inválido: entrada de diretório corrompida.");
    }
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const rawSize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    if (compSize === 0xffffffff || rawSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new ZipPackageError("zip64-nao-suportado", "Pacotes ZIP64 não são suportados — reempacota sem zip64.");
    }
    const name = decodeName(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue; // diretório
    assertSafePackagePath(name);
    if (seen.has(name)) {
      throw new ZipPackageError("duplicado", `Entrada duplicada no pacote: “${name}”.`);
    }
    seen.add(name);
    uncompressedTotal += rawSize;
    if (uncompressedTotal > MAX_UNCOMPRESSED_BYTES) {
      throw new ZipPackageError("zip-grande-demais", "Pacote descomprimido excede 100 MB.");
    }

    if (localOffset + 30 > len || dv.getUint32(localOffset, true) !== 0x04034b50) {
      throw new ZipPackageError("zip-invalido", `Zip inválido: cabeçalho local em falta para “${name}”.`);
    }
    const localNameLen = dv.getUint16(localOffset + 26, true);
    const localExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const comp = bytes.subarray(dataStart, dataStart + compSize);
    if (comp.byteLength !== compSize) {
      throw new ZipPackageError("zip-invalido", `Zip inválido: dados truncados em “${name}”.`);
    }

    let data: Uint8Array;
    if (method === 0) {
      data = comp.slice();
    } else if (method === 8) {
      data = await inflateRaw(comp);
    } else {
      throw new ZipPackageError(
        "metodo-nao-suportado",
        `Método de compressão ${method} não suportado (“${name}”) — usa store/deflate.`,
      );
    }
    files.push({ path: name, data });
  }
  return files;
}

/**
 * Normaliza um pacote de extensão: encontra o manifest.json (à raiz ou numa
 * única pasta de topo), remove o prefixo dessa pasta e devolve os ficheiros
 * + o JSON do manifesto por interpretar (quem chama valida com validateManifest).
 */
export function normalizeExtensionPackage(files: ZipEntryFile[]): {
  manifestRaw: unknown;
  files: ZipEntryFile[];
} {
  let manifestFile: ZipEntryFile | undefined;
  for (const f of files) {
    if (f.path === "manifest.json" || f.path.endsWith("/manifest.json")) {
      if (!manifestFile || f.path.length < manifestFile.path.length) manifestFile = f;
    }
  }
  if (!manifestFile) {
    throw new ZipPackageError(
      "manifest-em-falta",
      "O pacote não contém manifest.json (à raiz ou numa pasta de topo).",
    );
  }
  const prefix = manifestFile.path.slice(0, manifestFile.path.length - "manifest.json".length);
  const stripped: ZipEntryFile[] = [];
  for (const f of files) {
    if (prefix && !f.path.startsWith(prefix)) continue; // fora da pasta do pacote: ignora
    stripped.push({ path: prefix ? f.path.slice(prefix.length) : f.path, data: f.data });
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(new TextDecoder("utf-8").decode(manifestFile.data));
  } catch {
    throw new ZipPackageError("manifest-invalido", "manifest.json não é JSON válido.");
  }
  return { manifestRaw, files: stripped };
}

/** Uint8Array → base64 (por blocos, para pacotes grandes não rebentarem a pilha). */
export function bytesToBase64(data: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < data.byteLength; i += CHUNK) {
    binary += String.fromCharCode(...data.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** base64 → Uint8Array (inverso de bytesToBase64). */
export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
