import { useEffect, useMemo, useState } from "react";
import {
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Mic,
  Music,
  Play,
  Sticker as StickerIcon,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { isMediaProxyUrl, resolveMediaProxyUrl } from "../../../lib/media/attachmentMedia";
import { useInView } from "../../../lib/media/useInView";
import { useResolvedMediaUrl } from "../../../lib/media/useResolvedMediaUrl";
import {
  collectAttachments,
  groupAttachmentsByCategory,
  type CollectedAttachment,
} from "../../../lib/people";
import type { Message } from "../../../lib/providers/types";
import { saveAttachmentFromUrl } from "../../../lib/saveAttachment";
import { VoiceNotePlayer } from "./VoiceNotePlayer";
import type { LightboxImage } from "../chat/BubbleImage";

/**
 * Separador «Ficheiros» do painel de detalhes: anexos das mensagens guardadas
 * de TODAS as conversas ligadas (ou só da conversa ativa, quando não há
 * pessoa), mais recentes primeiro, separados por categoria (`kind`/`mimeType`,
 * ver `attachmentCategory` em people.ts): Imagens e Stickers em grelha de
 * miniaturas (imagens abrem o lightbox), Vídeos em grelha (clique expande o
 * player), Áudios com player inline (nota de voz com waveform) e os restantes
 * documentos em linhas de ficheiro (descarregam quando têm URL). Sem URL, o
 * anexo fica na sua categoria com tile de pré-visualização indisponível —
 * nunca cai em «Ficheiros». Sem contagens; quando alguma conversa ainda não
 * tem mensagens carregadas, o rodapé di-lo.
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
  const entries = useMemo(
    () => collectAttachments(messagesByConversation, conversationIds),
    [messagesByConversation, conversationIds],
  );
  const [selectedVideoKey, setSelectedVideoKey] = useState<string | null>(null);

  if (entries.length === 0) {
    return (
      <div className="rounded-[14px] border border-dashed border-line px-3 py-6 text-center">
        <p className="text-[12px] leading-snug text-ink-muted">{t("people.filesEmpty")}</p>
      </div>
    );
  }

  const groups = groupAttachmentsByCategory(entries);
  const selectedVideo =
    groups.video.find((e) => e.key === selectedVideoKey && e.attachment.url) ?? null;
  const partial = conversationIds.some((id) => !(messagesByConversation[id]?.length));

  return (
    <div className="space-y-4">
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
      {partial && (
        <p className="text-[10.5px] leading-snug text-ink-muted">{t("people.filesPartial")}</p>
      )}
    </div>
  );
}

function SectionHeading({ label }: { label: string }) {
  return <h3 className="text-[12px] font-semibold text-ink-secondary">{label}</h3>;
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
