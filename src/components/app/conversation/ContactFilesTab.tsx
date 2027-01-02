import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music,
  Play,
  Sticker as StickerIcon,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { messagePaginationUnavailable } from "../../../lib/extensions/bridge";
import { useI18n } from "../../../lib/i18n";
import { isMediaProxyUrl, resolveMediaProxyUrl } from "../../../lib/media/attachmentMedia";
import { useInView } from "../../../lib/media/useInView";
import { useResolvedMediaUrl } from "../../../lib/media/useResolvedMediaUrl";
import {
  collectAttachments,
  groupAttachmentsByCategory,
  mergeCollectedAttachments,
  type CollectedAttachment,
} from "../../../lib/people";
import type { Message } from "../../../lib/providers/types";
import { saveAttachmentFromUrl } from "../../../lib/saveAttachment";
import { useAppStore } from "../../../lib/store";
import { VoiceNotePlayer } from "./VoiceNotePlayer";
import type { LightboxImage } from "../chat/BubbleImage";

/** Fills iniciais de paginação de anexos em curso, por conjunto de
 *  conversas: um segundo fill para as mesmas conversas (remount
 *  concorrente) não arranca enquanto outro estiver ativo. O token (objeto
 *  único por fill) evita que o `finally`/cleanup de um fill antigo apague a
 *  entrada de um fill novo que entretanto arrancou para as mesmas
 *  conversas. */
const filesFillInFlight = new Map<string, object>();

/** Fill inicial ao abrir: carrega até cada conversa ter este mínimo de
 *  entradas no cache efémero de anexos… */
const FILES_INITIAL_FILL_TARGET = 30;
/** …ou até este teto de páginas iniciais por conversa (o resto fica para o
 *  sentinel quando o utilizador descer ao fim da lista). */
const FILES_INITIAL_FILL_MAX_PAGES = 4;

/** Tentativas seguidas sem progresso (cursor/cache parados) antes de parar
 *  o fill de uma conversa: cobre página em curso noutro sítio e erro da
 *  bridge sem presumir `hasMore` eterno. */
const MAX_ATTEMPTS_WITHOUT_PROGRESS = 4;

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Separador «Ficheiros» do painel de detalhes: anexos das mensagens guardadas
 * de TODAS as conversas ligadas (ou só da conversa ativa, quando não há
 * pessoa), mais recentes primeiro, separados por categoria (`kind`/`mimeType`,
 * ver `attachmentCategory` em people.ts): Imagens e Stickers em grelha de
 * miniaturas (imagens abrem o lightbox), Vídeos em grelha (clique expande o
 * player), Áudios com player inline (nota de voz com waveform) e os restantes
 * documentos em linhas de ficheiro (descarregam quando têm URL). Sem URL, o
 * anexo fica na sua categoria com tile de pré-visualização indisponível —
 * nunca cai em «Ficheiros». Sem contagens; quando alguma cadeia de anexos
 * não pôde ser lida até ao fim, o rodapé di-lo. Ao montar, faz fill inicial
 * limitado do cache efémero de anexos (`loadOlderAttachments`, sequencial
 * por conversa) e o sentinel no fim carrega uma página por reveal, sem
 * nunca carregar mensagens para a conversa só para listar ficheiros.
 */
export function ContactFilesTab({
  messagesByConversation,
  conversationIds,
  onOpenImage,
}: {
  messagesByConversation: Readonly<Record<string, readonly Message[] | undefined>>;
  conversationIds: readonly string[];
  onOpenImage: (image: LightboxImage) => void;
}) {
  const { t } = useI18n();
  const idsKey = useMemo(() => [...new Set(conversationIds)].join("\u0000"), [conversationIds]);
  const loadOlderAttachments = useAppStore((s) => s.loadOlderAttachments);
  const attachmentsByConversation = useAppStore((s) => s.attachmentsByConversation);
  const attachmentsPageByConversation = useAppStore((s) => s.attachmentsPageByConversation);
  const loadedEntries = useMemo(
    () => collectAttachments(messagesByConversation, conversationIds),
    [messagesByConversation, conversationIds],
  );
  const cachedEntries = useMemo(
    () => (idsKey ? idsKey.split("\u0000") : []).flatMap((id) => attachmentsByConversation[id] ?? []),
    [attachmentsByConversation, idsKey],
  );
  const entries = useMemo(
    () => mergeCollectedAttachments(cachedEntries, loadedEntries),
    [cachedEntries, loadedEntries],
  );
  const [selectedVideoKey, setSelectedVideoKey] = useState<string | null>(null);
  const [fillingOlder, setFillingOlder] = useState(false);
  const fillActiveRef = useRef(false);
  const [fillSettledSeq, setFillSettledSeq] = useState(0);
  const [fillIncomplete, setFillIncomplete] = useState(false);
  const [sentinelLoading, setSentinelLoading] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const sentinelLoadingRef = useRef(false);
  // Há pelo menos uma conversa cuja cadeia de anexos pode continuar?
  const sentinelPossible = useMemo(
    () =>
      (idsKey ? idsKey.split("\u0000") : []).some((id) => {
        const page = attachmentsPageByConversation[id];
        return !page?.unavailable && (!page?.initialized || page.hasMore);
      }),
    [attachmentsPageByConversation, idsKey],
  );
  const loadingOlder = fillingOlder || sentinelLoading;

  // Ao abrir o Files, fill inicial LIMITADO do cache de anexos, conversa a
  // conversa em sequência (nunca rajadas em paralelo), uma página de cada
  // vez, com yield entre páginas para o render ter lugar. Para cada conversa
  // para quando o cache já tem o mínimo inicial, quando a cadeia acaba
  // (`hasMore=false`) ou ao teto de páginas iniciais; sem progresso repetido
  // há teto de tentativas. O estado de páginas é relido da store antes de
  // cada página; idsKey novo (cleanup) ou unmount cancelam novas chamadas
  // (uma página já em curso pode ainda assentar na store).
  useEffect(() => {
    const ids = idsKey ? idsKey.split("\u0000") : [];
    if (ids.length === 0 || filesFillInFlight.has(idsKey)) return;
    const fillToken = {};
    filesFillInFlight.set(idsKey, fillToken);
    fillActiveRef.current = true;
    let cancelled = false;
    // Sem nenhuma conversa por preencher, não há indicador (evita um flash
    // de «a carregar» ao abrir conversas curtas/já cheias).
    const needsFill = ids.some((id) => {
      const state = useAppStore.getState();
      const page = state.attachmentsPageByConversation?.[id];
      if (page?.unavailable || (page?.initialized && !page.hasMore)) return false;
      return (state.attachmentsByConversation?.[id]?.length ?? 0) < FILES_INITIAL_FILL_TARGET;
    });
    if (needsFill) setFillingOlder(true);
    setFillIncomplete(false);
    void (async () => {
      let incomplete = false;
      try {
        for (const conversationId of ids) {
          if (cancelled) break;
          let pagesLoaded = 0;
          let attemptsWithoutProgress = 0;
          while (pagesLoaded < FILES_INITIAL_FILL_MAX_PAGES) {
            if (cancelled) break;
            const state = useAppStore.getState();
            const page = state.attachmentsPageByConversation?.[conversationId];
            const cachedCount = state.attachmentsByConversation?.[conversationId]?.length ?? 0;
            if (cachedCount >= FILES_INITIAL_FILL_TARGET) break;
            if (page?.unavailable) {
              incomplete = true;
              break;
            }
            if (page?.initialized && !page.hasMore) {
              if (messagePaginationUnavailable(conversationId)) incomplete = true;
              break;
            }
            const cursorBefore = page?.nextCursor;
            const initializedBefore = Boolean(page?.initialized);
            let loaded = false;
            try {
              loaded = await loadOlderAttachments(conversationId);
            } catch {
              /* erro da bridge: conta como sem progresso, com teto */
            }
            if (cancelled) break;
            await waitMs(0);
            if (cancelled) break;
            const after = useAppStore.getState();
            const pageAfter = after.attachmentsPageByConversation?.[conversationId];
            const progressed =
              loaded &&
              ((after.attachmentsByConversation?.[conversationId]?.length ?? 0) > cachedCount ||
                pageAfter?.nextCursor !== cursorBefore ||
                Boolean(pageAfter?.initialized && !initializedBefore));
            if (progressed) {
              attemptsWithoutProgress = 0;
              pagesLoaded += 1;
              continue;
            }
            // Sem progresso: página em curso noutro lado (a store devolve
            // `false`) ou erro transitório da bridge. Pequeno backoff e
            // nova tentativa, mas com teto — o fill desta conversa termina
            // sempre e o sentinel pode tentar de novo no próximo reveal.
            attemptsWithoutProgress += 1;
            if (attemptsWithoutProgress >= MAX_ATTEMPTS_WITHOUT_PROGRESS) {
              incomplete = true;
              break;
            }
            await waitMs(50 * attemptsWithoutProgress);
          }
          if (cancelled) break;
          const finalPage =
            useAppStore.getState().attachmentsPageByConversation?.[conversationId];
          if (finalPage?.unavailable || messagePaginationUnavailable(conversationId)) {
            incomplete = true;
          }
          await waitMs(0);
        }
      } finally {
        if (filesFillInFlight.get(idsKey) === fillToken) filesFillInFlight.delete(idsKey);
        if (!cancelled) {
          fillActiveRef.current = false;
          setFillIncomplete(incomplete);
          setFillingOlder(false);
          // Recria o observer do sentinel: se ele já estava revelado durante
          // o fill, a nova observação volta a entregar a interseção.
          setFillSettledSeq((seq) => seq + 1);
        }
      }
    })();
    return () => {
      cancelled = true;
      fillActiveRef.current = false;
      if (filesFillInFlight.get(idsKey) === fillToken) filesFillInFlight.delete(idsKey);
    };
  }, [idsKey, loadOlderAttachments]);

  // Sentinel rearmável no fim da lista (observer próprio; `useInView` é
  // latch one-shot e serve só à media lazy dos tiles). Uma página por
  // reveal por conversa, sequencial: ao disparar desconecta, e ao terminar
  // volta a observar — se a página empurrou o sentinel para fora da margem
  // ele só torna a disparar quando o utilizador descer outra vez; se a
  // lista continua curta e o sentinel segue revelado, carrega a seguinte.
  useEffect(() => {
    if (fillingOlder || !sentinelPossible) return;
    const element = sentinelRef.current;
    if (!element) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (observerEntries) => {
        if (!observerEntries[0]?.isIntersecting) return;
        if (cancelled || sentinelLoadingRef.current || fillActiveRef.current) return;
        sentinelLoadingRef.current = true;
        setSentinelLoading(true);
        observer.disconnect();
        void (async () => {
          const ids = idsKey ? idsKey.split("\u0000") : [];
          let progressed = false;
          try {
            for (const conversationId of ids) {
              if (cancelled) break;
              const state = useAppStore.getState();
              const page = state.attachmentsPageByConversation?.[conversationId];
              if (page?.unavailable || (page?.initialized && !page.hasMore)) continue;
              const cursorBefore = page?.nextCursor;
              const initializedBefore = Boolean(page?.initialized);
              const countBefore =
                state.attachmentsByConversation?.[conversationId]?.length ?? 0;
              let loaded = false;
              try {
                loaded = await loadOlderAttachments(conversationId);
              } catch {
                /* erro transitório: conta como sem progresso */
              }
              if (!loaded) continue;
              if (cancelled) break;
              await waitMs(0);
              const after = useAppStore.getState();
              const pageAfter = after.attachmentsPageByConversation?.[conversationId];
              if (
                (after.attachmentsByConversation?.[conversationId]?.length ?? 0) > countBefore ||
                pageAfter?.nextCursor !== cursorBefore ||
                Boolean(pageAfter?.initialized && !initializedBefore)
              ) {
                progressed = true;
              }
            }
          } finally {
            sentinelLoadingRef.current = false;
            if (!cancelled) {
              setSentinelLoading(false);
              // Só re-observa se este reveal fez progresso (cursor/cache
              // avançou): sem progresso, re-observar um sentinel ainda
              // visível repetiria a mesma página em loop. Com progresso e
              // sentinel ainda revelado, a nova observação entrega o
              // próximo reveal; se a página o empurrou para fora da margem,
              // só dispara quando o utilizador descer outra vez.
              if (progressed) observer.observe(element);
            }
          }
        })();
      },
      { rootMargin: "400px" },
    );
    observer.observe(element);
    return () => {
      cancelled = true;
      sentinelLoadingRef.current = false;
      setSentinelLoading(false);
      observer.disconnect();
    };
    // `entriesEmpty`/`fillSettledSeq`: o nó do sentinel muda entre o ramo
    // vazio e o ramo com conteúdo, e a interseção pode ter sido entregue
    // (ignorada) durante o fill — recriar o observer nesses casos volta a
    // observar o nó atual e a receber a interseção corrente.
  }, [
    idsKey,
    loadOlderAttachments,
    sentinelPossible,
    fillingOlder,
    entries.length === 0,
    fillSettledSeq,
  ]);

  const showOnlyLoadedWarning =
    fillIncomplete ||
    conversationIds.some((id) => {
      const page = attachmentsPageByConversation[id];
      if (page?.unavailable) return true;
      // Bridge legada sem paginação: só há os anexos já carregados.
      if (messagePaginationUnavailable(id)) return true;
      // Nem cache inicializado nem mensagens carregadas nesta conversa.
      return !page?.initialized && !(messagesByConversation[id]?.length);
    });

  if (entries.length === 0) {
    return (
      <div className="space-y-3">
        {loadingOlder && <DrainProgress label={t("chat.loadingOlder")} />}
        <div className="rounded-[14px] border border-dashed border-line px-3 py-6 text-center">
          <p className="text-[12px] leading-snug text-ink-muted">{t("people.filesEmpty")}</p>
        </div>
        {sentinelPossible && <div ref={sentinelRef} aria-hidden="true" className="h-px" />}
        {showOnlyLoadedWarning && (
          <p className="text-[10.5px] leading-snug text-ink-muted">{t("people.filesPartial")}</p>
        )}
      </div>
    );
  }

  const groups = groupAttachmentsByCategory(entries);
  const selectedVideo =
    groups.video.find((e) => e.key === selectedVideoKey && e.attachment.url) ?? null;

  return (
    <div className="space-y-4">
      {loadingOlder && <DrainProgress label={t("chat.loadingOlder")} />}
      {groups.image.length > 0 && (
        <section>
          <SectionHeading label={t("people.filesImages")} />
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {groups.image.map((entry) => (
              <AttachmentThumb key={entry.key} entry={entry} onOpen={onOpenImage} />
            ))}
          </div>
        </section>
      )}
      {groups.video.length > 0 && (
        <section>
          <SectionHeading label={t("people.filesVideos")} />
          {selectedVideo && (
            <div className="mt-2">
              <div className="flex items-center gap-2 px-0.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium leading-tight text-ink">
                    {selectedVideo.attachment.name}
                  </span>
                  {selectedVideo.attachment.meta ? (
                    <span className="mt-0.5 block truncate text-[10px] leading-none text-ink-muted">
                      {selectedVideo.attachment.meta}
                    </span>
                  ) : null}
                </span>
                <DownloadButton entry={selectedVideo} />
                <button
                  type="button"
                  aria-label={t("people.filesCloseVideo")}
                  onClick={() => setSelectedVideoKey(null)}
                  className="focus-aura flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted outline-none transition-colors hover:bg-inset hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
              <SelectedVideoPlayer key={selectedVideo.key} entry={selectedVideo} />
            </div>
          )}
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {groups.video.map((entry) => (
              <VideoThumb
                key={entry.key}
                entry={entry}
                selected={entry.key === selectedVideo?.key}
                onToggle={() =>
                  setSelectedVideoKey((current) => (current === entry.key ? null : entry.key))
                }
              />
            ))}
          </div>
        </section>
      )}
      {groups.audio.length > 0 && (
        <section>
          <SectionHeading label={t("people.filesAudios")} />
          <ul className="mt-2 space-y-1.5">
            {groups.audio.map((entry) => (
              <li key={entry.key}>
                <AudioEntry entry={entry} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {groups.sticker.length > 0 && (
        <section>
          <SectionHeading label={t("people.filesStickers")} />
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {groups.sticker.map((entry) => (
              <StickerThumb key={entry.key} entry={entry} />
            ))}
          </div>
        </section>
      )}
      {groups.file.length > 0 && (
        <section>
          <SectionHeading label={t("people.filesFiles")} />
          <ul className="mt-2 space-y-1.5">
            {groups.file.map((entry) => (
              <li key={entry.key}>
                <AttachmentFileRow entry={entry} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {sentinelPossible && <div ref={sentinelRef} aria-hidden="true" className="h-px" />}
      {showOnlyLoadedWarning && (
        <p className="text-[10.5px] leading-snug text-ink-muted">{t("people.filesPartial")}</p>
      )}
    </div>
  );
}

function SectionHeading({ label }: { label: string }) {
  return <h3 className="text-[12px] font-semibold text-ink-secondary">{label}</h3>;
}

/** Indicador discreto enquanto o Files drena páginas antigas. */
function DrainProgress({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-[11px] leading-snug text-ink-muted">
      <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
      <span>{label}</span>
    </p>
  );
}

/** Tile de reserva (sem URL ou preview que falhou) na mesma caixa da miniatura. */
function MediaPlaceholderTile({ icon: Icon, name }: { icon: LucideIcon; name: string }) {
  const { t } = useI18n();
  return (
    <span
      role="img"
      aria-label={t("chat.imageAria", { name })}
      title={name}
      className="flex aspect-square flex-col items-center justify-center gap-1 rounded-[10px] bg-inset px-1.5 text-center"
    >
      <Icon className="size-4 text-ink-muted" aria-hidden />
      <span className="line-clamp-2 text-[9.5px] leading-tight text-ink-secondary">
        {t("people.filesPreviewUnavailable")}
      </span>
    </span>
  );
}

function SelectedVideoPlayer({ entry }: { entry: CollectedAttachment }) {
  const { t } = useI18n();
  const { attachment } = entry;
  const media = useResolvedMediaUrl(attachment.url, { sizeBytes: attachment.sizeBytes });
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const failed = resolvedUrl != null && failedUrl === resolvedUrl;

  if (!resolvedUrl || failed) {
    const canRetry = (failed || media.status === "failed") && attachment.url != null;
    return (
      <div className="mt-1.5 flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-[10px] bg-inset text-center text-[11px] text-ink-secondary">
        <Film
          className={cn(
            "size-5 text-ink-muted",
            !canRetry && media.status !== "too-large" && "animate-pulse",
          )}
          aria-hidden
        />
        {canRetry ? (
          <>
            <span>{t("people.filesPreviewUnavailable")}</span>
            <button
              type="button"
              className="focus-aura text-[11px] font-semibold underline"
              onClick={() => {
                setFailedUrl(null);
                media.retry();
              }}
            >
              {t("chat.tryAgain")}
            </button>
          </>
        ) : media.status === "too-large" ? (
          <span>{t("people.filesPreviewUnavailable")}</span>
        ) : null}
      </div>
    );
  }

  return (
    <video
      src={resolvedUrl}
      aria-label={attachment.name}
      controls
      autoPlay
      playsInline
      onError={() => setFailedUrl(resolvedUrl)}
      className="mt-1.5 aspect-video w-full rounded-[10px] bg-black"
    />
  );
}

function AttachmentThumb({
  entry,
  onOpen,
}: {
  entry: CollectedAttachment;
  onOpen: (image: LightboxImage) => void;
}) {
  const { t } = useI18n();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { ref: viewRef, inView } = useInView<HTMLButtonElement>();
  const { attachment } = entry;
  const rawUrl = attachment.url;
  const media = useResolvedMediaUrl(rawUrl, {
    sizeBytes: attachment.sizeBytes,
    enabled: inView,
  });
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const failed = resolvedUrl != null && failedUrl === resolvedUrl;

  if (!rawUrl || media.status === "too-large" || failed) {
    return <MediaPlaceholderTile icon={ImageIcon} name={attachment.name} />;
  }
  if (media.status === "failed") {
    return <MediaPlaceholderTile icon={ImageIcon} name={attachment.name} />;
  }

  return (
    <button
      ref={viewRef}
      type="button"
      aria-label={t("chat.openImageAria", { name: attachment.name })}
      title={attachment.name}
      onClick={() =>
        onOpen({
          url: resolvedUrl ?? rawUrl,
          name: attachment.name,
          meta: attachment.meta,
          sizeBytes: attachment.sizeBytes,
        })
      }
      className="focus-aura group relative block aspect-square overflow-hidden rounded-[10px] bg-inset outline-none"
    >
      {resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt=""
          loading="lazy"
          onError={() => setFailedUrl(resolvedUrl)}
          className="absolute inset-0 size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      ) : (
        <span
          className="absolute inset-0 flex animate-pulse items-center justify-center bg-inset"
          aria-hidden
        >
          <ImageIcon className="size-4 text-ink-muted" />
        </span>
      )}
    </button>
  );
}

function VideoThumb({
  entry,
  selected,
  onToggle,
}: {
  entry: CollectedAttachment;
  selected: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { ref: viewRef, inView } = useInView<HTMLButtonElement>();
  const { attachment } = entry;
  const rawUrl = attachment.url;
  const media = useResolvedMediaUrl(rawUrl, {
    sizeBytes: attachment.sizeBytes,
    enabled: inView,
  });
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const failed = resolvedUrl != null && failedUrl === resolvedUrl;

  if (!rawUrl || media.status === "too-large" || media.status === "failed" || failed) {
    return <MediaPlaceholderTile icon={Film} name={attachment.name} />;
  }

  return (
    <button
      ref={viewRef}
      type="button"
      aria-label={t("people.filesPlayVideoAria", { name: attachment.name })}
      title={attachment.name}
      aria-expanded={selected}
      onClick={onToggle}
      className={`focus-aura group relative block aspect-square overflow-hidden rounded-[10px] bg-black outline-none ${
        selected ? "ring-2 ring-berry" : ""
      }`}
    >
      {resolvedUrl ? (
        <video
          src={`${resolvedUrl}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          onError={() => setFailedUrl(resolvedUrl)}
          className="pointer-events-none absolute inset-0 size-full object-cover"
        />
      ) : (
        <span
          className="absolute inset-0 flex animate-pulse items-center justify-center bg-inset"
          aria-hidden
        >
          <Film className="size-4 text-ink-muted" />
        </span>
      )}
      <span
        className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/40"
        aria-hidden
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-black/50 text-white">
          <Play className="size-3.5 translate-x-[1px]" fill="currentColor" aria-hidden />
        </span>
      </span>
    </button>
  );
}

function StickerThumb({ entry }: { entry: CollectedAttachment }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const { ref: viewRef, inView } = useInView<HTMLSpanElement>();
  const { attachment } = entry;
  const rawUrl = attachment.url;
  const media = useResolvedMediaUrl(rawUrl, {
    sizeBytes: attachment.sizeBytes,
    enabled: inView,
  });
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const failed = resolvedUrl != null && failedUrl === resolvedUrl;
  const isVideo = !!attachment.mimeType?.startsWith("video/");

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(query.matches);
    const listener = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
  }, []);

  if (
    !rawUrl ||
    media.status === "too-large" ||
    media.status === "failed" ||
    failed
  ) {
    return <MediaPlaceholderTile icon={StickerIcon} name={attachment.name} />;
  }

  return (
    <span
      ref={viewRef}
      role="img"
      aria-label={attachment.name}
      title={attachment.name}
      className="relative block aspect-square overflow-hidden rounded-[10px] bg-inset"
    >
      {!resolvedUrl ? (
        <span
          className="absolute inset-0 flex animate-pulse items-center justify-center"
          aria-hidden
        >
          <StickerIcon className="size-4 text-ink-muted" />
        </span>
      ) : isVideo ? (
        <video
          src={resolvedUrl}
          aria-label={attachment.name}
          muted
          loop
          playsInline
          autoPlay={!reducedMotion}
          preload={reducedMotion ? "metadata" : "auto"}
          onError={() => setFailedUrl(resolvedUrl)}
          className="absolute inset-0 size-full object-contain"
        />
      ) : (
        <img
          src={resolvedUrl}
          alt={attachment.name}
          loading="lazy"
          draggable={false}
          onError={() => setFailedUrl(resolvedUrl)}
          className="absolute inset-0 size-full object-contain"
        />
      )}
    </span>
  );
}

/** Áudio: nota de voz com o player da bolha (waveform); áudio genérico com o
 *  player nativo. Sem URL fica a linha informativa, sem download falso. */
function AudioEntry({ entry }: { entry: CollectedAttachment }) {
  const { attachment } = entry;
  const url = attachment.url;
  const isVoice = attachment.kind === "voice";
  const Icon = isVoice ? Mic : Music;

  return (
    <div className="w-full rounded-[10px] bg-inset/60 px-2.5 py-2">
      <div className="flex items-center gap-2.5">
        <Icon className="size-3.5 shrink-0 text-ink-secondary" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium leading-tight text-ink">
            {attachment.name}
          </span>
          {attachment.meta ? (
            <span className="mt-0.5 block truncate text-[10px] leading-none text-ink-muted">
              {attachment.meta}
            </span>
          ) : null}
        </span>
      </div>
      {url && isVoice && (
        <div className="mt-1.5">
          <VoiceNotePlayer
            compact
            url={url}
            waveform={attachment.waveform}
            durationMs={attachment.durationMs}
            mimeType={attachment.mimeType}
            sizeBytes={attachment.sizeBytes}
          />
        </div>
      )}
      {url && !isVoice && (
        <AudioFilePlayer
          url={url}
          name={attachment.name}
          sizeBytes={attachment.sizeBytes}
        />
      )}
    </div>
  );
}

/** Player nativo para áudio genérico: resolve a URL lazy (sbmedia://) só
 *  quando o cartão fica visível; sem URL resolvida mostra um chip honesto. */
function AudioFilePlayer({
  url,
  name,
  sizeBytes,
}: {
  url: string;
  name: string;
  sizeBytes?: number;
}) {
  const { t } = useI18n();
  const { ref: viewRef, inView } = useInView<HTMLSpanElement>();
  const media = useResolvedMediaUrl(url, { sizeBytes, enabled: inView });
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const failed = resolvedUrl != null && failedUrl === resolvedUrl;

  if (!resolvedUrl || failed) {
    const waiting = media.status === "loading" || media.status === "idle";
    const canRetry = (failed || media.status === "failed") && !waiting;
    return (
      <span ref={viewRef} className="mt-1.5 block">
        <span
          className={cn(
            "flex items-center gap-2 rounded-lg bg-inset px-2.5 py-1.5 text-[11.5px] text-ink-secondary",
            waiting && "animate-pulse",
          )}
        >
          <Music className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
          {canRetry ? (
            <button
              type="button"
              className="focus-aura shrink-0 text-[11px] font-semibold underline"
              onClick={() => {
                setFailedUrl(null);
                media.retry();
              }}
            >
              {t("chat.tryAgain")}
            </button>
          ) : media.status === "too-large" ? (
            <span className="shrink-0 text-[10.5px] opacity-70">
              {t("people.filesPreviewUnavailable")}
            </span>
          ) : null}
        </span>
      </span>
    );
  }

  return (
    <span ref={viewRef} className="mt-1.5 block">
      <audio
        src={resolvedUrl}
        aria-label={name}
        controls
        preload="metadata"
        onError={() => setFailedUrl(resolvedUrl)}
        className="w-full"
      />
    </span>
  );
}

type TranslateFn = ReturnType<typeof useI18n>["t"];

async function downloadAttachment(entry: CollectedAttachment, t: TranslateFn) {
  const { attachment } = entry;
  const rawUrl = attachment.url;
  if (!rawUrl) return;
  try {
    const url = isMediaProxyUrl(rawUrl) ? await resolveMediaProxyUrl(rawUrl) : rawUrl;
    if (!url) throw new Error("media unavailable");
    const savedPath = await saveAttachmentFromUrl(url, attachment.name);
    if (savedPath) {
      toast(t("chat.download"), { description: t("chat.downloadSavedDesc", { path: savedPath }) });
    }
  } catch {
    toast(t("chat.download"), { description: t("chat.downloadErrorDesc") });
  }
}

function DownloadButton({ entry }: { entry: CollectedAttachment }) {
  const { t } = useI18n();
  const { attachment } = entry;
  if (!attachment.url) return null;
  return (
    <button
      type="button"
      aria-label={t("chat.downloadAria", { name: attachment.name })}
      onClick={() => void downloadAttachment(entry, t)}
      className="focus-aura flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted outline-none transition-colors hover:bg-inset hover:text-ink"
    >
      <Download className="size-3.5" aria-hidden />
    </button>
  );
}

function AttachmentFileRow({ entry }: { entry: CollectedAttachment }) {
  const { t } = useI18n();
  const { attachment } = entry;
  const url = attachment.url;
  const content = (
    <>
      <FileText className="size-3.5 shrink-0 text-ink-secondary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium leading-tight text-ink">
          {attachment.name}
        </span>
        {attachment.meta ? (
          <span className="mt-0.5 block truncate text-[10px] leading-none text-ink-muted">
            {attachment.meta}
          </span>
        ) : null}
      </span>
      {url ? (
        <Download
          className="size-3.5 shrink-0 text-ink-muted transition-colors group-hover:text-ink"
          aria-hidden
        />
      ) : null}
    </>
  );

  if (!url) {
    // Sem URL (bytes não disponíveis): linha informativa, sem botão falso.
    return (
      <div className="flex w-full items-center gap-2.5 rounded-[10px] bg-inset/60 px-2.5 py-2">
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-label={t("chat.downloadAria", { name: attachment.name })}
      onClick={() => void downloadAttachment(entry, t)}
      className="focus-aura group flex w-full items-center gap-2.5 rounded-[10px] bg-inset/60 px-2.5 py-2 text-left transition-colors hover:bg-inset"
    >
      {content}
    </button>
  );
}
