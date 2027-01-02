import { useRef, useState } from "react";
import { Download, FileArchive, Link2, LoaderCircle } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import {
  fetchCatalog,
  isNewerVersion,
  loadCatalogUrl,
  saveCatalogUrl,
  type CatalogEntry,
} from "../../lib/extensions/catalog";
import {
  androidNativeInstall,
  androidSidecarBlocked,
} from "../../lib/extensions/nativeProviders";
import { isAndroidRuntime } from "../../lib/platform";
import { Button } from "../ui/Button";
import { ExtensionIcon } from "../ui/ExtensionIcon";
import { Input } from "../ui/Input";
import { useExtensionInstall } from "./useExtensionInstall";

/**
 * Opções avançadas de extensões: ler outro catálogo JSON por URL e importar
 * um pacote .zip local. A lista oficial vive no `OfficialExtensions`; aqui
 * não há URL fixa nem fetch automático.
 */
export function ExtensionCatalog({ onInstalled }: { onInstalled?: (name: string) => void } = {}) {
  const { t } = useI18n();
  const { installedVersions, busyId, status, setStatus, installEntry, installLocalZip } =
    useExtensionInstall(onInstalled);
  const [url, setUrl] = useState(() => loadCatalogUrl());
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const zipRef = useRef<HTMLInputElement>(null);
  const tauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const onAndroid = isAndroidRuntime();

  async function onFetch() {
    const clean = url.trim();
    if (!clean) return;
    setFetching(true);
    setStatus(null);
    saveCatalogUrl(clean);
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

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[12px] font-semibold text-ink-secondary">{t("catalog.customTitle")}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
          {t("catalog.customNote")}
        </p>
      </div>

      <button
        type="button"
        disabled={!tauri || onAndroid || busyId !== null}
        title={onAndroid ? t("catalog.androidUnsupportedDesc") : tauri ? undefined : t("catalog.zipDesktopOnly")}
        onClick={() => zipRef.current?.click()}
        className={cn(
          "focus-aura flex w-full items-center gap-2 rounded-[10px] border border-line-soft px-2.5 py-2 text-left text-[11.5px] transition-colors hover:bg-inset",
          !tauri || onAndroid ? "cursor-not-allowed text-ink-muted opacity-60" : "text-ink-secondary",
        )}
      >
        {busyId === "__zip__" ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : (
          <FileArchive className="size-3.5 shrink-0" aria-hidden />
        )}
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
          void installLocalZip(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {onAndroid ? (
        <p className="text-[10.5px] leading-relaxed text-ink-muted">{t("catalog.androidUnsupportedDesc")}</p>
      ) : !tauri ? (
        <p className="text-[10.5px] leading-relaxed text-ink-muted">{t("catalog.zipDesktopOnly")}</p>
      ) : null}

      <div className="flex min-w-0 items-center gap-2">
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
          wrapperClassName="min-w-0 flex-1"
          className="font-mono text-[11px]"
          onKeyDown={(e) => {
            if (e.key === "Enter") void onFetch();
          }}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={fetching || !url.trim()}
          className="shrink-0"
          onClick={() => void onFetch()}
        >
          {fetching ? t("catalog.fetching") : t("catalog.fetch")}
        </Button>
      </div>

      {errors.length > 0 && (
        <ul className="space-y-1">
          {errors.map((error, index) => (
            <li
              key={index}
              role="alert"
              className="rounded-[8px] bg-error-bg px-2.5 py-1.5 text-[11px] leading-snug text-error"
            >
              {error}
            </li>
          ))}
        </ul>
      )}

      {entries.length > 0 && (
        <div className="scrollbar-none max-h-56 space-y-1 overflow-y-auto rounded-[12px] border border-line-soft p-1.5">
          {entries.map((entry) => {
            const manifest = entry.manifest;
            if (!manifest) return null;
            const installedVersion = installedVersions.get(manifest.id);
            const installed = installedVersion !== undefined;
            const updateAvailable = Boolean(
              installedVersion && isNewerVersion(manifest.version, installedVersion),
            );
            const busy = busyId === manifest.id;
            const nativeOnAndroid = androidNativeInstall(manifest, onAndroid);
            const androidBlocked = androidSidecarBlocked(manifest, onAndroid);
            return (
              <div key={manifest.id} className="flex min-w-0 items-center gap-2.5 rounded-[10px] px-2 py-1.5">
                <ExtensionIcon manifest={manifest} size={28} rounded="soft" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-semibold text-ink">
                    {manifest.platform.name}
                  </span>
                  <span className="block truncate font-mono text-[9.5px] text-ink-muted">
                    v{manifest.version}
                    {installed && installedVersion !== manifest.version
                      ? ` · ${t("catalog.installedVersion", { version: installedVersion })}`
                      : ""}
                    {nativeOnAndroid ? ` · ${t("catalog.androidNative")}` : ""}
                    {` · ${manifest.permissions.length ? manifest.permissions.join(" · ") : t("catalog.noPermissions")}`}
                  </span>
                </span>
                {androidBlocked ? (
                  <span
                    className="shrink-0 text-[10px] text-ink-muted"
                    title={t("catalog.androidUnsupportedDesc")}
                  >
                    {t("catalog.androidUnsupported")}
                  </span>
                ) : entry.kind !== "unavailable" || nativeOnAndroid ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyId !== null}
                    onClick={() => void installEntry(entry)}
                    className="h-7 shrink-0 gap-1 px-2 text-[10.5px]"
                  >
                    {busy ? (
                      <LoaderCircle className="size-3 animate-spin" aria-hidden />
                    ) : (
                      <Download className="size-3" aria-hidden />
                    )}
                    {busy
                      ? t("catalog.installing")
                      : updateAvailable
                        ? t("catalog.update")
                        : installed
                          ? t("catalog.reinstall")
                          : t("catalog.install")}
                  </Button>
                ) : (
                  <span className="shrink-0 text-[10px] text-ink-muted">
                    {entry.unavailableReason === "requer-pacote"
                      ? t("catalog.needsPackage")
                      : t("catalog.noEndpoint")}
                  </span>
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
