import { Dialog } from "radix-ui";
import { Download, X } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../../lib/i18n";
import { IconButton } from "../../ui/Button";
import type { LightboxImage } from "../chat/BubbleImage";

/** Lightbox: imagem em ecrã cheio sobre véu smoked. */
export function ImageLightbox({
  image,
  onClose,
}: {
  image: LightboxImage | null;
  onClose: () => void;
}) {
  const { t } = useI18n();

  return (
    <Dialog.Root open={image !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby="lightbox-caption"
          className="glass-smoked fixed left-1/2 top-1/2 z-[91] flex max-h-[92vh] w-auto max-w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 rounded-[20px] border border-line bg-panel/80 p-4 shadow-float outline-none"
        >
          {image && (
            <>
              <img
                src={image.url}
                alt={image.name}
                className="max-h-[74vh] w-auto max-w-full rounded-[14px] object-contain"
              />
              <div className="flex w-full items-start justify-between gap-3 px-1">
                <div className="min-w-0">
                  <Dialog.Title className="truncate text-[13px] font-semibold text-ink">
                    {image.name}
                  </Dialog.Title>
                  <Dialog.Description
                    id="lightbox-caption"
                    className="mt-0.5 text-[11.5px] leading-snug text-ink-secondary"
                  >
                    {image.caption ? `${image.caption} · ${image.meta}` : image.meta}
                  </Dialog.Description>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t("chat.downloadAria", { name: image.name })}
                    className="focus-aura inline-flex size-8 items-center justify-center rounded-[10px] border border-line bg-panel text-ink-secondary transition-colors hover:text-ink"
                    onClick={async () => {
                      // `download` cross-origin é ignorado pelo browser:
                      // descarrega para blob e dispara o download local.
                      try {
                        const res = await fetch(image.url);
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        const blob = await res.blob();
                        const objectUrl = URL.createObjectURL(blob);
                        const link = document.createElement("a");
                        link.href = objectUrl;
                        link.download = image.name;
                        link.click();
                        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
                      } catch {
                        toast(t("chat.download"), { description: t("chat.downloadErrorDesc") });
                      }
                    }}
                  >
                    <Download className="size-4" />
                  </button>
                  <Dialog.Close asChild>
                    <IconButton variant="panel" size="sm" aria-label={t("chat.closeImageAria")}>
                      <X className="size-4" />
                    </IconButton>
                  </Dialog.Close>
                </div>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
