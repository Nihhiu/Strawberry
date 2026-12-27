import { useMemo, useState } from "react";
import { Download, FileText, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../../lib/i18n";
import {
  collectAttachments,
  isImageAttachment,
  type CollectedAttachment,
} from "../../../lib/people";
import type { Message } from "../../../lib/providers/types";
import type { LightboxImage } from "../chat/BubbleImage";

/**
 * Separador «Ficheiros» do painel de detalhes: anexos das mensagens guardadas
 * de TODAS as conversas ligadas (ou só da conversa ativa, quando não há
 * pessoa), mais recentes primeiro. Imagens com URL em grelha de miniaturas
 * (abrem o lightbox existente); os restantes anexos em linhas de ficheiro
 * (descarregam quando têm URL). Sem contagens; quando alguma conversa ainda
 * não tem mensagens carregadas, o rodapé di-lo.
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

  if (entries.length === 0) {
    return (
      <div className="rounded-[14px] border border-dashed border-line px-3 py-6 text-center">
        <p className="text-[12px] leading-snug text-ink-muted">{t("people.filesEmpty")}</p>
      </div>
    );
  }

  const withUrl = (entry: CollectedAttachment) => !!entry.attachment.url;
  const images = entries.filter((e) => isImageAttachment(e.attachment) && withUrl(e));
  const files = entries.filter((e) => !(isImageAttachment(e.attachment) && withUrl(e)));
  const partial = conversationIds.some((id) => !(messagesByConversation[id]?.length));

  return (
    <div className="space-y-4">
      {images.length > 0 && (
        <section>
          <h3 className="text-[12px] font-semibold text-ink-secondary">{t("people.filesImages")}</h3>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {images.map((entry) => (
              <AttachmentThumb key={entry.key} entry={entry} onOpen={onOpenImage} />
            ))}
          </div>
        </section>
      )}
      {files.length > 0 && (
        <section>
          <h3 className="text-[12px] font-semibold text-ink-secondary">{t("people.filesFiles")}</h3>
          <ul className="mt-2 space-y-1.5">
            {files.map((entry) => (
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

function AttachmentThumb({
  entry,
  onOpen,
}: {
  entry: CollectedAttachment;
  onOpen: (image: LightboxImage) => void;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const { attachment } = entry;
  const url = attachment.url ?? "";

  if (failed) {
    return (
      <span
        role="img"
        aria-label={t("chat.imageAria", { name: attachment.name })}
        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-[10px] bg-inset px-1.5 text-center"
      >
        <ImageIcon className="size-4 text-ink-muted" aria-hidden />
        <span className="line-clamp-2 text-[9.5px] leading-tight text-ink-secondary">
          {t("people.filesImageBroken")}
        </span>
      </span>
    );
  }

  return (
    <button
      type="button"
      aria-label={t("chat.openImageAria", { name: attachment.name })}
      onClick={() => onOpen({ url, name: attachment.name, meta: attachment.meta })}
      className="focus-aura group relative block aspect-square overflow-hidden rounded-[10px] bg-inset outline-none"
    >
      <img
        src={url}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="absolute inset-0 size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
      />
    </button>
  );
}

/** Descarrega um anexo remoto (blob + link local; `download` cross-origin é ignorado). */
async function downloadRemoteFile(url: string, name: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return true;
  } catch {
    return false;
  }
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
      onClick={async () => {
        const ok = await downloadRemoteFile(url, attachment.name);
        if (!ok) toast(t("chat.download"), { description: t("chat.downloadErrorDesc") });
      }}
      className="focus-aura group flex w-full items-center gap-2.5 rounded-[10px] bg-inset/60 px-2.5 py-2 text-left transition-colors hover:bg-inset"
    >
      {content}
    </button>
  );
}
