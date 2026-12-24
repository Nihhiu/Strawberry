// Strawberry — normalização Baileys (WhatsApp) -> contrato Bridge v1.
// Funções PURAS (sem rede), testadas em test.mjs com fixtures de mensagens
// com a forma proto do Baileys (key/pushName/message/messageTimestamp).
import { buildMessage, formatAttachmentMeta } from "../common/normalize.mjs";

export const PROVIDER_ID = "com.strawberry.whatsapp";
export const PLATFORM_NAME = "WhatsApp";
export const CAPABILITIES = [
  "sendText",
  "media",
  "reactions",
  "reply",
  "edit",
  "delete",
  "typing",
  "readReceipts",
  "groups",
];

export function isGroupJid(jid = "") {
  return String(jid).endsWith("@g.us");
}

export function userPart(jid = "") {
  return String(jid).split("@")[0].split(":")[0];
}

/** Título inicial enquanto o nome real não chega via chats.upsert. */
export function fallbackTitle(jid) {
  if (isGroupJid(jid)) return "Grupo WhatsApp";
  const user = userPart(jid);
  if (jid.endsWith("@lid")) return "Contacto WhatsApp";
  return user ? `+${user}` : "WhatsApp";
}

const MEDIA_KEYS = [
  ["imageMessage", "image"],
  ["videoMessage", "video"],
  ["audioMessage", "audio"],
  ["documentMessage", "document"],
  ["stickerMessage", "sticker"],
];

export function attachmentOf(message = {}) {
  for (const [key, kind] of MEDIA_KEYS) {
    const media = message[key];
    if (!media) continue;
    const contentType = media.mimetype ?? `application/${kind}`;
    // Estruturados (v1.2): nota de voz = audioMessage com ptt=true.
    const attachKind =
      kind === "image"
        ? "image"
        : kind === "audio"
          ? media.ptt
            ? "voice"
            : "audio"
          : "file";
    return {
      name: media.fileName ?? `${kind} WhatsApp`,
      meta: formatAttachmentMeta(contentType, media.fileLength),
      kind: attachKind,
      mimeType: contentType,
      ...(media.fileLength != null ? { sizeBytes: Number(media.fileLength) } : {}),
      ...(media.seconds != null ? { durationMs: Number(media.seconds) * 1000 } : {}),
    };
  }
  return null;
}

/**
 * Extrai texto/quote de um proto message do Baileys.
 * Devolve null para mensagens de protocolo puras (edit/reaction têm
 * tratamento próprio) e para status broadcast.
 */
export function extractContent(message = {}) {
  if (message.protocolMessage) {
    // Edição: o texto novo vive dentro da mensagem editada.
    const edited = message.protocolMessage.editedMessage;
    if (edited) {
      const inner = extractContent(edited);
      return inner ? { ...inner, editedOfId: message.protocolMessage.key?.id ?? null } : null;
    }
    return null; // revoke/tipo outros: sem texto para mostrar
  }
  if (message.reactionMessage) return null;

  const extended = message.extendedTextMessage;
  let text = message.conversation ?? extended?.text ?? "";
  const attachment = attachmentOf(message);
  if (!text && attachment) {
    const media =
      message.imageMessage ?? message.videoMessage ?? message.documentMessage ?? {};
    text = media.caption ?? `[${attachment.name}]`;
  }
  if (!text) return null;

  const quotedId = extended?.contextInfo?.stanzaId ?? null;
  return { text, attachment, quotedId };
}

export function reactionOf(raw) {
  const reaction = raw?.message?.reactionMessage;
  const emoji = reaction?.reaction?.text ?? reaction?.text;
  if (!emoji) return null;
  return {
    targetId: reaction.key?.id ?? null,
    emoji,
    sender: raw.pushName ?? userPart(raw.key?.participant ?? raw.key?.remoteJid),
  };
}

/** Baileys message status: 0 error,1 pending,2 sent,3 delivered,4 read,5 played. */
export function mapStatus(status) {
  switch (status) {
    case 4:
    case 5:
      return "read";
    case 3:
      return "delivered";
    case 2:
      return "sent";
    case 1:
      return "sending";
    default:
      return "failed";
  }
}

/**
 * Normaliza uma mensagem upsert do Baileys.
 * Devolve { externalId, message, waKey, replyWaId } ou null se não mostrar.
 */
export function normalizeBaileysMessage(raw, { myJid = "", chatTitle = "" } = {}) {
  const key = raw?.key ?? {};
  const remoteJid = key.remoteJid ?? "";
  if (!remoteJid || remoteJid === "status@broadcast") return null;

  const content = extractContent(raw.message ?? {});
  if (!content) return null;

  const ts =
    (typeof raw.messageTimestamp === "number"
      ? raw.messageTimestamp * 1000
      : raw.messageTimestamp?.toNumber?.() * 1000) || Date.now();
  const fromMe = !!key.fromMe;
  // Saída confirmada pelo próprio WhatsApp: somos nós (Marina Silva da demo).
  const me = myJid ? userPart(myJid) === userPart(key.participant ?? remoteJid) : fromMe;
  const authorName = fromMe
    ? "Marina Silva"
    : (raw.pushName ?? fallbackTitle(key.participant ?? remoteJid));
  void me;

  const message = buildMessage({
    id: `${remoteJid}:${key.id}`,
    conversationId: `${PROVIDER_ID}:${remoteJid}`,
    side: fromMe ? "out" : "in",
    authorName,
    text: content.text,
    ts,
    platformName: PLATFORM_NAME,
    edited: Boolean(content.editedOfId),
    attachments: content.attachment ? [content.attachment] : undefined,
  });

  return {
    externalId: remoteJid,
    message,
    raw,
    waKey: {
      remoteJid,
      id: key.id,
      fromMe,
      ...(key.participant ? { participant: key.participant } : {}),
    },
    replyWaId: content.quotedId ?? null,
    ...(content.editedOfId ? { editedOfId: `${remoteJid}:${content.editedOfId}` } : {}),
  };
}
