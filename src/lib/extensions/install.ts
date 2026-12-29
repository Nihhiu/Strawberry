/**
 * Instalação/atualização de pacotes de extensão (.zip) no desktop:
 * SHA-256 (quando o catálogo declara), validação do manifesto e do zip,
 * paragem das bridges da extensão antes de substituir a pasta (Windows não
 * deixa apagar a pasta de um processo vivo) e escrita atómica via Rust.
 */
import { normalizeSha256, sha256Hex } from "./catalog.ts";
import type { ExtensionManifest, InstalledExtension } from "./manifest.ts";
import { base64ToBytes, bytesToBase64, normalizeExtensionPackage, parseZip } from "./zip.ts";
import { validateManifest } from "./manifest.ts";

export type ExtensionInstallErrorCode =
  | "sha-invalid"
  | "sha-mismatch"
  | "invalid-manifest"
  | "id-mismatch"
  | "version-mismatch"
  | "entrypoint"
  | "no-server"
  | "desktop-only";

export class ExtensionInstallError extends Error {
  readonly code: ExtensionInstallErrorCode;
  readonly vars: Record<string, string>;
  constructor(code: ExtensionInstallErrorCode, message: string, vars: Record<string, string> = {}) {
    super(message);
    this.name = "ExtensionInstallError";
    this.code = code;
    this.vars = vars;
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Descarrega um pacote .zip. No desktop passa pelo Rust para evitar CORS dos
 * assets de GitHub Releases; no browser usa fetch normal.
 */
export async function downloadPackageBytes(url: string): Promise<ArrayBuffer> {
  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const encoded = await invoke<string>("download_extension_package", { url });
    const bytes = base64ToBytes(encoded);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`http-${res.status}`);
  return res.arrayBuffer();
}

export interface InstallPackageOptions {
  expectedId?: string;
  expectedVersion?: string;
  expectedSha256?: string;
  /** Chamado antes de substituir a pasta de uma extensão já instalada. */
  beforeReplace?: (id: string) => Promise<void> | void;
  install: (ext: InstalledExtension) => void;
}

export async function installExtensionPackage(
  bytes: ArrayBuffer,
  opts: InstallPackageOptions,
): Promise<ExtensionManifest> {
  if (opts.expectedSha256) {
    const expected = normalizeSha256(opts.expectedSha256);
    if (!expected) {
      throw new ExtensionInstallError("sha-invalid", "invalid sha256", { expected: opts.expectedSha256 });
    }
    const actual = await sha256Hex(bytes);
    if (actual !== expected) {
      throw new ExtensionInstallError("sha-mismatch", `sha256 esperado ${expected}, obtido ${actual}`, {
        expected,
        actual,
      });
    }
  }

  const files = await parseZip(bytes);
  const { manifestRaw, files: stripped } = normalizeExtensionPackage(files);
  const { manifest, errors } = validateManifest(manifestRaw);
  if (!manifest) {
    throw new ExtensionInstallError("invalid-manifest", errors.join(" "));
  }
  if (opts.expectedId && manifest.id !== opts.expectedId) {
    throw new ExtensionInstallError("id-mismatch", `id ${manifest.id} != ${opts.expectedId}`, {
      id: manifest.id,
      expected: opts.expectedId,
    });
  }
  if (opts.expectedVersion && manifest.version !== opts.expectedVersion) {
    throw new ExtensionInstallError(
      "version-mismatch",
      `versão ${manifest.version} != ${opts.expectedVersion}`,
      { version: manifest.version, expected: opts.expectedVersion },
    );
  }
  // Entrypoints aceites na raiz do pacote: script Node ou binário sidecar
  // (nomes simples, sem separadores — espelha a allowlist do host em Rust).
  const ALLOWED_ENTRYPOINTS = new Set(["server.mjs", "server", "server.exe"]);
  if (manifest.entrypoint && !ALLOWED_ENTRYPOINTS.has(manifest.entrypoint)) {
    throw new ExtensionInstallError("entrypoint", `entrypoint ${manifest.entrypoint}`, {
      entrypoint: manifest.entrypoint,
    });
  }
  if (!stripped.some((f) => ALLOWED_ENTRYPOINTS.has(f.path))) {
    throw new ExtensionInstallError("no-server", "server.mjs/server/server.exe em falta");
  }
  if (!isTauriRuntime()) {
    throw new ExtensionInstallError("desktop-only", "Tauri indisponível");
  }

  await opts.beforeReplace?.(manifest.id);

  const { invoke } = await import("@tauri-apps/api/core");
  const dir = await invoke<string>("import_extension_files", {
    id: manifest.id,
    files: stripped.map((f) => ({ path: f.path, contentBase64: bytesToBase64(f.data) })),
  });
  const finalManifest: ExtensionManifest = { ...manifest, localBridgeDir: dir };
  opts.install({ manifest: finalManifest } satisfies InstalledExtension);
  return finalManifest;
}
