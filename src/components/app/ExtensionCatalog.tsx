import { useMemo, useRef, useState } from "react";
import { Download, FileArchive, Link2, Package } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { fetchCatalog, type CatalogEntry } from "../../lib/extensions/catalog";
import { extensionDescription } from "../../lib/extensions/description";
import {
  validateManifest,
  type ExtensionManifest,
  type InstalledExtension,
} from "../../lib/extensions/manifest";
import { bytesToBase64, normalizeExtensionPackage, parseZip, ZipPackageError } from "../../lib/extensions/zip";
import { useAppStore } from "../../lib/store";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

/**
 * Catálogo de extensões de terceiros + import de pacote zip (M4):
 * - Catálogo JSON por URL: lista entradas validadas; clicar Instalar é a
 *   confirmação (as permissões estão visíveis em cada entrada). Remotas
 *   (bridge+endpoint) instalam já; sidecars precisam do pacote .zip
 *   (packageUrl do catálogo ou ficheiro local).
 * - Pacote zip: lido/validado no frontend (zip.ts), escrito em disco pelo
 *   núcleo Rust (`import_extension_files`) para `.strawberry-extensions/<id>/`.
 *   Só desktop — no browser um zip não corre código, e a UI diz isso.
 * Sem segredos: nada disto persiste tokens (ver pairing M3b).
 */

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function ExtensionCatalog({ onInstalled }: { onInstalled?: (name: string) => void } = {}) {
  const { t, language } = useI18n();
  const installExtension = useAppStore((s) => s.installExtension);
  // Seletor tem de devolver referência estável: derivar com useMemo a partir
  // do array da store (um .map() no seletor devolve array novo a cada render
  // e o zustand entra em loop de re-renders até crashar).
  const installedExtensions = useAppStore((s) => s.extensions);
  const installedIds = useMemo(
    () => installedExtensions.map((e) => e.manifest.id),
    [installedExtensions],
  );
  const [url, setUrl] = useState("");
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const tauri = isTauriRuntime();

  const zipErrorText = (err: unknown): string => {
    if (err instanceof ZipPackageError) {
      switch (err.code) {
        case "manifest-em-falta":
          return t("catalog.errNoManifest");
        case "manifest-invalido":
          return t("catalog.errInvalidManifest");
        case "path-inseguro":
          return t("catalog.errUnsafePath");
        case "zip64-nao-suportado":
        case "metodo-nao-suportado":
        case "sem-descompressao":
        case "zip-grande-demais":
        case "duplicado":
        case "zip-invalido":
          return `${t("catalog.errInvalidZip")} ${err.message}`;
        default:
          return err.message;
      }
    }
    return err instanceof Error ? err.message : String(err);
  };

  async function onFetch() {
    const clean = url.trim();
    if (!clean) return;
    setFetching(true);
    setStatus(null);
    try {
      const result = await fetchCatalog(clean);
      setEntries(result.entries);
      setErrors(result.errors);
      setStatus({
        kind: result.entries.length > 0 ? "ok" : "error",
        text: t("catalog.loaded", { count: result.entries.length }),
      });
    } catch (err) {
      setEntries([]);
      setErrors([]);
      const message = err instanceof Error ? err.message : String(err);
      setStatus({
        kind: "error",
        text: message.startsWith("http-")
          ? t("catalog.errFetchStatus", { status: message.slice(5) })
          : t("catalog.errFetch"),
      });
    } finally {
      setFetching(false);
    }
  }

  /** Valida o pacote, escreve-o via Rust (desktop) e regista a extensão. */
  async function installFromPackageBytes(bytes: ArrayBuffer, expectedId?: string): Promise<boolean> {
    const files = await parseZip(bytes);
    const { manifestRaw, files: stripped } = normalizeExtensionPackage(files);
    const { manifest, errors: manifestErrors } = validateManifest(manifestRaw);
    if (!manifest) {
      setStatus({ kind: "error", text: manifestErrors.join(" ") });
      return false;
    }
    if (expectedId && manifest.id !== expectedId) {
      setStatus({ kind: "error", text: t("catalog.errIdMismatch", { id: manifest.id, expected: expectedId }) });
      return false;
    }
    if (manifest.entrypoint && manifest.entrypoint !== "server.mjs") {
      setStatus({ kind: "error", text: t("catalog.errEntrypoint", { entrypoint: manifest.entrypoint }) });
      return false;
    }
    if (!stripped.some((f) => f.path === "server.mjs")) {
      setStatus({ kind: "error", text: t("catalog.errNoServer") });
      return false;
    }
    if (!isTauriRuntime()) {
      setStatus({ kind: "error", text: t("catalog.zipDesktopOnly") });
      return false;
    }
    const { invoke } = await import("@tauri-apps/api/core");
    const dir = await invoke<string>("import_extension_files", {
      id: manifest.id,
      files: stripped.map((f) => ({ path: f.path, contentBase64: bytesToBase64(f.data) })),
    });
    const finalManifest: ExtensionManifest = { ...manifest, localBridgeDir: dir };
    installExtension({
      manifest: finalManifest,
    } satisfies InstalledExtension);
    toast.success(t("settings.installedToast"), {
      description: t("settings.installedToastDesc", { name: manifest.name }),
    });
    onInstalled?.(manifest.name);
    setStatus({ kind: "ok", text: t("catalog.installed", { name: manifest.name }) });
    return true;
  }

  async function onInstallEntry(entry: CatalogEntry) {
    const manifest = entry.manifest;
    if (!manifest) return;
    setBusyId(manifest.id);
    setStatus(null);
    try {
      if (entry.kind === "remote" && manifest.endpoint) {
        installExtension({
          manifest: { ...manifest, endpoint: manifest.endpoint },
        } satisfies InstalledExtension);
        toast.success(t("settings.installedToast"), {
          description: t("settings.installedToastDesc", { name: manifest.name }),
        });
        onInstalled?.(manifest.name);
        setStatus({ kind: "ok", text: t("catalog.installed", { name: manifest.name }) });
        return;
      }
      if (entry.kind === "package" && entry.packageUrl) {
        if (!isTauriRuntime()) {
          setStatus({ kind: "error", text: t("catalog.zipDesktopOnly") });
          return;
        }
        const res = await fetch(entry.packageUrl);
        if (!res.ok) throw new Error(`http-${res.status}`);
        await installFromPackageBytes(await res.arrayBuffer(), manifest.id);
        return;
      }
      setStatus({
        kind: "error",
        text: entry.unavailableReason === "requer-pacote" ? t("catalog.needsPackage") : t("catalog.noEndpoint"),
      });
    } catch (err) {
      setStatus({ kind: "error", text: zipErrorText(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function onZipFile(file: File | undefined) {
    if (!file) return;
    setBusyId("__zip__");
    setStatus(null);
    try {
      await installFromPackageBytes(await file.arrayBuffer());
    } catch (err) {
      setStatus({ kind: "error", text: zipErrorText(err) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-2.5 px-1 py-1">
      <p className="flex items-center gap-1.5 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
        <Package className="size-3.5" aria-hidden />
        {t("catalog.title")}
      </p>
      <p className="text-[11px] leading-relaxed text-ink-muted">{t("catalog.note")}</p>

      <button
        type="button"
        disabled={!tauri || busyId !== null}
        title={tauri ? undefined : t("catalog.zipDesktopOnly")}
        onClick={() => zipRef.current?.click()}
        className={cn(
          "focus-aura flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left text-[12px] transition-colors hover:bg-inset",
          !tauri ? "cursor-not-allowed text-ink-muted opacity-60" : "text-ink-secondary",
        )}
      >
        <FileArchive className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          {busyId === "__zip__" ? t("catalog.installing") : t("catalog.zipImport")}
        </span>
      </button>
      <input
        ref={zipRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          void onZipFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!tauri && <p className="text-[10.5px] leading-relaxed text-ink-muted">{t("catalog.zipDesktopOnly")}</p>}

      <div className="flex items-center gap-2">
        <Link2 className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
        <label className="sr-only" htmlFor="catalog-url">
          {t("catalog.urlLabel")}
        </label>
        <Input
          id="catalog-url"
          inputSize="sm"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={t("catalog.urlPlaceholder")}
          spellCheck={false}
          className="font-mono text-[11px]"
          onKeyDown={(e) => {
            if (e.key === "Enter") void onFetch();
          }}
        />
        <Button variant="secondary" size="sm" disabled={fetching || !url.trim()} onClick={() => void onFetch()}>
          {fetching ? t("catalog.fetching") : t("catalog.fetch")}
        </Button>
      </div>

      {errors.length > 0 && (
        <ul className="space-y-1">
          {errors.map((error, i) => (
            <li
              key={i}
              role="alert"
              className="rounded-[8px] bg-error-bg px-2.5 py-1.5 text-[11px] leading-snug text-error"
            >
              {error}
            </li>
          ))}
        </ul>
      )}

      {entries.length > 0 && (
        <div className="scrollbar-none max-h-64 space-y-1 overflow-y-auto rounded-[10px] border border-line-soft p-1.5">
          {entries.map((entry) => {
            const manifest = entry.manifest;
            if (!manifest) return null;
            const installed = installedIds.includes(manifest.id);
            const busy = busyId === manifest.id;
            const description = extensionDescription(manifest, language);
            return (
              <div key={manifest.id} className="flex items-start gap-2.5 rounded-[8px] px-2 py-2">
                <span
                  aria-hidden
                  className="mt-1.5 size-2.5 shrink-0 rounded-full"
                  style={{ background: manifest.platform.color }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold text-ink">
                    {manifest.platform.name}
                    <span className="ml-1.5 font-mono text-[9px] font-medium uppercase tracking-wide text-ink-muted">
                      {entry.kind === "remote"
                        ? t("catalog.remote")
                        : entry.kind === "package"
                          ? t("catalog.package")
                          : entry.unavailableReason === "requer-pacote"
                            ? t("catalog.needsPackage")
                            : t("catalog.noEndpoint")}
                    </span>
                  </span>
                  <span className="block font-mono text-[9.5px] text-ink-muted">v{manifest.version}</span>
                  <span className="block truncate text-[11px] text-ink-muted">{manifest.name}</span>
                  {description && (
                    <span className="block text-[10.5px] leading-snug text-ink-muted">{description}</span>
                  )}
                  <span className="mt-0.5 block font-mono text-[10px] leading-snug text-ink-muted">
                    {manifest.permissions.length ? manifest.permissions.join(" · ") : t("catalog.noPermissions")}
                  </span>
                </span>
                {entry.kind !== "unavailable" ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyId !== null}
                    onClick={() => void onInstallEntry(entry)}
                  >
                    <Download className="size-3.5" aria-hidden />
                    {busy
                      ? t("catalog.installing")
                      : installed
                        ? t("catalog.reinstall")
                        : t("catalog.install")}
                  </Button>
                ) : (
                  <span className="shrink-0 pt-1 text-[10.5px] text-ink-muted">{t("catalog.unavailable")}</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {status && (
        <p
          role="status"
          className={cn(
            "rounded-[8px] px-2.5 py-1.5 text-[11px] leading-relaxed",
            status.kind === "error" ? "bg-error-bg text-error" : "bg-success-bg text-success",
          )}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
