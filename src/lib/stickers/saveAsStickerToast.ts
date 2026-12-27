import { toast } from "sonner";
import type { AttachmentRef } from "../providers/types";
import type { TranslationKey } from "../i18n";
import { isMediaProxyUrl, resolveMediaProxyUrl } from "../media/attachmentMedia";
import { StickerError } from "./normalizeSticker";
import { useStickerLibrary } from "./stickerLibrary";

type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export function stickerErrorDescription(error: unknown, t: Translate): string {
  if (error instanceof StickerError) {
    switch (error.code) {
      case "unsupported-format":
        return t("chat.stickerUnsupported");
      case "too-large-source":
      case "too-large-dimensions":
      case "too-large-file":
        return t("chat.stickerTooLarge");
      case "too-long":
        return t("chat.stickerTooLong");
      default:
        return t("chat.stickerUnreadable");
    }
  }
  return t("chat.stickerUnreadable");
}

/**
 * Guarda o anexo (imagem/vídeo com URL) como sticker da biblioteca, com o
 * toast da plataforma. Devolve true quando ficou guardado (novo ou duplicado).
 */
export async function saveAttachmentAsSticker(
  attachment: Pick<AttachmentRef, "url" | "name" | "mimeType">,
  t: Translate,
): Promise<boolean> {
  if (!attachment.url) return false;
  try {
    // Anexos de bridges stdio chegam com `sbmedia://` lazy: resolver antes de
    // buscar os bytes para o sticker (nunca fetch direto do proxy).
    const url = isMediaProxyUrl(attachment.url)
      ? await resolveMediaProxyUrl(attachment.url)
      : attachment.url;
    if (!url) {
      toast(t("chat.stickerSaveError"), { description: t("chat.stickerUnreadable") });
      return false;
    }
    const { created } = await useStickerLibrary.getState().saveFromUrl(url, {
      name: attachment.name,
      mimeType: attachment.mimeType,
    });
    if (created) {
      toast(t("chat.stickerSaved"), { description: t("chat.stickerSavedDesc") });
    } else {
      toast(t("chat.stickerAlreadySaved"));
    }
    return true;
  } catch (error) {
    toast(t("chat.stickerSaveError"), { description: stickerErrorDescription(error, t) });
    return false;
  }
}
