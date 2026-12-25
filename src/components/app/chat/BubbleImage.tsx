import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import type { AttachmentRef } from "../../../lib/providers/types";

export type LightboxImage = { url: string; name: string; meta: string; caption?: string };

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
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const { t } = useI18n();
  const url = attachment.url ?? "";
  const aspectRatio =
    attachment.width && attachment.height ? `${attachment.width}/${attachment.height}` : "4/3";
  // Largura definida (não w-full): a bolha é shrink-to-fit e, sem texto a
  // dar-lhe largura, uma caixa w-full com img absoluta colapsava para ~0.
  const boxWidth = "w-[min(320px,62vw)] max-w-full";

  // Sem URL (bytes perdidos ao persistir) ou preview que falhou: a bolha
  // mantém a caixa/aspeto da imagem como se tivesse enviado — nunca colapsa
  // para um chip de texto.
  const placeholder = (showRetry: boolean) => (
    <span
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
        {showRetry && (
          <button
            type="button"
            className="focus-aura text-[11px] font-semibold text-ink-secondary underline"
            aria-label={t("chat.retryImageAria", { name: attachment.name })}
            onClick={() => {
              setFailed(false);
              setLoaded(false);
              setRetryNonce((n) => n + 1);
            }}
          >
            {t("chat.tryAgain")}
          </button>
        )}
      </span>
    </span>
  );

  if (!url) return placeholder(false);
  if (failed) return placeholder(true);

  return (
    <button
      type="button"
      aria-label={t("chat.openImageAria", { name: attachment.name })}
      className={`focus-aura group relative block ${boxWidth} cursor-zoom-in overflow-hidden rounded-[12px] bg-inset outline-none`}
      style={{ aspectRatio }}
      onClick={() => onOpen({ url, name: attachment.name, meta: attachment.meta, caption })}
    >
      <img
        key={retryNonce}
        src={url}
        alt={attachment.name}
        loading="lazy"
        onLoad={() => setLoaded(true)}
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
