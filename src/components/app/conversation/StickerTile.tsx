import { useEffect, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { useI18n } from "../../../lib/i18n";
import { useStickerLibrary } from "../../../lib/stickers/stickerLibrary";
import type { StoredStickerMeta } from "../../../lib/stickers/stickerPolicy";
import { cn } from "../../../lib/cn";

/**
 * Tile da grelha de stickers: poster estático por omissão; em hover/focus
 * (e sem reduced-motion) troca para a fonte animada — nunca autoplay em
 * massa na grelha inteira. Se o poster falhar, cai para a fonte.
 */
export function StickerTile({
  sticker,
  reduceMotion,
  onSelect,
}: {
  sticker: StoredStickerMeta;
  reduceMotion: boolean;
  onSelect: (sticker: StoredStickerMeta) => void;
}) {
  const { t } = useI18n();
  const getAssets = useStickerLibrary((s) => s.getAssets);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);
  const [posterBroken, setPosterBroken] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let posterObjectUrl: string | null = null;
    let blobObjectUrl: string | null = null;
    void getAssets(sticker.id).then((assets) => {
      if (cancelled) return;
      if (!assets) {
        setFailed(true);
        return;
      }
      blobObjectUrl = URL.createObjectURL(assets.blob);
      posterObjectUrl = assets.posterBlob ? URL.createObjectURL(assets.posterBlob) : null;
      setFailed(false);
      setPosterBroken(false);
      setBlobUrl(blobObjectUrl);
      setPosterUrl(posterObjectUrl);
    });
    return () => {
      cancelled = true;
      if (blobObjectUrl) URL.revokeObjectURL(blobObjectUrl);
      if (posterObjectUrl) URL.revokeObjectURL(posterObjectUrl);
    };
  }, [getAssets, sticker.id]);

  const isVideo = sticker.mimeType.startsWith("video/");
  const showAnimated = active && !reduceMotion && !!blobUrl && (!!posterUrl || !isVideo);
  const stillUrl = !posterBroken && posterUrl ? posterUrl : isVideo ? null : blobUrl;

  return (
    <button
      type="button"
      aria-label={t(isVideo ? "chat.sendVideoStickerAria" : "chat.sendStickerAria", {
        name: sticker.name,
      })}
      onClick={() => onSelect(sticker)}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
      className="focus-aura relative inline-flex size-[76px] items-center justify-center overflow-hidden rounded-[10px] outline-none transition-colors hover:bg-inset active:scale-95"
    >
      {!failed && stillUrl && !showAnimated ? (
        <img
          src={stillUrl}
          alt=""
          aria-hidden
          draggable={false}
          onError={() => {
            // Poster ilegível cai para a fonte; fonte ilegível vira placeholder.
            if (stillUrl === posterUrl) setPosterBroken(true);
            else setFailed(true);
          }}
          className="size-full object-contain p-1.5"
        />
      ) : isVideo && blobUrl && !failed ? (
        <video
          src={blobUrl}
          aria-hidden
          muted
          loop
          playsInline
          autoPlay={showAnimated}
          preload={reduceMotion ? "none" : "metadata"}
          className={cn(
            "size-full object-contain p-1.5",
            showAnimated || !posterUrl ? undefined : "opacity-0",
          )}
        />
      ) : blobUrl && !failed ? (
        <img
          src={blobUrl}
          alt=""
          aria-hidden
          draggable={false}
          onError={() => setFailed(true)}
          className="size-full object-contain p-1.5"
        />
      ) : failed ? (
        <span className="flex size-full items-center justify-center rounded-[10px] bg-inset" aria-hidden>
          <ImageIcon className="size-5 text-ink-muted" />
        </span>
      ) : null}
    </button>
  );
}
