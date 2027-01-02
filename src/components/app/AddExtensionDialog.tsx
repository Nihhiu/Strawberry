import { useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { FileJson, SlidersHorizontal, X } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { validateManifest, type InstalledExtension } from "../../lib/extensions/manifest";
import { androidSidecarBlocked } from "../../lib/extensions/nativeProviders";
import { isAndroidRuntime } from "../../lib/platform";
import { AccordionSection } from "../ui/AccordionCard";
import { ExtensionCatalog } from "./ExtensionCatalog";
import { OfficialExtensions } from "./OfficialExtensions";

/**
 * Popup "Adicionar extensão": mostra sempre as extensões oficiais com ícone e
 * botão de adicionar. As opções manuais (outro catálogo, .zip e manifesto JSON)
 * ficam guardadas em "Definições avançadas".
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
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manifestRef = useRef<HTMLInputElement>(null);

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
      if (androidSidecarBlocked(manifest, isAndroidRuntime())) {
        setError(t("catalog.androidUnsupportedDesc"));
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
        <Dialog.Content className="settings-panel fixed left-1/2 top-1/2 z-[91] max-h-[calc(100dvh-32px)] w-[min(600px,calc(100vw-32px))] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 overflow-x-hidden overflow-y-auto rounded-[22px] border border-line bg-panel p-4 text-ink shadow-float outline-none sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title className="text-[16px] font-semibold text-ink">
                {t("settings.addExtension")}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-[12px] leading-relaxed text-ink-muted">
                {t("catalog.addIntro")}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={t("common.close")}
                className="focus-aura inline-flex size-9 shrink-0 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-inset hover:text-ink"
              >
                <X className="size-4" aria-hidden />
              </button>
            </Dialog.Close>
          </div>

          <div className="mt-4">
            <OfficialExtensions onInstalled={onInstalled} />
          </div>

          <div className="mt-5 border-t border-line-soft pt-3">
            <AccordionSection
              open={advancedOpen}
              onOpenChange={setAdvancedOpen}
              label={
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="size-3.5" aria-hidden />
                  {t("catalog.advanced")}
                </span>
              }
            >
              <div className="space-y-4 pt-3">
                <ExtensionCatalog onInstalled={onInstalled} />

                <div className="border-t border-line-soft pt-3">
                  <p className="text-[12px] font-semibold text-ink-secondary">
                    {t("catalog.manifestTitle")}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
                    {t("catalog.manifestNote")}
                  </p>
                  <button
                    type="button"
                    onClick={() => manifestRef.current?.click()}
                    className="focus-aura mt-2 inline-flex items-center gap-1.5 rounded-[10px] border border-line bg-panel px-3 py-2 text-[11.5px] text-ink-secondary transition-colors hover:bg-inset"
                  >
                    <FileJson className="size-3.5" aria-hidden />
                    {t("settings.importManifest")}
                  </button>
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
                    <p
                      role="alert"
                      className="mt-2 rounded-[10px] bg-error-bg px-2.5 py-1.5 text-[11px] text-error"
                    >
                      {error}
                    </p>
                  )}
                </div>
              </div>
            </AccordionSection>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
