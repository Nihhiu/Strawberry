import { useState } from "react";
import { useReducedMotion } from "motion/react";
import { Image as ImageIcon } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { VoiceNotePlayer } from "./VoiceNotePlayer";

/**
 * Miniatura do anexo pendente. O original fica por baixo e o resultado da
 * compressão entra por cima em fade quando carrega — trocar o `src` no mesmo
 * <img> fazia a miniatura piscar em branco durante alguns frames.
 */
export function PendingAttachmentThumbnail({
  previewUrl,
  originalPreviewUrl,
  name,
  kind,
  waveform,
  durationMs,
  mimeType,
  onOpen,
}: {
  previewUrl?: string;
  originalPreviewUrl?: string;
  name: string;
  /** Voice pendings preview inline with the compact player, not an image. */
  kind?: string;
  waveform?: number[];
  durationMs?: number;
  mimeType?: string;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const reduceMotion = useReducedMotion() === true;
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  // Sticker pendente: miniatura transparente `object-contain`, não clicável
  // (a remoção é o X do chip) — sem fundo que esconda o alpha.
  if (kind === "sticker") {
    const isVideo = !!mimeType?.startsWith("video/");
    return (
      <span className="relative block size-14 shrink-0 overflow-hidden rounded-[10px]" aria-hidden>
        {!previewUrl ? (
          <span className="flex size-full items-center justify-center">
            <ImageIcon className="size-4 text-ink-muted" />
          </span>
        ) : isVideo ? (
          <video
            src={previewUrl}
            muted
            loop
            playsInline
            autoPlay={!reduceMotion}
            preload={reduceMotion ? "metadata" : "auto"}
            className="absolute inset-0 size-full object-contain p-1"
          />
        ) : (
          <img
            src={previewUrl}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full object-contain p-1"
          />
        )}
      </span>
    );
  }

  if (kind === "voice") {
    return (
      <span className="shrink-0">
        <VoiceNotePlayer
          url={previewUrl}
          waveform={waveform}
          durationMs={durationMs}
          mimeType={mimeType}
          compact
        />
      </span>
    );
  }

  if (!previewUrl) {
    return (
      <span
        className="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-panel"
        aria-hidden
      >
        <ImageIcon className="size-4 text-ink-muted" />
      </span>
    );
  }

  const baseUrl = originalPreviewUrl ?? previewUrl;
  const overlayUrl = previewUrl !== baseUrl ? previewUrl : undefined;
  const overlayLoaded = overlayUrl !== undefined && loadedUrl === overlayUrl;

  return (
    <button
      type="button"
      aria-label={t("chat.openImageAria", { name })}
      className="focus-aura group relative size-14 shrink-0 cursor-zoom-in overflow-hidden rounded-[10px] bg-panel outline-none"
      onClick={onOpen}
    >
      <img
        key={baseUrl}
        src={baseUrl}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-cover"
      />
      {overlayUrl && (
        <img
          key={overlayUrl}
          src={overlayUrl}
          alt=""
          draggable={false}
          ref={(node) => {
            if (node?.complete && node.naturalWidth > 0) {
              setLoadedUrl((prev) => (prev === overlayUrl ? prev : overlayUrl));
            }
          }}
          onLoad={() => setLoadedUrl(overlayUrl)}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-200 ease-out motion-reduce:transition-none",
            overlayLoaded ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </button>
  );
}
