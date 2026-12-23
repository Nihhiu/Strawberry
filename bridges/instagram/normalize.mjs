// Strawberry — normalização Instagram DM (direct_v2) -> contrato Bridge v1.
// Funções PURAS sobre o JSON da API web do Instagram; o cliente de rede vive
// isolado no server.mjs para poder trocar de endpoint sem tocar aqui.
import { buildConversation, buildMessage, formatAttachmentMeta } from "../common/normalize.mjs";

export const PROVIDER_ID = "com.strawberry.instagram";
export const PLATFORM_NAME = "Instagram";
export const CAPABILITIES = ["sendText"];

/** O Instagram usa timestamps em microssegundos (string) nestas respostas. */
export function tsMs(value, fallback = Date.now()) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n > 1e11 ? Math.round(n / 1000) : Math.round(n);
}

export function threadTitle(thread) {
  const user = thread?.users?.[0];
  return user?.full_name ?? user?.username ?? "Instagram";
}

/** thread direct_v2 -> dados de conversa (sem montar o objeto final). */
export function normalizeThread(thread, { providerId = PROVIDER_ID } = {}) {
  const externalId = String(thread?.thread_id ?? thread?.id ?? "");
  if (!externalId) return null;
  const last = thread?.last_permanent_item ?? null;
  return {
    externalId,
    title: threadTitle(thread),
    unread: Number(thread?.unseen_count ?? (thread?.read_state === 0 ? 1 : 0)) || 0,
    ts: tsMs(last?.timestamp, Date.now()),
    preview: last?.text ?? (last ? "[anexo]" : ""),
    conversation: buildConversation({
      providerId,
      externalId,
      platformId: "instagram",
      platformName: PLATFORM_NAME,
      title: threadTitle(thread),
      ts: tsMs(last?.timestamp, Date.now()),
      preview: last?.text ?? (last ? "[anexo]" : ""),
      unread: Number(thread?.unseen_count ?? (thread?.read_state === 0 ? 1 : 0)) || 0,
    }),
  };
}

/** item direct_v2 -> Message normalizada (ou null se for item não-mensagem). */
export function normalizeItem(item, { threadId, myUserId, title }) {
  if (!item?.id) return null;
  const fromMe = myUserId != null && String(item.user_id) === String(myUserId);
  const ts = tsMs(item.timestamp);
  const kind = item.media?.media_type != null ? "image/jpeg" : item.video_urls ? "video/mp4" : null;
  const attachment = kind
    ? { name: "Foto do Instagram", meta: formatAttachmentMeta(kind) }
    : item.media_share
      ? { name: "Publicação partilhada", meta: formatAttachmentMeta("image/jpeg") }
      : null;
  const text = item.text ?? (attachment ? `[${attachment.name}]` : null);
  if (text == null) return null;
  return buildMessage({
    id: `${threadId}:${item.id}`,
    conversationId: `${PROVIDER_ID}:${threadId}`,
    side: fromMe ? "out" : "in",
    authorName: fromMe ? "Marina Silva" : title,
    text,
    ts,
    platformName: PLATFORM_NAME,
    status: fromMe ? "delivered" : "received",
    attachments: attachment ? [attachment] : undefined,
  });
}
