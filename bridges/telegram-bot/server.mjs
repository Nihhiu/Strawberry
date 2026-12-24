// Strawberry — Telegram Bridge (Bot API oficial)
//
// Corre com:  TELEGRAM_BOT_TOKEN=<token do @BotFather> node bridges/telegram-bot/server.mjs
// Porta 8788. Na app: Extensões → "Telegram (bot)" → Ligar.
//
// NOTA HONESTA: a Bot API é oficial, mas fala como BOT, não como a tua
// conta pessoal. As conversas são chats onde o bot está (tu falas com o
// bot, ou o bot está num grupo contigo). Telegram pessoal (MTProto)
// exigiria uma sessão de utilizador — fica para uma fase posterior.
//
// Variáveis:
//   TELEGRAM_BOT_TOKEN  (obrigatório) token dado pelo @BotFather
//   PORT                (default 8788)
//   TELEGRAM_API_BASE   (default https://api.telegram.org) — testes locais

import { BridgeError, createBridgeServer } from "../common/bridge-server.mjs";
import { buildConversation, buildMessage, formatAttachmentMeta } from "../common/normalize.mjs";

const PROVIDER_ID = "com.strawberry.telegram";
const PORT = process.env.PORT ? Number(process.env.PORT) : 8788;
const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const API_BASE = (process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/$/, "");
const CAPABILITIES = ["sendText", "media", "reactions", "reply", "edit", "delete", "groups"];

if (!TOKEN) {
  console.error(
    "Em falta TELEGRAM_BOT_TOKEN. Cria um bot com o @BotFather no Telegram e exporta o token.",
  );
  process.exit(1);
}

async function bot(method, body = {}) {
  const res = await fetch(`${API_BASE}/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new BridgeError(
      `Telegram ${method} falhou: ${data.description ?? res.status}`,
      res.status === 404 ? 404 : 502,
    );
  }
  return data.result;
}

/** Upload de ficheiro (Bot API multipart/form-data): foto/áudio/voz/vídeo/documento. */
async function botForm(method, fields, file) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) form.append(k, String(v));
  }
  form.append(
    file.field,
    new Blob([file.buffer], { type: file.contentType ?? "application/octet-stream" }),
    file.filename,
  );
  const res = await fetch(`${API_BASE}/bot${TOKEN}/${method}`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new BridgeError(
      `Telegram ${method} falhou: ${data.description ?? res.status}`,
      res.status === 404 ? 404 : 502,
    );
  }
  return data.result;
}

// Estado em memória: chats conhecidos + últimas mensagens por chat.
const chats = new Map(); // chatId(string) -> {conv fields}
const messagesByChat = new Map(); // chatId -> Message[]
const messageIndex = new Map(); // messageId normalizado -> {chatId, telegramMessageId}

function fullConvId(chatId) {
  return `${PROVIDER_ID}:${chatId}`;
}

function remember(chat, preview, ts) {
  const chatId = String(chat.id);
  const kind = chat.type === "group" || chat.type === "supergroup" || chat.type === "channel" ? "group" : "dm";
  const title =
    chat.title ??
    [chat.first_name, chat.last_name].filter(Boolean).join(" ") ??
    chat.username ??
    `Chat ${chatId}`;
  const prev = chats.get(chatId);
  chats.set(chatId, {
    externalId: chatId,
    title: title || `Chat ${chatId}`,
    subtitle: chat.username ? `@${chat.username}` : "Telegram",
    kind,
    online: false,
    ts: ts ?? prev?.ts ?? Date.now(),
    preview: preview ?? prev?.preview ?? "",
    unread: prev?.unread ?? 0,
  });
}

function authorName(from) {
  if (!from) return "Telegram";
  return [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "Telegram";
}

function attachmentOf(message) {
  // kind/mimeType/durationMs estruturados (Bridge v1.2): a app renderiza
  // player para audio/voice em vez de chip genérico.
  const att = (name, mimeType, extra = {}) => ({
    name,
    meta: formatAttachmentMeta(mimeType, undefined),
    mimeType,
    ...extra,
  });
  if (message.document)
    return att(message.document.file_name ?? "documento", message.document.mime_type ?? "application/octet-stream", {
      kind: message.document.mime_type?.startsWith("audio/") ? "audio" : "file",
    });
  if (message.photo?.length) return att("Foto", "image/jpeg", { kind: "image" });
  if (message.video) return att(message.video.file_name ?? "vídeo", "video/mp4");
  if (message.voice)
    return att("Mensagem de voz", message.voice.mime_type ?? "audio/ogg", {
      kind: "voice",
      ...(message.voice.duration != null ? { durationMs: message.voice.duration * 1000 } : {}),
    });
  if (message.audio)
    return att(message.audio.title ?? message.audio.file_name ?? "áudio", message.audio.mime_type ?? "audio/mpeg", {
      kind: "audio",
      ...(message.audio.duration != null ? { durationMs: message.audio.duration * 1000 } : {}),
    });
  return undefined;
}

function normalizeTelegramMessage(chatId, message, side, author) {
  const ts = (message.date ?? Math.floor(Date.now() / 1000)) * 1000;
  const attachment = attachmentOf(message);
  const normalized = buildMessage({
    id: `${chatId}:${message.message_id}`,
    conversationId: fullConvId(chatId),
    side,
    authorName: author,
    text: message.text ?? message.caption ?? (attachment ? `[${attachment.name}]` : ""),
    ts,
    platformName: "Telegram",
    edited: Boolean(message.edit_date),
    replyTo: message.reply_to_message
      ? {
          id: `${chatId}:${message.reply_to_message.message_id}`,
          author: authorName(message.reply_to_message.from),
          text: message.reply_to_message.text ?? message.reply_to_message.caption ?? "",
        }
      : undefined,
    attachments: attachment ? [attachment] : undefined,
  });
  messageIndex.set(normalized.id, { chatId, telegramMessageId: message.message_id });
  return normalized;
}

function pushMessage(chatId, normalized, { broadcastEvent = null } = {}) {
  const list = messagesByChat.get(chatId) ?? [];
  const existing = list.findIndex((m) => m.id === normalized.id);
  if (existing >= 0) list[existing] = normalized;
  else list.push(normalized);
  messagesByChat.set(chatId, list.slice(-100));
  const chat = chats.get(chatId);
  if (chat) {
    chat.ts = Date.now();
    chat.preview = normalized.text;
    if (normalized.side === "in") chat.unread += 1;
  }
  if (broadcastEvent) bridge.broadcast(broadcastEvent);
  return normalized;
}

async function pollOnce(offset) {
  const updates = await bot("getUpdates", {
    offset,
    timeout: 25,
    allowed_updates: ["message", "edited_message"],
  });
  let nextOffset = offset;
  for (const update of updates) {
    nextOffset = Math.max(nextOffset, update.update_id + 1);
    const isEdit = Boolean(update.edited_message);
    const tmessage = update.message ?? update.edited_message;
    if (!tmessage?.chat) continue;
    const chatId = String(tmessage.chat.id);
    remember(tmessage.chat, undefined, tmessage.date * 1000);
    const normalized = normalizeTelegramMessage(chatId, tmessage, "in", authorName(tmessage.from));
    pushMessage(chatId, normalized, {
      broadcastEvent: isEdit
        ? { type: "message.updated", conversationId: chatId, message: normalized }
        : { type: "message.created", conversationId: chatId, message: normalized },
    });
  }
  return nextOffset;
}

async function pollLoop() {
  let offset = 0;
  for (;;) {
    try {
      offset = await pollOnce(offset);
    } catch (err) {
      console.error("[telegram] getUpdates falhou, a tentar outra vez em 3s:", err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

function findReplyMessageId(chatId, replyTo) {
  if (!replyTo) return undefined;
  // Bridge v1.2: id direto primeiro (sem ambiguidade de textos duplicados);
  // fallback author/text para mensagens de bridges/clientes antigos.
  if (replyTo.id) {
    const byId = messageIndex.get(String(replyTo.id));
    if (byId) return byId.telegramMessageId;
  }
  const list = messagesByChat.get(chatId) ?? [];
  const found = [...list].reverse().find((m) => m.text === replyTo.text && m.authorName === replyTo.author);
  return found ? messageIndex.get(found.id)?.telegramMessageId : undefined;
}

const bridge = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  onListen: (p) => console.log(`Strawberry Telegram Bridge em http://127.0.0.1:${p}`),
  handlers: {
    async conversations() {
      // Primeira sync: long-poll curto para popular chats já conhecidos.
      if (chats.size === 0) {
        try {
          await Promise.race([pollOnce(0), new Promise((r) => setTimeout(r, 1500))]);
        } catch {
          /* getUpdates continua em background */
        }
      }
      return [...chats.values()].map((c) =>
        buildConversation({
          providerId: PROVIDER_ID,
          externalId: c.externalId,
          platformId: "telegram",
          platformName: "Telegram",
          title: c.title,
          subtitle: c.subtitle,
          kind: c.kind,
          online: c.online,
          unread: 0, // a app limpa ao selecionar; contagem exata exigiria estado de leitura do bot
          ts: c.ts,
          preview: c.preview,
          encryptionNote: "Via Telegram Bot API",
        }),
      );
    },
    async messages(externalId) {
      return messagesByChat.get(externalId) ?? [];
    },
    async send(body) {
      const chatId = String(body.conversationId ?? "");
      const text = String(body.text ?? "").trim();
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];
      if (!text && attachments.length === 0) throw new BridgeError("Texto vazio.", 400);
      const replyId = findReplyMessageId(chatId, body.replyTo);
      const replyParams = replyId ? JSON.stringify({ message_id: replyId }) : undefined;

      let sent;
      if (attachments.length > 0) {
        // Bridge v1.2: envio de media via multipart. Cada anexo é uma
        // mensagem própria na Bot API; a legenda (text) vai só no primeiro.
        for (const [i, att] of attachments.entries()) {
          if (!att.dataBase64) {
            throw new BridgeError(
              `Anexo "${att.name ?? "sem nome"}" sem bytes (dataBase64) — envio de media não suportado para este anexo.`,
              501,
            );
          }
          const buffer = Buffer.from(att.dataBase64, "base64");
          const mime = String(att.mimeType ?? "");
          const kind = String(att.kind ?? "");
          const caption = i === 0 && text ? text : undefined;
          const base = {
            chat_id: Number(chatId),
            ...(caption ? { caption } : {}),
            ...(i === 0 && replyParams ? { reply_parameters: replyParams } : {}),
          };
          const file = {
            buffer,
            filename: String(att.name ?? "ficheiro"),
            contentType: mime || undefined,
          };
          if (kind === "image" || mime.startsWith("image/")) {
            sent = await botForm("sendPhoto", base, { ...file, field: "photo" });
          } else if (kind === "voice") {
            sent = await botForm(
              "sendVoice",
              { ...base, ...(att.durationMs ? { duration: Math.round(att.durationMs / 1000) } : {}) },
              { ...file, field: "voice" },
            );
          } else if (kind === "audio" || mime.startsWith("audio/")) {
            sent = await botForm(
              "sendAudio",
              { ...base, ...(att.durationMs ? { duration: Math.round(att.durationMs / 1000) } : {}) },
              { ...file, field: "audio" },
            );
          } else if (mime.startsWith("video/")) {
            sent = await botForm("sendVideo", base, { ...file, field: "video" });
          } else {
            sent = await botForm("sendDocument", base, { ...file, field: "document" });
          }
          const normalized = normalizeTelegramMessage(chatId, sent, "out", "Marina Silva");
          pushMessage(chatId, normalized);
        }
      } else {
        sent = await bot("sendMessage", {
          chat_id: Number(chatId),
          text,
          ...(replyId ? { reply_parameters: { message_id: replyId } } : {}),
        });
      }
      remember({ id: Number(chatId), type: "private" }, text || sent.caption || "[media]", Date.now());
      const normalized = normalizeTelegramMessage(chatId, sent, "out", "Marina Silva");
      pushMessage(chatId, normalized);
      // Mantém título real se remember() pisou com fallback.
      const known = chats.get(chatId);
      if (known && known.title.startsWith("Chat ")) known.title = `Chat ${chatId}`;
      return normalized;
    },
    async edit(body) {
      const ref = messageIndex.get(String(body.messageId));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      await bot("editMessageText", {
        chat_id: Number(ref.chatId),
        message_id: ref.telegramMessageId,
        text: String(body.text ?? ""),
      });
    },
    async delete(body) {
      const ref = messageIndex.get(String(body.messageId));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      await bot("deleteMessage", {
        chat_id: Number(ref.chatId),
        message_id: ref.telegramMessageId,
      });
    },
    async react(body) {
      const ref = messageIndex.get(String(body.messageId));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      await bot("setMessageReaction", {
        chat_id: Number(ref.chatId),
        message_id: ref.telegramMessageId,
        reaction: body.reaction ? [{ type: "emoji", emoji: String(body.reaction) }] : [],
      });
    },
  },
});

await bridge.listen();
void pollLoop();
