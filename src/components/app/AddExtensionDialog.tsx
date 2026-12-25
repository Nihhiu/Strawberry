import { useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { FileJson, Plus, Upload, X } from "lucide-react";
import { cn } from "../../lib/cn";
import { useI18n } from "../../lib/i18n";
import {
  BUILTIN_MANIFESTS,
  validateManifest,
  type InstalledExtension,
} from "../../lib/extensions/manifest";
import { useAppStore } from "../../lib/store";
import { ExtensionIcon } from "../ui/ExtensionIcon";
import { ExtensionCatalog } from "./ExtensionCatalog";

/**
 * Popup "Adicionar extensão": escolher entre as extensões disponíveis
 * (built-ins ainda não instaladas) ou adicionar uma manualmente (manifesto
 * JSON, pacote .zip ou catálogo por URL). O popup vive por cima das
 * Definições; a confirmação de permissões fica no diálogo pai.
 */
export function AddExtensionDialog({
  open,
  onOpenChange,
  onSelectManifest,
  onInstalled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectManifest: (ext: InstalledExtension) => void;
  onInstalled: (name: string) => void;
}) {
  const { t } = useI18n();
  const extensions = useAppStore((s) => s.extensions);
  const [error, setError] = useState<string | null>(null);
  const manifestRef = useRef<HTMLInputElement>(null);
  const installedIds = new Set(extensions.map((e) => e.manifest.id));
  const available = BUILTIN_MANIFESTS.filter((m) => !installedIds.has(m.id));

  async function onManifestFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const raw = JSON.parse(await file.text());
      const { manifest, errors } = validateManifest(raw);
      if (!manifest) {
        setError(errors.join(" "));
        return;
      }
      onSelectManifest({ manifest });
    } catch {
      setError(t("catalog.errInvalidManifest"));
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="settings-overlay fixed inset-0 z-[90] bg-[#120b0f]/55 backdrop-blur-[3px]" />
        <Dialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[91] max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[22px] border border-line bg-panel p-5 text-ink shadow-float outline-none">
          <div className="flex items-start justify-between gap-2">
            <Dialog.Title className="text-[16px] font-semibold text-ink">
              {t("settings.addExtension")}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={t("common.close")}
                className="focus-aura inline-flex size-8 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-inset hover:text-ink"
              >
                <X className="size-4" aria-hidden />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{t("settings.availableExtensions")}</Dialog.Description>

          <p className="mt-4 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
            {t("settings.availableExtensions")}
          </p>
          {available.length > 0 ? (
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {available.map((manifest) => (
                <button
                  key={manifest.id}
                  type="button"
                  onClick={() => onSelectManifest({ manifest })}
                  className="focus-aura group flex flex-col items-center gap-2 rounded-[14px] border border-line-soft bg-panel px-3 py-4 text-center transition-colors hover:bg-inset"
                >
                  <ExtensionIcon manifest={manifest} size={44} rounded="soft" />
                  <span className="max-w-full truncate text-[12px] font-semibold text-ink">
                    {manifest.platform.name}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-ink-muted">
                    <Plus className="size-3" aria-hidden />
                    {t("catalog.install")}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[11.5px] text-ink-muted">{t("extensions.allInstalled")}</p>
          )}

          <div className="mt-5 border-t border-line-soft pt-4">
            <p className="font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
              {t("settings.addManually")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => manifestRef.current?.click()}
                className={cn(
                  "focus-aura inline-flex items-center gap-1.5 rounded-[11px] border border-line bg-panel px-3 py-2 text-[12px] text-ink-secondary transition-colors hover:bg-inset",
                )}
              >
                <FileJson className="size-3.5" aria-hidden />
                {t("settings.importManifest")}
              </button>
            </div>
            <input
              ref={manifestRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void onManifestFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            {error && (
              <p role="alert" className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-1.5 text-[11px] text-error">
                {error}
              </p>
            )}
          </div>

          <div className="mt-4 border-t border-line-soft pt-4">
            <p className="mb-1 flex items-center gap-1.5 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-ink-muted">
              <Upload className="size-3" aria-hidden />
              {t("catalog.title")}
            </p>
            <ExtensionCatalog onInstalled={onInstalled} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
