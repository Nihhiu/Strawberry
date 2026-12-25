import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { effectiveRemote, useAppStore } from "../../lib/store";
import { BrandMark } from "../ui/BrandMark";
import { Button } from "../ui/Button";

/** Tempo máximo de splash: as ligações continuam em segundo plano. */
const BOOT_SPLASH_TIMEOUT_MS = 10_000;

/**
 * Ecrã de arranque: enquanto as extensões que ficaram ligadas na sessão
 * anterior não religam e sincronizam, a app mostra este ecrã em vez de
 * abrir vazia. Fecha sozinho quando todas terminam (ligadas ou com erro),
 * após o timeout, ou à mão ("Entrar mesmo assim") — nunca cancela as
 * ligações em curso. Sem candidatas locais, não aparece.
 */
export function BootSplash() {
  const { t } = useI18n();
  const extensions = useAppStore((s) => s.extensions);
  const connectingByExtension = useAppStore((s) => s.connectingByExtension);
  const connectEnabledExtensionsOnBoot = useAppStore(
    (s) => s.connectEnabledExtensionsOnBoot,
  );
  // Candidatas fixadas no mount: o conjunto não muda com o estado das ligações.
  const [candidateIds] = useState(() =>
    useAppStore
      .getState()
      .extensions.filter((e) => e.enabled && !effectiveRemote(e))
      .map((e) => e.manifest.id),
  );
  const [hidden, setHidden] = useState(candidateIds.length === 0);

  useEffect(() => {
    if (candidateIds.length === 0) return;
    void connectEnabledExtensionsOnBoot();
  }, [candidateIds, connectEnabledExtensionsOnBoot]);

  const candidates = candidateIds
    .map((id) => extensions.find((e) => e.manifest.id === id))
    .filter((e) => e !== undefined);
  const settled =
    candidates.length > 0 &&
    candidates.every(
      (e) =>
        !connectingByExtension[e.manifest.id] && (e.connected || e.error !== undefined),
    );

  useEffect(() => {
    if (settled) setHidden(true);
  }, [settled]);

  useEffect(() => {
    if (candidateIds.length === 0) return;
    const timer = setTimeout(() => setHidden(true), BOOT_SPLASH_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [candidateIds]);

  if (hidden) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-canvas px-6 text-center text-ink"
    >
      <BrandMark size={56} />
      <div className="flex flex-col items-center gap-1.5">
        <p className="text-base font-semibold">{t("boot.title")}</p>
        <p className="max-w-sm text-sm text-ink-secondary">{t("boot.subtitle")}</p>
      </div>
      <ul className="flex w-full max-w-xs flex-col gap-2">
        {candidates.map((ext) => {
          const id = ext.manifest.id;
          const failed = !connectingByExtension[id] && !ext.connected && ext.error !== undefined;
          return (
            <li
              key={id}
              className="flex items-center gap-3 rounded-panel border border-line-soft bg-panel px-3.5 py-2.5 text-left shadow-[0_1px_0_var(--glass-highlight)]"
            >
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: ext.manifest.platform.color }}
              />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {ext.manifest.platform.name}
              </span>
              {ext.connected ? (
                <span className="text-xs font-medium text-success">
                  {t("ext.connected")}
                </span>
              ) : failed ? (
                <span className="text-xs font-medium text-error">{t("boot.failed")}</span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                  <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                  {t("ext.connecting")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Button variant="ghost" size="sm" onClick={() => setHidden(true)}>
        {t("boot.enterAnyway")}
      </Button>
    </div>
  );
}
