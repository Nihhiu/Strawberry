import { useEffect, useState } from "react";
import { Check, LoaderCircle, Plus, RefreshCw, Smartphone } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import { fetchCatalog, isNewerVersion, OFFICIAL_CATALOG_URL, type CatalogEntry } from "../../lib/extensions/catalog";
import { extensionDescription } from "../../lib/extensions/description";
import { isAndroidRuntime } from "../../lib/platform";
import { Button } from "../ui/Button";
import { ExtensionIcon } from "../ui/ExtensionIcon";
import { useExtensionInstall } from "./useExtensionInstall";

const OFFICIAL_ORDER = [
  "com.strawberry.whatsapp",
  "com.strawberry.signal",
  "com.strawberry.instagram",
  "com.strawberry.messenger",
  "com.strawberry.telegram-mtproto",
];

function sortOfficial(entries: CatalogEntry[]): CatalogEntry[] {
  const rank = (entry: CatalogEntry) => {
    const index = entry.manifest ? OFFICIAL_ORDER.indexOf(entry.manifest.id) : -1;
    return index === -1 ? OFFICIAL_ORDER.length : index;
  };
  return [...entries].sort((a, b) => rank(a) - rank(b));
}

/**
 * Lista fixa das extensões oficiais, carregada do catálogo oficial. Não expõe
 * URL editável: serve o popup "Adicionar extensão" e o passo 3 do onboarding.
 */
export function OfficialExtensions({
  onInstalled,
}: {
  onInstalled?: (name: string) => void;
}) {
  const { t, language } = useI18n();
  const { installedVersions, busyId, status, installEntry } = useExtensionInstall(onInstalled);
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchCatalog(OFFICIAL_CATALOG_URL)
      .then((result) => {
        if (cancelled) return;
        setEntries(sortOfficial(result.entries));
      })
      .catch((err) => {
        if (cancelled) return;
        setEntries([]);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const errorText =
    error && error.startsWith("http-")
      ? t("catalog.errFetchStatus", { status: error.slice(5) })
      : error
        ? t("catalog.errFetch")
        : null;

  return (
    <div aria-busy={loading} className="space-y-2.5">
      {isAndroidRuntime() && (
        <p
          role="status"
          className="flex items-start gap-1.5 rounded-[10px] bg-warning-bg px-2.5 py-2 text-[11px] leading-relaxed text-warning"
        >
          <Smartphone className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t("catalog.androidUnsupportedDesc")}</span>
        </p>
      )}
      {loading ? (
        <>
          <span className="sr-only">{t("catalog.loading")}</span>
          <div className="grid gap-2.5 sm:grid-cols-2" aria-hidden>
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-[178px] animate-pulse rounded-[16px] border border-line-soft bg-inset/50"
              />
            ))}
          </div>
        </>
      ) : errorText ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[14px] bg-error-bg px-3 py-2.5"
        >
          <p className="text-[11.5px] leading-snug text-error">{errorText}</p>
          <Button variant="secondary" size="sm" onClick={() => setAttempt((value) => value + 1)}>
            {t("catalog.retry")}
          </Button>
        </div>
      ) : entries.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-line px-3 py-6 text-center text-[11.5px] text-ink-muted">
          {t("catalog.officialEmpty")}
        </p>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {entries.map((entry) => {
            const manifest = entry.manifest;
            if (!manifest) return null;
            const installedVersion = installedVersions.get(manifest.id);
            const installed = installedVersion !== undefined;
            const updateAvailable = Boolean(
              installedVersion && isNewerVersion(manifest.version, installedVersion),
            );
            const busy = busyId === manifest.id;
            const description = extensionDescription(manifest, language);
            const unavailable = entry.kind === "unavailable";
            const androidBlocked = isAndroidRuntime() && manifest.transport === "sidecar";
            return (
              <article
                key={manifest.id}
                className="flex flex-col rounded-[16px] border border-line-soft bg-panel p-3.5 shadow-card"
              >
                <div className="flex items-start gap-3">
                  <ExtensionIcon manifest={manifest} size={40} rounded="soft" />
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {manifest.platform.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[9.5px] text-ink-muted">
                      v{manifest.version}
                      {installed && installedVersion !== manifest.version
                        ? ` · ${t("catalog.installedVersion", { version: installedVersion })}`
                        : ""}
                    </p>
                  </div>
                  {installed && !updateAvailable && (
                    <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-success-bg text-success">
                      <Check className="size-3" strokeWidth={3} aria-hidden />
                    </span>
                  )}
                </div>

                <p className="mt-2.5 min-h-[3.25rem] text-[11.5px] leading-relaxed text-ink-secondary">
                  {description}
                </p>

                <div className="mt-3 border-t border-line-soft pt-2.5">
                  <p
                    className="truncate font-mono text-[9.5px] text-ink-muted"
                    title={manifest.permissions.join(" · ")}
                  >
                    {manifest.permissions.length ? manifest.permissions.join(" · ") : t("catalog.noPermissions")}
                  </p>

                  <div className="mt-2 flex min-h-8 items-center">
                    {unavailable ? (
                      <span className="text-[11px] text-ink-muted">{t("catalog.unavailable")}</span>
                    ) : androidBlocked ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled
                        title={t("catalog.androidUnsupportedDesc")}
                        className="w-full cursor-not-allowed justify-center gap-1.5 opacity-70"
                      >
                        <Smartphone className="size-3.5 shrink-0" aria-hidden />
                        {t("catalog.androidUnsupported")}
                      </Button>
                    ) : installed && !updateAvailable ? (
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-success">
                          <Check className="size-3.5" strokeWidth={2.6} aria-hidden />
                          {t("catalog.installedBadge")}
                        </span>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          aria-label={t("catalog.reinstall")}
                          title={t("catalog.reinstall")}
                          onClick={() => void installEntry(entry)}
                          className="focus-aura inline-flex size-7 items-center justify-center rounded-[8px] text-ink-muted transition-colors hover:bg-inset hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {busy ? (
                            <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                          ) : (
                            <RefreshCw className="size-3.5" aria-hidden />
                          )}
                        </button>
                      </div>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => void installEntry(entry)}
                        className="w-full justify-center gap-1.5"
                      >
                        {busy ? (
                          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                        ) : updateAvailable ? (
                          <RefreshCw className="size-3.5" aria-hidden />
                        ) : (
                          <Plus className="size-3.5" aria-hidden />
                        )}
                        {busy
                          ? updateAvailable
                            ? t("catalog.updating")
                            : t("catalog.installing")
                          : updateAvailable
                            ? t("catalog.update")
                            : t("catalog.add")}
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {status && (
        <p
          role="status"
          className={cn(
            "rounded-[10px] px-3 py-2 text-[11.5px] leading-relaxed",
            status.kind === "error" ? "bg-error-bg text-error" : "bg-success-bg text-success",
          )}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
