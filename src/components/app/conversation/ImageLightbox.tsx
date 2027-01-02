import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Dialog } from "radix-ui";
import { Download, Image as ImageIcon, Minus, Plus, Sticker, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { useResolvedMediaUrl } from "../../../lib/media/useResolvedMediaUrl";
import {
  upscaleImage,
  type UpscaleResult,
} from "../../../lib/media/upscaleImage";
import { saveAttachmentFromUrl } from "../../../lib/saveAttachment";
import { saveAttachmentAsSticker } from "../../../lib/stickers/saveAsStickerToast";
import { IconButton } from "../../ui/Button";
import type { LightboxImage } from "../chat/BubbleImage";

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const ZOOM_STEPS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
const UPSCALE_DEBOUNCE_MS = 140;

type View = { zoom: number; x: number; y: number };
type Size = { width: number; height: number };

/** Lightbox: palco de tamanho fixo sobre véu smoked, com transição de
 *  abertura/fecho, zoom (roda, botões, duplo clique, teclado) e arrastar.
 *  Imagens pequenas não são esticadas: mantêm o tamanho natural no palco e
 *  ampliam-se com resample de alta qualidade + unsharp mask (ver upscaleImage). */
export function ImageLightbox({
  image,
  onClose,
}: {
  image: LightboxImage | null;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion() === true;
  // Mantém o último imagem montado durante a animação de saída.
  const [rendered, setRendered] = useState<LightboxImage | null>(image);
  useEffect(() => {
    if (image) setRendered(image);
  }, [image]);

  const open = image !== null;
  const enter = reduceMotion
    ? { duration: 0.01 }
    : { duration: 0.26, ease: [0.16, 1, 0.3, 1] as const };
  const leave = reduceMotion
    ? { duration: 0.01 }
    : { duration: 0.17, ease: "easeOut" as const };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {open && rendered && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-[6px] data-[state=closed]:pointer-events-none"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={leave}
              />
            </Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 z-[91] flex items-center justify-center pb-[calc(12px+var(--safe-bottom))] pl-[calc(12px+var(--safe-left))] pr-[calc(12px+var(--safe-right))] pt-[calc(12px+var(--safe-top))]">
              <Dialog.Content asChild forceMount>
                <motion.div
                  aria-describedby="lightbox-caption"
                  className="glass-smoked pointer-events-auto flex max-h-[calc(94dvh-var(--safe-top)-var(--safe-bottom))] w-[min(94vw,1120px)] flex-col gap-2.5 rounded-[22px] border border-line p-3 shadow-float outline-none data-[state=closed]:pointer-events-none"
                  initial={
                    reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 8 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    reduceMotion
                      ? { opacity: 0, transition: leave }
                      : { opacity: 0, scale: 0.96, y: 6, transition: leave }
                  }
                  transition={enter}
                >
                  <LightboxBody
                    key={rendered.url}
                    image={rendered}
                    reduceMotion={reduceMotion}
                  />
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

function LightboxBody({
  image,
  reduceMotion,
}: {
  image: LightboxImage;
  reduceMotion: boolean;
}) {
  const { t } = useI18n();
  const media = useResolvedMediaUrl(image.url, { sizeBytes: image.sizeBytes });
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [natural, setNatural] = useState<Size | null>(null);
  const [stage, setStage] = useState<Size | null>(null);
  const [upscaled, setUpscaled] = useState<UpscaleResult | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const imageFailed = resolvedUrl != null && failedUrl === resolvedUrl;
  const usableUrl = resolvedUrl && !imageFailed ? resolvedUrl : undefined;
  // O <img> fica invisível até haver dimensões naturais E palco medido: sem
  // isto, enquanto a imagem carrega (ou antes do onLoad fazer commit), o
  // elemento sem width/height e com `max-w-none` aparecia no tamanho natural
  // gigante e só depois saltava para o ajuste — o "flash" ao abrir o anexo.
  const naturalKnown = natural != null && natural.width > 0 && natural.height > 0;
  const imageReady = Boolean(usableUrl && naturalKnown && stage && stage.width > 0 && stage.height > 0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const upscaledRef = useRef<UpscaleResult | null>(null);

  // Ajuste = nunca ampliar automaticamente: uma imagem pequena fica ao
  // tamanho natural no palco grande e o utilizador amplia com o zoom.
  const fit =
    natural && stage && natural.width > 0 && natural.height > 0
      ? Math.min(stage.width / natural.width, stage.height / natural.height, 1)
      : 1;
  const baseWidth = natural ? natural.width * fit : 0;
  const baseHeight = natural ? natural.height * fit : 0;
  /** Escala real em píxeis de ecrã por píxel original. */
  const effectiveZoom = fit * view.zoom;

  const clampPan = useCallback(
    (next: { x: number; y: number }, zoom: number) => {
      if (!natural || !stage) return { x: 0, y: 0 };
      const maxX = Math.max(0, (natural.width * fit * zoom - stage.width) / 2);
      const maxY = Math.max(0, (natural.height * fit * zoom - stage.height) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, next.x)),
        y: Math.max(-maxY, Math.min(maxY, next.y)),
      };
    },
    [natural, stage, fit],
  );

  const zoomTo = useCallback(
    (nextRaw: number, anchor?: { x: number; y: number }) => {
      setView((prev) => {
        const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextRaw));
        const ratio = zoom / prev.zoom;
        const raw = anchor
          ? {
              x: anchor.x - (anchor.x - prev.x) * ratio,
              y: anchor.y - (anchor.y - prev.y) * ratio,
            }
          : { x: prev.x * ratio, y: prev.y * ratio };
        return { zoom, ...clampPan(raw, zoom) };
      });
    },
    [clampPan],
  );

  const stepZoom = useCallback(
    (direction: 1 | -1) => {
      const current = view.zoom;
      const next =
        direction > 0
          ? (ZOOM_STEPS.find((s) => s > current + 0.001) ?? MAX_ZOOM)
          : ([...ZOOM_STEPS].reverse().find((s) => s < current - 0.001) ?? MIN_ZOOM);
      zoomTo(next);
    },
    [view.zoom, zoomTo],
  );

  const resetZoom = () => setView({ zoom: 1, x: 0, y: 0 });

  // Observa o tamanho do palco para calcular o ajuste e limitar o pan.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStage({ width: el.clientWidth, height: el.clientHeight });
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fica dentro dos limites quando o palco ou as dimensões mudam.
  useEffect(() => {
    setView((prev) => ({ ...prev, ...clampPan({ x: prev.x, y: prev.y }, prev.zoom) }));
  }, [clampPan]);

  // Roda do rato: listener nativo não-passivo para poder prevenir scroll.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const anchor = {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      };
      zoomTo(view.zoom * Math.exp(-event.deltaY * 0.0018), anchor);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [view.zoom, zoomTo]);

  // Upscale em canvas (resample "high" + unsharp) depois do zoom assentar.
  useEffect(() => {
    if (!usableUrl || !natural || effectiveZoom <= 1.01) {
      upscaledRef.current?.revoke();
      upscaledRef.current = null;
      setUpscaled(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void upscaleImage(usableUrl, effectiveZoom, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) {
            result?.revoke();
            return;
          }
          upscaledRef.current?.revoke();
          upscaledRef.current = result;
          setUpscaled(result);
        })
        .catch(() => {
          // AbortError ao mudar de zoom/fechar: o resultado pendente já foi
          // descartado dentro de upscaleImage; não há estado a atualizar.
        });
    }, UPSCALE_DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [usableUrl, effectiveZoom, natural]);

  useEffect(
    () => () => {
      upscaledRef.current?.revoke();
      upscaledRef.current = null;
    },
    [],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (view.zoom <= MIN_ZOOM + 0.001 || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.x,
      originY: view.y,
    };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = {
      x: drag.originX + (event.clientX - drag.startX),
      y: drag.originY + (event.clientY - drag.startY),
    };
    setView((prev) => ({ ...prev, ...clampPan(next, prev.zoom) }));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const anchor = {
      x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2,
    };
    zoomTo(view.zoom > 1.05 ? MIN_ZOOM : 2.5, anchor);
  };

  // Atalhos ao nível da janela: o foco do Dialog fica no Content (pai),
  // pelo que um handler no palco não receberia as teclas.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        stepZoom(1);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        stepZoom(-1);
      } else if (event.key === "0") {
        event.preventDefault();
        resetZoom();
      } else if (view.zoom > 1) {
        const step = 48;
        const deltas: Record<string, { x: number; y: number }> = {
          ArrowLeft: { x: step, y: 0 },
          ArrowRight: { x: -step, y: 0 },
          ArrowUp: { x: 0, y: step },
          ArrowDown: { x: 0, y: -step },
        };
        const delta = deltas[event.key];
        if (delta) {
          event.preventDefault();
          setView((prev) => ({
            ...prev,
            ...clampPan({ x: prev.x + delta.x, y: prev.y + delta.y }, prev.zoom),
          }));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepZoom, resetZoom, view.zoom, clampPan]);

  const download = async () => {
    if (!resolvedUrl) {
      toast(t("chat.download"), { description: t("chat.downloadErrorDesc") });
      return;
    }
    try {
      const savedPath = await saveAttachmentFromUrl(resolvedUrl, image.name);
      if (savedPath) {
        toast(t("chat.download"), { description: t("chat.downloadSavedDesc", { path: savedPath }) });
      }
    } catch {
      toast(t("chat.download"), { description: t("chat.downloadErrorDesc") });
    }
  };

  const retryImage = () => {
    setFailedUrl(null);
    media.retry();
  };

  return (
    <div className="flex flex-col gap-2.5 outline-none">
      <div className="flex items-center justify-between gap-3 px-1 pt-0.5">
        <div className="min-w-0">
          <Dialog.Title className="truncate text-[13.5px] font-semibold text-[color:var(--glass-label-ink)]">
            {image.name}
          </Dialog.Title>
          <Dialog.Description
            id="lightbox-caption"
            className="mt-0.5 truncate text-[11.5px] leading-snug text-[color:var(--glass-label-muted)]"
          >
            {image.caption ? `${image.caption} · ${image.meta}` : image.meta}
          </Dialog.Description>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="inline-flex items-center gap-0.5 rounded-[11px] border border-white/15 bg-black/25 p-0.5">
            <IconButton
              variant="inverse"
              size="sm"
              aria-label={t("chat.zoomOut")}
              tooltip={t("chat.zoomOut")}
              disabled={view.zoom <= MIN_ZOOM + 0.001}
              onClick={() => stepZoom(-1)}
            >
              <Minus className="size-3.5" />
            </IconButton>
            <button
              type="button"
              aria-label={t("chat.zoomReset")}
              title={t("chat.zoomReset")}
              onClick={resetZoom}
              className="focus-aura min-w-[50px] rounded-[8px] px-1 py-1 font-mono text-[11px] font-medium tabular-nums text-white/85 transition-colors hover:bg-white/10 hover:text-white"
            >
              {Math.round(effectiveZoom * 100)}%
            </button>
            <IconButton
              variant="inverse"
              size="sm"
              aria-label={t("chat.zoomIn")}
              tooltip={t("chat.zoomIn")}
              disabled={view.zoom >= MAX_ZOOM - 0.001}
              onClick={() => stepZoom(1)}
            >
              <Plus className="size-3.5" />
            </IconButton>
          </div>
          <IconButton
            variant="inverse"
            size="sm"
            className="border border-white/15 bg-black/25"
            aria-label={t("chat.downloadAria", { name: image.name })}
            tooltip={t("chat.download")}
            disabled={!resolvedUrl}
            onClick={download}
          >
            <Download className="size-4" />
          </IconButton>
          <IconButton
            variant="inverse"
            size="sm"
            className="border border-white/15 bg-black/25"
            aria-label={t("chat.saveAsStickerAria", { name: image.name })}
            tooltip={t("chat.saveAsSticker")}
            disabled={!resolvedUrl}
            onClick={() => {
              if (!resolvedUrl) return;
              void saveAttachmentAsSticker({ url: resolvedUrl, name: image.name }, t);
            }}
          >
            <Sticker className="size-4" />
          </IconButton>
          <Dialog.Close asChild>
            <IconButton
              variant="inverse"
              size="sm"
              className="border border-white/15 bg-black/25"
              aria-label={t("chat.closeImageAria")}
              title={t("chat.close")}
            >
              <X className="size-4" />
            </IconButton>
          </Dialog.Close>
        </div>
      </div>

      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        className={cn(
          "lightbox-stage relative h-[min(66vh,660px)] w-full touch-none select-none overflow-hidden border border-white/10",
          view.zoom > MIN_ZOOM + 0.001
            ? dragging
              ? "cursor-grabbing"
              : "cursor-grab"
            : "cursor-zoom-in",
        )}
      >
        <div className="absolute inset-0 flex items-center justify-center">
          {usableUrl && (
            <img
              src={upscaled?.url ?? usableUrl}
              alt={image.name}
              draggable={false}
              onLoad={(event) => {
                if (upscaled) return;
                const el = event.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setNatural((prev) =>
                    prev &&
                    prev.width === el.naturalWidth &&
                    prev.height === el.naturalHeight
                      ? prev
                      : { width: el.naturalWidth, height: el.naturalHeight },
                  );
                }
              }}
              onError={() => setFailedUrl(usableUrl)}
              className={cn(
                "max-w-none shrink-0 shadow-[0_18px_50px_rgba(0,0,0,0.55)]",
                !imageReady && "invisible",
              )}
              style={{
                width: imageReady ? baseWidth : undefined,
                height: imageReady ? baseHeight : undefined,
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom})`,
                transition: reduceMotion || dragging ? "none" : "transform 110ms ease-out",
              }}
            />
          )}
          {!imageReady && (
            <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-[12px] text-white/75">
              <ImageIcon
                className={cn(
                  "size-6 text-white/60",
                  !imageFailed &&
                    media.status !== "failed" &&
                    media.status !== "too-large" &&
                    "animate-pulse",
                )}
                aria-hidden
              />
              {imageFailed || media.status === "failed" ? (
                <>
                  <span>{t("people.filesPreviewUnavailable")}</span>
                  <button
                    type="button"
                    className="focus-aura pointer-events-auto text-[11.5px] font-semibold text-white/85 underline"
                    onClick={retryImage}
                  >
                    {t("chat.tryAgain")}
                  </button>
                </>
              ) : media.status === "too-large" ? (
                <span>{t("people.filesPreviewUnavailable")}</span>
              ) : (
                <span className="animate-pulse">{image.name}</span>
              )}
            </span>
          )}
        </div>
        {upscaled && (
          <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-[7px] bg-black/50 px-2 py-1 font-mono text-[9.5px] font-medium text-white/75">
            HD
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 px-1 pb-0.5 font-mono text-[10.5px] text-[color:var(--glass-label-muted)]">
        <span>
          {natural
            ? t("chat.imageDimensions", { width: natural.width, height: natural.height })
            : ""}
        </span>
        <span className="truncate">{t("chat.zoomHint")}</span>
      </div>
    </div>
  );
}
