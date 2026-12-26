// Strawberry — Bridge WhatsApp (Baileys), porta 8791, Bridge v1.1.
//
// Age como UMA conta WhatsApp (o número do utilizador) via protocolo
// WhatsApp Web multi-dispositivo — o mesmo princípio do whatsmeow do Beeper,
// aqui através do Baileys (Node) para uniformidade com as outras bridges.
// A sessão fica em ./session (NUNCA commitar; ver .gitignore) e o login é por
// QR na app. Se isto deixar de funcionar, remove a extensão na app — o núcleo
// não depende dela.
//
// Arranque:  npm install && npm start
// Teste offline (sem ligar ao WhatsApp):  STRAWBERRY_OFFLINE=1 npm start
import { rm } from "node:fs/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BridgeError, createBridgeServer } from "../common/bridge-server.mjs";
import { buildConversation } from "../common/normalize.mjs";
import {
  CAPABILITIES,
  PLATFORM_NAME,
  PROVIDER_ID,
  fallbackTitle,
  isGroupJid,
  mapStatus,
  normalizeBaileysMessage,
  reactionOf,
} from "./normalize.mjs";

const PORT = Number(process.env.PORT ?? 8791);
const OFFLINE = process.env.STRAWBERRY_OFFLINE === "1";
const SESSION_DIR =
  process.env.STRAWBERRY_SESSION_DIR ??
  process.env.WHATSAPP_SESSION_DIR ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), "session");

let sock = null;
let authState = { state: "logged_out", detail: OFFLINE ? "modo offline (teste)" : undefined };
let qrDataUrl = null;
let logoutRequested = false;
let shuttingDown = false;
let reconnectTimer = null;

const MAX_MESSAGES_PER_CHAT = 100;
const chats = new Map(); // jid -> {title, unread, ts, preview, archived}
const messagesByChat = new Map(); // jid -> normalized Message[]
const index = new Map(); // `${jid}:${waId}` -> { waKey, rawMessage, externalId } (sem o wrapper normalizado)

// Persistência local: o WhatsApp não reenvia chats/histórico ao reconectar
// um dispositivo já sincronizado, por isso o estado vive em disco
// (session/bridge-store.json, ignorado pelo git) e é recarregado no arranque.
const STORE_FILE = path.join(SESSION_DIR, "bridge-store.json");
try {
  if (existsSync(STORE_FILE)) {
    const saved = JSON.parse(readFileSync(STORE_FILE, "utf8"));
    for (const [jid, chat] of saved.chats ?? []) chats.set(jid, chat);
    for (const [jid, list] of Object.entries(saved.messages ?? {})) messagesByChat.set(jid, list);
  }
} catch { /* store ilegível: começa vazio */ }

let persistTimer = null;
function persistStoreNow() {
  try {
    mkdirSync(SESSION_DIR, { recursive: true });
    writeFileSync(
      STORE_FILE,
      JSON.stringify({ chats: [...chats], messages: Object.fromEntries(messagesByChat) }),
      "utf8",
    );
  } catch { /* best-effort */ }
}
function persistStore() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistStoreNow();
  }, 500);
  persistTimer.unref?.();
}

/**
 * Substitui a lista de mensagens de um chat e, quando a janela de 100
 * mensagens descarta antigas, limpa o índice (waKey + objeto cru Baileys)
 * dessas mensagens. Mantém no índice os ids ainda visíveis e os alvos de
 * citação (replyTo.id) de mensagens visíveis — o suficiente para enviar
 * respostas citando qualquer mensagem mostrada.
 */
function storeChatMessages(externalId, list) {
  if (list.length <= MAX_MESSAGES_PER_CHAT) {
    messagesByChat.set(externalId, list);
    return list;
  }
  const dropped = list.slice(0, list.length - MAX_MESSAGES_PER_CHAT);
  const kept = list.slice(-MAX_MESSAGES_PER_CHAT);
  const keep = new Set(kept.map((m) => m.id));
  for (const m of kept) {
    if (m.replyTo?.id) keep.add(String(m.replyTo.id));
  }
  const candidates = new Set();
  for (const m of dropped) {
    candidates.add(m.id);
    if (m.replyTo?.id) candidates.add(String(m.replyTo.id));
  }
  for (const id of candidates) {
    if (!keep.has(id)) index.delete(id);
  }
  messagesByChat.set(externalId, kept);
  return kept;
}


let broadcast = () => {};

function setAuth(state, detail) {
  authState = { state, ...(detail ? { detail } : {}) };
  broadcast({ type: "login.updated", state, ...(detail ? { detail } : {}) });
}

function rememberChat(jid, patch = {}) {
  const chat = chats.get(jid) ?? {
    title: fallbackTitle(jid),
    unread: 0,
    ts: 0,
    preview: "",
    archived: false,
  };
  chats.set(jid, { ...chat, ...patch });
  persistStore();
  return chats.get(jid);
}

function applyNormalized(norm, { silent = false, fromHistory = false } = {}) {
  const { externalId, message } = norm;
  const list = messagesByChat.get(externalId) ?? [];
  // Reply citado (contextInfo.stanzaId): resolve para preview+id se a
  // mensagem citada já é conhecida; senão fica só o id do outro lado.
  if (norm.replyWaId && !message.replyTo) {
    const targetId = `${externalId}:${norm.replyWaId}`;
    const target = list.find((m) => m.id === targetId);
    if (target) message.replyTo = { id: targetId, author: target.authorName, text: target.text };
  }
  const existingAt = list.findIndex((m) => m.id === message.id);
  let stored = message;
  if (existingAt >= 0) {
    stored = { ...list[existingAt], ...message, reactions: message.reactions ?? list[existingAt].reactions };
    list[existingAt] = stored;
    messagesByChat.set(externalId, list);
    if (!silent) broadcast({ type: "message.updated", conversationId: message.conversationId, message: stored });
  } else {
    list.push(message);
    storeChatMessages(externalId, list);
    rememberChat(externalId, {
      ts: Math.max(Date.now(), rememberChat(externalId).ts),
      preview: message.text,
      ...(message.side === "in" && !fromHistory ? { unread: (chats.get(externalId)?.unread ?? 0) + 1 } : {}),
    });
    if (!silent) broadcast({ type: "message.created", conversationId: message.conversationId, message });
  }
  index.set(message.id, { waKey: norm.waKey, rawMessage: norm.raw, externalId });
  persistStore();
  return stored;
}

function findRecordByReply(externalId, replyTo) {
  if (!replyTo) return null;
  // v1.2: id primeiro (índice direto); fallback preview, da mais recente
  // para trás (antes era a PRIMEIRA com o mesmo texto — duplicados erravam).
  if (replyTo.id) {
    const byId = index.get(String(replyTo.id));
    if (byId) return byId;
  }
  const list = messagesByChat.get(externalId) ?? [];
  const found = [...list].reverse().find((m) => m.text === replyTo.text && m.authorName === replyTo.author);
  return found ? index.get(found.id) : null;
}

function scheduleConnect(delay, { clearSession = false } = {}) {
  if (shuttingDown) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (shuttingDown) return;
    if (clearSession) {
      await rm(SESSION_DIR, { recursive: true, force: true }).catch(() => {});
      if (shuttingDown) return;
    }
    void connect().catch(() => {});
  }, delay);
  reconnectTimer.unref?.();
}

async function connect() {
  if (shuttingDown) return;
  const baileys = await import("@whiskeysockets/baileys");
  if (shuttingDown) return;
  const makeWASocket = baileys.default;
  const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;
  const QRCode = (await import("qrcode")).default;
  const pino = (await import("pino")).default;

  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  sock = makeWASocket({
    auth: state,
    version,
    // Identidade mostrada em WhatsApp → Dispositivos ligados (o default do
    // Baileys aparece como "Chrome Mac"). Só muda ao religar (novo pairing).
    browser: ["Strawberry", "Desktop", "1.0"],
    logger: pino({ level: "fatal" }),
    printQRInTerminal: false,
    // Sem isto, reconectar com sessão existente não volta a emitir
    // chats.upsert nem o histórico — a bridge ficava com 0 conversas.
    syncFullHistory: true,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
    if (qr) {
      qrDataUrl = await QRCode.toDataURL(qr).catch(() => qr);
      setAuth("waiting_qr", "Lê o QR com WhatsApp → Definições → Dispositivos ligados");
    }
    if (connection === "open") {
      qrDataUrl = null;
      setAuth("logged_in");
      // Sem chats em memória (reconexão), pelo menos os grupos servem-se
      // diretamente — as DMs vêm do histórico no pairing ou do store local.
      if (chats.size === 0 && sock?.groupFetchAllParticipating) {
        try {
          const groups = await sock.groupFetchAllParticipating();
          for (const [jid, g] of Object.entries(groups ?? {})) {
            rememberChat(jid, { title: g.subject ?? fallbackTitle(jid) });
          }
          if (chats.size > 0) broadcast({ type: "login.updated", state: "logged_in" });
        } catch { /* best-effort */ }
      }
    }
    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      if (loggedOut || logoutRequested) {
        setAuth("logged_out", "Sessão terminada no WhatsApp");
        // Sem isto a bridge fica presa: as credenciais terminadas voltam a
        // dar 401 a cada arranque e nunca surge um QR novo. Apaga a sessão
        // local e reconecta — o socket novo entra em pairing (QR).
        scheduleConnect(800, { clearSession: true });
      } else {
        setAuth("error", `Ligação caiu (${statusCode ?? "?"}); a reconectar…`);
        scheduleConnect(3000);
      }
    }
  });

  sock.ev.on("chats.upsert", (list) => {
    for (const chat of list) {
      if (!chat.id || chat.id === "status@broadcast") continue;
      rememberChat(chat.id, {
        ...(chat.name || chat.subject ? { title: chat.name ?? chat.subject } : {}),
        ...(typeof chat.unreadCount === "number" ? { unread: chat.unreadCount } : {}),
        ...(chat.conversationArchived != null ? { archived: !!chat.conversationArchived } : {}),
      });
    }
  });

  sock.ev.on("chats.update", (list) => {
    for (const chat of list) {
      if (!chat.id) continue;
      rememberChat(chat.id, {
        ...(chat.name || chat.subject ? { title: chat.name ?? chat.subject } : {}),
        ...(typeof chat.unreadCount === "number" ? { unread: chat.unreadCount } : {}),
        ...(chat.conversationArchived != null ? { archived: !!chat.conversationArchived } : {}),
      });
    }
  });

  // Histórico completo: ao (re)conectar, chats e mensagens antigas chegam
  // aqui em vez de chats.upsert/messages.upsert. Aplicar em silêncio e sem
  // inflar não-lidas (fromHistory) — a app busca via REST no login.updated.
  sock.ev.on("messaging-history.set", ({ chats: histChats, messages: histMsgs }) => {
    for (const chat of histChats ?? []) {
      if (!chat.id || chat.id === "status@broadcast") continue;
      rememberChat(chat.id, {
        ...(chat.name || chat.subject ? { title: chat.name ?? chat.subject } : {}),
        ...(typeof chat.unreadCount === "number" ? { unread: chat.unreadCount } : {}),
        ...(chat.conversationArchived != null ? { archived: !!chat.conversationArchived } : {}),
      });
    }
    const sorted = [...(histMsgs ?? [])].sort(
      (a, b) => Number(a.messageTimestamp ?? 0) - Number(b.messageTimestamp ?? 0),
    );
    for (const raw of sorted) {
      const chat = chats.get(raw.key?.remoteJid);
      const norm = normalizeBaileysMessage(raw, { chatTitle: chat?.title });
      if (norm) applyNormalized(norm, { silent: true, fromHistory: true });
    }
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    for (const raw of messages) {
      const reaction = reactionOf(raw);
      if (reaction?.targetId) {
        const targetId = `${raw.key.remoteJid}:${reaction.targetId}`;
        const record = index.get(targetId);
        const list = messagesByChat.get(raw.key.remoteJid) ?? [];
        const at = list.findIndex((m) => m.id === targetId);
        if (record && at >= 0) {
          const msg = { ...list[at], reactions: [reaction.emoji] };
          list[at] = msg;
          messagesByChat.set(raw.key.remoteJid, list);
          broadcast({ type: "message.updated", conversationId: msg.conversationId, message: msg });
        }
        continue;
      }
      const chat = chats.get(raw.key.remoteJid);
      const norm = normalizeBaileysMessage(raw, { chatTitle: chat?.title });
      if (!norm) continue;
      if (norm.editedOfId) {
        const list = messagesByChat.get(norm.externalId) ?? [];
        const at = list.findIndex((m) => m.id === norm.editedOfId);
        if (at >= 0) {
          const msg = { ...list[at], text: norm.message.text, edited: true };
          list[at] = msg;
          messagesByChat.set(norm.externalId, list);
          broadcast({ type: "message.updated", conversationId: msg.conversationId, message: msg });
          continue;
        }
      }
      if (type === "append") {
        applyNormalized(norm, { silent: true });
      } else {
        applyNormalized(norm);
      }
    }
  });

  sock.ev.on("messages.update", (updates) => {
    for (const { key, update } of updates) {
      if (!key?.id || !key.remoteJid) continue;
      const id = `${key.remoteJid}:${key.id}`;
      const list = messagesByChat.get(key.remoteJid) ?? [];
      const at = list.findIndex((m) => m.id === id);
      if (at < 0 || update.status == null) continue;
      const msg = { ...list[at], status: mapStatus(update.status) };
      list[at] = msg;
      messagesByChat.set(key.remoteJid, list);
      broadcast({ type: "message.updated", conversationId: msg.conversationId, message: msg });
    }
  });

  sock.ev.on("presence.update", ({ id, presences }) => {
    for (const presence of Object.values(presences ?? {})) {
      if (presence.lastKnownPresence === "composing" || presence.lastKnownPresence === "paused") {
        broadcast({
          type: "typing",
          conversationId: `${PROVIDER_ID}:${id}`,
          typing: presence.lastKnownPresence === "composing",
        });
      }
    }
  });

  sock.ev.on("groups.update", (updates) => {
    for (const group of updates) {
      if (group.id) rememberChat(group.id, { title: group.subject ?? chats.get(group.id)?.title });
    }
  });
}

function requireSock() {
  if (!sock || authState.state !== "logged_in") {
    throw new BridgeError("WhatsApp não está ligado. Liga a conta na app (QR).", 409);
  }
  return sock;
}

const server = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  onListen: () => {
    console.log(`[whatsapp] bridge em http://127.0.0.1:${PORT} (sessão: ${SESSION_DIR})`);
  },
  onShutdown: (reason) => {
    shuttingDown = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    persistStoreNow();
    const current = sock;
    sock = null;
    try { current?.ev?.removeAllListeners?.(); } catch { /* noop */ }
    try { current?.end?.(undefined); } catch { /* noop */ }
    try { current?.ws?.close?.(); } catch { /* noop */ }
    console.error(`[whatsapp] bridge a terminar (${reason})`);
  },
  handlers: {
    auth: {
      status: async () => {
        if (authState.state !== "logged_in") return authState;
        const user = sock?.user;
        const label = user?.name || (user?.id ? String(user.id).split(":")[0].split("@")[0] : "");
        return label ? { ...authState, accountLabel: label } : authState;
      },
      qr: async () => qrDataUrl,
      cookie: async () => {
        throw new BridgeError("O WhatsApp usa QR, não cookies. Usa o fluxo QR.", 400);
      },
      logout: async () => {
        logoutRequested = true;
        try {
          await sock?.logout();
        } catch {
          /* a limpeza abaixo é a fonte de verdade */
        }
        sock = null;
        await rm(SESSION_DIR, { recursive: true, force: true }).catch(() => {});
        chats.clear();
        messagesByChat.clear();
        index.clear();
        qrDataUrl = null;
        logoutRequested = false;
        setAuth("logged_out", "Sessão local apagada");
        return authState;
      },
    },
    conversations: async () => {
      if (authState.state !== "logged_in") return [];
      return [...chats.entries()]
        .map(([jid, chat]) =>
          buildConversation({
            providerId: PROVIDER_ID,
            externalId: jid,
            platformId: "whatsapp",
            platformName: PLATFORM_NAME,
            title: chat.title,
            kind: isGroupJid(jid) ? "group" : "dm",
            unread: chat.unread || 0,
            archived: !!chat.archived,
            ts: chat.ts || Date.now(),
            preview: chat.preview,
            encryptionNote: "E2EE WhatsApp",
          }),
        )
        .sort((a, b) => b.sortKey - a.sortKey);
    },
    messages: async (externalId) => messagesByChat.get(externalId) ?? [],
    send: async ({ conversationId, text, replyTo, attachments }) => {
      const s = requireSock();
      const record = findRecordByReply(conversationId, replyTo);
      const quoteOpts = record?.rawMessage ? { quoted: record.rawMessage } : undefined;
      const sendOne = async (content, opts) => {
        const sent = await s.sendMessage(conversationId, content, opts);
        const norm = normalizeBaileysMessage(
          { key: sent.key, message: sent.message, messageTimestamp: sent.messageTimestamp },
          {},
        );
        if (!norm) throw new BridgeError("O WhatsApp não devolveu a mensagem enviada.", 502);
        return applyNormalized(norm, { silent: true });
      };
      // Bridge v1.2: anexos com bytes (dataBase64). Legenda (text) vai só na
      // primeira media; sem anexos, comportamento de texto puro mantém-se.
      if (attachments?.length) {
        let stored = null;
        for (const [i, att] of attachments.entries()) {
          if (!att.dataBase64) {
            throw new BridgeError(`Anexo "${att.name}" sem bytes para enviar.`, 501);
          }
          const buffer = Buffer.from(att.dataBase64, "base64");
          const mime = att.mimeType || "application/octet-stream";
          const caption = i === 0 && text ? { caption: text } : {};
          const opts = i === 0 ? quoteOpts : undefined;
          if (att.kind === "image" || mime.startsWith("image/")) {
            stored = await sendOne({ image: buffer, ...caption }, opts);
          } else if (att.kind === "voice" || att.kind === "audio" || mime.startsWith("audio/")) {
            // ptt (nota de voz) exige opus/ogg no WhatsApp; outro formato vai
            // como mensagem de áudio normal — tocável, sem fingir voz.
            const ptt = att.kind === "voice" && /ogg|opus/i.test(mime);
            stored = await sendOne(
              {
                audio: buffer,
                mimetype: mime,
                ptt,
                ...(att.durationMs ? { seconds: Math.round(att.durationMs / 1000) } : {}),
              },
              opts,
            );
          } else if (mime.startsWith("video/")) {
            stored = await sendOne({ video: buffer, ...caption }, opts);
          } else {
            stored = await sendOne(
              { document: buffer, mimetype: mime, fileName: att.name, ...caption },
              opts,
            );
          }
        }
        return stored;
      }
      return sendOne({ text: text ?? "" }, quoteOpts);
    },
    edit: async ({ messageId, text }) => {
      const s = requireSock();
      const record = index.get(messageId);
      if (!record) throw new BridgeError("Mensagem fora da sessão atual; impossível editar.", 404);
      await s.sendMessage(record.waKey.remoteJid, { text, edit: record.waKey });
    },
    react: async ({ messageId, reaction }) => {
      const s = requireSock();
      const record = index.get(messageId);
      if (!record) throw new BridgeError("Mensagem fora da sessão atual; impossível reagir.", 404);
      await s.sendMessage(record.waKey.remoteJid, {
        react: { text: reaction ?? "", key: record.waKey },
      });
    },
    delete: async ({ messageId }) => {
      const s = requireSock();
      const record = index.get(messageId);
      if (!record) throw new BridgeError("Mensagem fora da sessão atual; impossível apagar.", 404);
      await s.sendMessage(record.waKey.remoteJid, { delete: record.waKey });
    },
    // Bridge v1.4: confirmação de leitura de saída. Baileys 7.x:
    // readMessages(keys: WAMessageKey[]) agrega as keys por chat/participante
    // (grupos incluídos) e respeita as definições de privacidade do
    // utilizador (read vs read-self). As keys vêm do índice — remoteJid e
    // participant já corretos; ids fora da sessão são ignorados em silêncio
    // (a app chama fire-and-forget).
    read: async ({ messageIds }) => {
      const s = requireSock();
      const keys = (Array.isArray(messageIds) ? messageIds : [])
        .map((id) => index.get(String(id))?.waKey)
        .filter(Boolean);
      if (keys.length) await s.readMessages(keys);
    },
  },
});

broadcast = server.broadcast ?? (() => {});
void server.listen();
// A ligação ao WhatsApp arranca já (não no onListen): em modo stdio (M2) o
// harness nunca chama onListen, e sem connect() nunca havia QR nem sessão.
if (!OFFLINE) void connect().catch((error) => setAuth("error", `Falha ao ligar: ${error.message}`));
