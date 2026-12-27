import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { useInView } from "../../../lib/media/useInView";
import { useResolvedMediaUrl } from "../../../lib/media/useResolvedMediaUrl";
import type { AttachmentRef } from "../../../lib/providers/types";

export type LightboxImage = {
  url: string;
  name: string;
  meta: string;
  caption?: string;
  sizeBytes?: number;
};

/**
 * Sticker dentro da mensagem: caixa transparente `object-contain` (máx.
 * 168px sozinho, 144px com caption), sem clique/lightbox — nunca colapsa
 * para chip; sem URL fica o placeholder na mesma caixa.
 */
export function BubbleSticker({
  attachment,
  reduceMotion,
  inline = false,
}: {
  attachment: AttachmentRef;
  reduceMotion: boolean;
  /** Com caption/replyTo dentro da bolha normal: caixa menor. */
  inline?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const { t } = useI18n();
  const { ref: viewRef, inView } = useInView<HTMLSpanElement>();
  const media = useResolvedMediaUrl(attachment.url, {
    sizeBytes: attachment.sizeBytes,
    enabled: inView,
  });
  const aspectRatio =
    attachment.width && attachment.height ? `${attachment.width}/${attachment.height}` : "1/1";
  const boxWidth = inline ? "w-[min(144px,40vw)] max-w-full" : "w-[min(168px,44vw)] max-w-full";
  const isVideo = !!attachment.mimeType?.startsWith("video/") || attachment.kind === "video";
  const resolvedUrl = media.status === "ready" && !failed ? media.src : undefined;
  const retry = () => {
    setFailed(false);
    setRetryNonce((n) => n + 1);
    media.retry();
  };

  if (!resolvedUrl) {
    if (media.status === "loading" || media.status === "idle") {
      return (
        <span
          ref={viewRef}
          className={`relative block ${boxWidth} overflow-hidden rounded-[12px] bg-inset`}
          style={{ aspectRatio }}
          role="img"
          aria-label={attachment.name}
        >
          <span className="absolute inset-0 flex animate-pulse items-center justify-center px-3" aria-hidden>
            <ImageIcon className="size-5 text-ink-muted" />
          </span>
        </span>
      );
    }
    const canRetry = media.status === "failed" || failed;
    return (
      <span
        ref={viewRef}
        className={`relative block ${boxWidth} overflow-hidden rounded-[12px] bg-inset`}
        style={{ aspectRatio }}
        role="img"
        aria-label={t("chat.imageAria", { name: attachment.name })}
      >
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center">
          <ImageIcon className="size-5 text-ink-muted" aria-hidden />
          {canRetry ? (
            <button
              type="button"
              className="focus-aura text-[11px] font-semibold text-ink-secondary underline"
              aria-label={t("chat.retryImageAria", { name: attachment.name })}
              onClick={retry}
            >
              {t("chat.tryAgain")}
            </button>
          ) : media.status === "too-large" ? (
            <span className="max-w-full truncate text-[10.5px] text-ink-muted">
              {t("people.filesPreviewUnavailable")}
            </span>
          ) : null}
        </span>
      </span>
    );
  }

  return (
    <span
      ref={viewRef}
      className={`relative block ${boxWidth}`}
      style={{ aspectRatio }}
      role="img"
      aria-label={attachment.name}
    >
      {isVideo ? (
        <video
          key={retryNonce}
          src={resolvedUrl}
          aria-label={attachment.name}
          muted
          loop
          playsInline
          autoPlay={!reduceMotion}
          preload={reduceMotion ? "metadata" : "auto"}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-contain"
        />
      ) : (
        <img
          key={retryNonce}
          src={resolvedUrl}
          alt={attachment.name}
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-contain"
        />
      )}
    </span>
  );
}

/** Imagem dentro da bolha: caixa com proporção reservada (sem saltos de
 *  layout), shimmer enquanto carrega, placeholder na mesma caixa se faltar
 *  a preview, clique abre o lightbox. */
export function BubbleImage({
  attachment,
  caption,
  onOpen,
}: {
  attachment: AttachmentRef;
  caption?: string;
  onOpen: (image: LightboxImage) => void;
}) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const { t } = useI18n();
  const { ref: viewRef, inView } = useInView<HTMLButtonElement>();
  const media = useResolvedMediaUrl(attachment.url, {
    sizeBytes: attachment.sizeBytes,
    enabled: inView,
  });
  const aspectRatio =
    attachment.width && attachment.height ? `${attachment.width}/${attachment.height}` : "4/3";
  // Largura definida (não w-full): a bolha é shrink-to-fit e, sem texto a
  // dar-lhe largura, uma caixa w-full com img absoluta colapsava para ~0.
  const boxWidth = "w-[min(320px,62vw)] max-w-full";
  const resolvedUrl = media.status === "ready" && !failed ? media.src : undefined;
  const loaded = resolvedUrl != null && loadedSrc === resolvedUrl;
  const retry = () => {
    setFailed(false);
    setLoadedSrc(null);
    setRetryNonce((n) => n + 1);
    media.retry();
  };

  // Sem URL (bytes perdidos ao persistir) ou preview que falhou: a bolha
  // mantém a caixa/aspeto da imagem como se tivesse enviado — nunca colapsa
  // para um chip de texto.
  const placeholder = (showRetry: boolean, message?: string) => (
    <span
      ref={viewRef}
      className={`relative block ${boxWidth} overflow-hidden rounded-[12px] bg-inset`}
      style={{ aspectRatio }}
      role="img"
      aria-label={t("chat.imageAria", { name: attachment.name })}
    >
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center">
        <ImageIcon className="size-5 text-ink-muted" aria-hidden />
        <span className="max-w-full truncate text-[11px] font-medium text-ink-secondary">
          {attachment.name}
        </span>
        {showRetry ? (
          <button
            type="button"
            className="focus-aura text-[11px] font-semibold text-ink-secondary underline"
            aria-label={t("chat.retryImageAria", { name: attachment.name })}
            onClick={retry}
          >
            {t("chat.tryAgain")}
          </button>
        ) : message ? (
          <span className="max-w-full truncate text-[10.5px] text-ink-muted">{message}</span>
        ) : null}
      </span>
    </span>
  );

  if (!attachment.url) return placeholder(false);
  if (media.status === "too-large") return placeholder(false, t("people.filesPreviewUnavailable"));
  if (media.status === "failed" || failed) return placeholder(true);
  if (!resolvedUrl) {
    // Ainda a resolver (`idle`/`loading`): mesma caixa com shimmer, sem
    // disparar decode nem mostrar imagem partida.
    return (
      <span
        ref={viewRef}
        className={`relative block ${boxWidth} overflow-hidden rounded-[12px] bg-inset`}
        style={{ aspectRatio }}
        role="img"
        aria-label={t("chat.imageAria", { name: attachment.name })}
      >
        <span className="absolute inset-0 flex animate-pulse items-center justify-center" aria-hidden>
          <ImageIcon className="size-5 text-ink-muted" />
        </span>
      </span>
    );
  }

  return (
    <button
      ref={viewRef}
      type="button"
      aria-label={t("chat.openImageAria", { name: attachment.name })}
      className={`focus-aura group relative block ${boxWidth} cursor-zoom-in overflow-hidden rounded-[12px] bg-inset outline-none`}
      style={{ aspectRatio }}
      onClick={() =>
        onOpen({
          url: resolvedUrl,
          name: attachment.name,
          meta: attachment.meta,
          caption,
          sizeBytes: attachment.sizeBytes,
        })
      }
    >
      <img
        key={`${resolvedUrl}-${retryNonce}`}
        src={resolvedUrl}
        alt={attachment.name}
        loading="lazy"
        onLoad={() => setLoadedSrc(resolvedUrl)}
        onError={() => setFailed(true)}
        className={cn(
          "absolute inset-0 size-full object-cover transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0",
        )}
      />
      {!loaded && (
        <span className="absolute inset-0 flex animate-pulse items-center justify-center" aria-hidden>
          <ImageIcon className="size-5 text-ink-muted" />
        </span>
      )}
    </button>
  );
}
