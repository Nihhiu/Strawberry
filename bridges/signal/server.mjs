// Strawberry — bridge Signal (experimental) sobre o signal-cli (modo jsonRpc).
//
// Estado: EXPERIMENTAL. Requer signal-cli >= 0.14 e Java 25 — por omissão a
// app descarrega ambos para ~/.strawberry-tools depois de o utilizador aceitar
// o cartão de setup (ver setup.mjs/README.md); também aceita instalação manual
// via PATH, SIGNAL_CLI_BIN e JAVA_HOME. Sem conta ligada, /auth/status devolve
// "logged_out" e /auth/qr inicia o aprovisionamento por QR: o URI é gerado
// uma vez, fica em cache enquanto se espera a leitura no telemóvel, e a
// ligação completa-se sozinha (login.updated por SSE) quando o telemóvel
// aprova. A bridge nunca finge estar ligada quando não está.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBridgeServer, BridgeError } from "../common/bridge-server.mjs";
import { buildConversation, buildMessage } from "../common/normalize.mjs";
import {
  PROVIDER_ID,
  PLATFORM_NAME,
  CAPABILITIES,
  contactIdOf,
  contactName,
  displayNameOf,
  isSelfId,
  normalizeEnvelope,
  receiptOf,
  syncReceiptsOf,
  syncContactsOf,
  syncGroupsOf,
  typingOf,
} from "./normalize.mjs";
import { createSignalCli } from "./rpc.mjs";
import { createSetupManager } from "./setup.mjs";

const PORT = Number(process.env.PORT ?? 8792);
const setupManager = createSetupManager();
const HERE = dirname(fileURLToPath(import.meta.url));
const SESSION_DIR =
  process.env.STRAWBERRY_SESSION_DIR ??
  process.env.SIGNAL_SESSION_DIR ??
  join(HERE, "session");
const STORE_PATH = join(SESSION_DIR, "bridge-store.json");

let auth = { state: "logged_out", detail: "conta Signal não ligada — faz login com QR" };
let loginAttempt = null;
let linkUri = null; // URI de aprovisionamento em curso (cache enquanto finishLink espera)
let linkStarting = null;
let finishLinkPromise = null;
let linkGeneration = 0;
let syncRequestedFor = "";
let syncRequestedAt = 0;
// Watchdog do signal-cli: se o processo cair a meio de uma sessão ligada,
// ninguém relançava — a bridge servia a store antiga para sempre e as
// mensagens só apareciam ao desligar/ligar a extensão (que relança tudo e
// descarrega a fila de envelopes do servidor Signal). Com isto, a queda é
// detetada (onExit do rpc) ou no próximo pedido (ensureLoggedIn) e o
// processo é relançado com backoff; ao religar, a fila descarrega sozinha.
let cliStopping = false; // paragem intencional (logout/shutdown): não relançar
let reconnectTimer = null;
let reconnectPromise = null;
const RECONNECT_BASE_MS = Number(process.env.SIGNAL_RECONNECT_BASE_MS ?? 2000) || 2000;
let reconnectDelay = RECONNECT_BASE_MS;

const contacts = new Map(); // canonical id (number??uuid??aci) -> nome
const contactAliases = new Map(); // qualquer id do contacto -> id canónico (número<->uuid)
const avatarTried = new Set(); // externalIds já tentados (evita RPC de avatar repetido)
const groups = new Map(); // groupId -> nome (string)
const chats = new Map(); // externalId -> {title,isGroup,unread,ts,preview}
const messagesByConv = new Map(); // externalId -> Message[]
const records = new Map(); // message.id -> {externalId, signalTs, authorId, authorNumber, authorName}
const hiddenByConv = new Map(); // externalId -> Set<messageId> ocultadas pelo utilizador (não voltam no sync)
const avatarUrls = new Map(); // externalId -> /media/avatar-<hash> (bytes já descarregados pelo signal-cli)

// Limites dos caches internos (as mensagens visíveis continuam nas últimas
// 100 por conversa; metadados/caches auxiliares não podem crescer sem fim).
const MAX_MESSAGES_PER_CONV = 100;
const MAX_HIDDEN_IDS_PER_CONV = 500;
const MAX_AVATAR_TRIED = 2000;

/** Mantém apenas os `max` elementos mais recentes de um Set (ordem de inserção). */
function capSet(set, max) {
  if (!set || set.size <= max) return;
  const excess = set.size - max;
  let i = 0;
  for (const value of set) {
    if (i++ >= excess) break;
    set.delete(value);
  }
}

/** Remove registos de mensagens que já não existem em nenhuma conversa. */
function pruneOrphanRecords() {
  const present = new Set();
  for (const list of messagesByConv.values()) {
    for (const m of list) present.add(m.id);
  }
  for (const id of [...records.keys()]) {
    if (!present.has(id)) records.delete(id);
  }
}

// ---- Persistência local (sessão/bridge-store.json, como o WhatsApp) ----
// O signal-cli não reenvia histórico ao religar: sem isto, reiniciar a
// bridge perdia as conversas já recebidas.
function loadStore() {
  try {
    if (!existsSync(STORE_PATH)) return;
    const store = JSON.parse(readFileSync(STORE_PATH, "utf8"));
    for (const [k, v] of Object.entries(store.contacts ?? {})) contacts.set(k, String(v));
    for (const [k, v] of Object.entries(store.contactAliases ?? {})) contactAliases.set(k, String(v));
    for (const [k, v] of Object.entries(store.groups ?? {})) groups.set(k, typeof v === "string" ? v : (v?.name ?? "Grupo Signal"));
    for (const [k, v] of Object.entries(store.chats ?? {})) chats.set(k, v);
    for (const [k, v] of Object.entries(store.messagesByConv ?? {})) {
      if (Array.isArray(v)) messagesByConv.set(k, v);
    }
    for (const [k, v] of Object.entries(store.records ?? {})) records.set(k, v);
    for (const [k, v] of Object.entries(store.hiddenByConv ?? {})) {
      if (Array.isArray(v)) hiddenByConv.set(k, new Set(v));
    }
    for (const [k, v] of Object.entries(store.avatarUrls ?? {})) avatarUrls.set(k, String(v));
    for (const [ext, set] of hiddenByConv) {
      capSet(set, MAX_HIDDEN_IDS_PER_CONV);
      const list = messagesByConv.get(ext);
      if (list) messagesByConv.set(ext, list.filter((m) => !set.has(m.id)));
    }
    pruneOrphanRecords();
  } catch (err) {
    console.error("[signal] não consegui ler a store local:", err?.message ?? err);
  }
}

let saveTimer = null;
function saveStoreNow() {
  try {
    mkdirSync(SESSION_DIR, { recursive: true });
    const store = {
      version: 1,
      contacts: Object.fromEntries(contacts),
      contactAliases: Object.fromEntries(contactAliases),
      groups: Object.fromEntries(groups),
      chats: Object.fromEntries(chats),
      messagesByConv: Object.fromEntries(messagesByConv),
      records: Object.fromEntries(records),
      hiddenByConv: Object.fromEntries([...hiddenByConv].map(([k, s]) => [k, [...s]])),
      avatarUrls: Object.fromEntries(avatarUrls),
    };
    writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
  } catch (err) {
    console.error("[signal] não consegui guardar a store local:", err?.message ?? err);
  }
}
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveStoreNow(); }, 250);
  saveTimer.unref?.();
}
loadStore();

function rememberChat(externalId, title, isGroup, ts, preview, { incoming = false, avatarUrl } = {}) {
  const prev = chats.get(externalId);
  chats.set(externalId, {
    title: title ?? prev?.title ?? externalId,
    isGroup: isGroup ?? prev?.isGroup ?? false,
    unread: incoming ? (prev?.unread ?? 0) + 1 : (prev?.unread ?? 0),
    ts: Math.max(ts ?? 0, prev?.ts ?? 0),
    preview: preview ?? prev?.preview ?? "",
    avatarUrl: avatarUrl ?? prev?.avatarUrl ?? avatarUrls.get(externalId),
  });
}

const STATUS_RANK = { sending: 0, sent: 1, received: 1, delivered: 2, read: 3, failed: 0 };
const STATUS_WORD = { sent: "Sent", delivered: "Delivered", read: "Seen" };

function findOutgoingByTs(ts, sourceId) {
  if (sourceId) {
    const found = (messagesByConv.get(String(sourceId)) ?? []).find(
      (m) => m.side === "out" && m.id.endsWith(`:${ts}`),
    );
    if (found) return found;
  }
  for (const list of messagesByConv.values()) {
    const found = list.find((m) => m.side === "out" && m.id.endsWith(`:${ts}`));
    if (found) return found;
  }
  return null;
}

/**
 * Aplica um recibo (receiptMessage ou sync readMessages) às minhas
 * mensagens: upgrade-only por rank, atLabel coerente e broadcast
 * message.updated. Loga sempre — é a única pista quando um "seen" real
 * não chega (ver logs da bridge: [signal] receipt …).
 */
function applyStatusReceipt(receipt, origin) {
  let matched = 0;
  for (const ts of receipt.timestamps) {
    const found = findOutgoingByTs(ts, receipt.sourceId);
    if (!found) continue;
    matched++;
    // Upgrade-only: um DELIVERY atrasado nunca tira o "seen".
    if ((STATUS_RANK[receipt.status] ?? 0) > (STATUS_RANK[found.status] ?? 0)) {
      found.status = receipt.status;
      if (found.atLabel) {
        found.atLabel = found.atLabel.replace(/·\s*\S+\s*$/, `· ${STATUS_WORD[receipt.status] ?? ""}`.trimEnd());
      }
    }
    broadcast("message.updated", { conversationId: found.conversationId, message: found });
  }
  console.error(
    `[signal] receipt ${origin} status=${receipt.status} source=${receipt.sourceId ?? "?"} ` +
      `ts=[${receipt.timestamps.join(",")}] matched=${matched}/${receipt.timestamps.length}`,
  );
  scheduleSave();
}

/** Regista nome + aliases (número/uuid/aci) sem criar chats duplicados:
 *  `contacts` fica só com o id canónico; os aliases apontam para ele. */
function rememberContact(c) {
  const canonical = contactIdOf(c);
  if (!canonical) return null;
  contacts.set(canonical, contactName(c));
  const ids = [c?.number, c?.uuid, c?.aci].filter(Boolean);
  for (const id of ids) {
    contactAliases.set(String(id), canonical);
    for (const other of ids) contactAliases.set(String(other), canonical);
  }
  const chat = chats.get(canonical);
  if (chat) chat.title = contacts.get(canonical);
  return canonical;
}

function quoteNameOpts() {
  return {
    names: contacts,
    aliases: contactAliases,
    myNumber: cli.account,
    myIds: [cli.accountInfo?.aci, cli.accountInfo?.uuid, cli.accountInfo?.number].filter(Boolean),
    myName: ownDisplayName(),
  };
}

/**
 * Apresentação de uma mensagem guardada: resolve o autor da citação quando
 * está guardado como identificador (histórico pré-correção: números crus) e
 * preenche o texto da citação a partir da mensagem alvo quando veio vazio
 * (sync do telemóvel nem sempre traz quote.text). Não muta o store.
 */
function presentMessage(message, externalId) {
  if (!message) return message;
  // authorName de mensagens próprias guardado pode trazer o fallback errado
  // da bridge antiga — com o nome do perfil em cache, é esse que se serve.
  const authorName =
    message.side === "out" && ownProfileName ? ownProfileName : message.authorName;
  let replyTo = message.replyTo;
  if (replyTo) {
    const opts = quoteNameOpts();
    let author = displayNameOf(replyTo.author, opts);
    let text = replyTo.text ?? "";
    // Citação própria? A UI mostra o nome local do utilizador ("You"/"Eu" ou
    // o nome da app), não o nome do perfil do Signal.
    let authorIsYou =
      replyTo.authorIsYou === true ||
      isSelfId(replyTo.author, opts) ||
      (ownProfileName != null && replyTo.author === ownProfileName);
    if (replyTo.id) {
      const target = (messagesByConv.get(externalId) ?? []).find((m) => m.id === replyTo.id);
      if (target) {
        if (!text.trim()) {
          text = target.text?.trim() ? target.text : (target.attachments?.length ? `📎 ${target.attachments[0].name}` : text);
        }
        const targetAuthor = target.side === "out" ? (ownProfileName ?? null) : target.authorName;
        if (targetAuthor) author = targetAuthor;
        if (target.side === "out") authorIsYou = true;
      }
    }
    if (author !== replyTo.author || text !== (replyTo.text ?? "") || (authorIsYou && !replyTo.authorIsYou)) {
      replyTo = { ...replyTo, author, text, ...(authorIsYou ? { authorIsYou: true } : {}) };
    }
  }
  if (replyTo === message.replyTo && authorName === message.authorName) return message;
  return { ...message, authorName, replyTo };
}

function applyNormalized(norm, { broadcastIt = true } = {}) {
  if (hiddenByConv.get(norm.externalId)?.has(norm.message.id)) return norm.message;
  const sortTs = Number(norm.message.id.split(":").pop()) || Date.now();
  const list = messagesByConv.get(norm.externalId) ?? [];
  const existingIdx = list.findIndex((m) => m.id === norm.message.id);
  let stored;
  if (existingIdx >= 0) {
    stored = { ...list[existingIdx], ...norm.message };
    // Re-sync/eco nunca desce o estado (ex.: read -> sent ao religar).
    if ((STATUS_RANK[list[existingIdx].status] ?? 0) > (STATUS_RANK[stored.status] ?? 0)) {
      stored.status = list[existingIdx].status;
    }
    list[existingIdx] = stored;
    broadcast("message.updated", { conversationId: norm.message.conversationId, message: presentMessage(stored, norm.externalId) });
  } else {
    stored = norm.message;
    list.push(stored);
    if (list.length > MAX_MESSAGES_PER_CONV) {
      const dropped = list.slice(0, list.length - MAX_MESSAGES_PER_CONV);
      for (const m of dropped) records.delete(m.id);
      messagesByConv.set(norm.externalId, list.slice(-MAX_MESSAGES_PER_CONV));
    } else {
      messagesByConv.set(norm.externalId, list);
    }
    const hadChat = chats.has(norm.externalId);
    rememberChat(
      norm.externalId,
      norm.title,
      norm.isGroup,
      sortTs,
      norm.message.text || (norm.message.attachments?.length ? `📎 ${norm.message.attachments[0].name}` : ""),
      { incoming: norm.message.side === "in" },
    );
    if (broadcastIt) {
      broadcast("message.created", { conversationId: norm.message.conversationId, message: presentMessage(stored, norm.externalId) });
      // Conversa que não existia: avisar a app para ressincronizar a lista
      // (título/grupo/avatar certos) em vez de só apanhar a mensagem.
      if (!hadChat) broadcast("conversation.updated", { conversationId: norm.message.conversationId });
    }
  }
  records.set(stored.id, {
    externalId: norm.externalId,
    signalTs: sortTs,
    authorId: norm.authorId ?? norm.authorNumber ?? null,
    authorNumber: norm.authorNumber ?? norm.authorId ?? null,
    authorName: norm.message.authorName,
  });
  scheduleSave();
  return stored;
}

/** Registo de uma mensagem PRÓPRIA (side out) por id normalizado. Editar e
 * apagar remotamente só existem para mensagens que eu enviei — o protocolo
 * não permite tocar nas dos outros (admin-delete em grupo é outra API). */
function ownOutgoingRecord(body) {
  const targetId = body?.messageId ?? body?.id ?? "";
  const rec = targetId ? records.get(targetId) : null;
  const msg = rec ? (messagesByConv.get(rec.externalId) ?? []).find((m) => m.id === targetId) : null;
  if (!rec || !msg) throw new BridgeError("mensagem desconhecida nesta sessão", 404);
  if (msg.side !== "out") throw new BridgeError("só podes editar ou apagar mensagens que enviaste", 400);
  return { rec, msg };
}

const GENERIC_YOU = /^(you|eu|você|voce|vc)$/i;

function findRecord({ text, author, id, externalId } = {}) {
  const toRecord = (rid, rec) => {
    const msg = (messagesByConv.get(rec.externalId) ?? []).find((x) => x.id === rid);
    return msg ? { id: rid, ...rec, messageText: msg.text, side: msg.side } : null;
  };
  // 1) ID primeiro (contrato types.ts): replyTo.id é `${externalId}:${ts}`.
  if (id) {
    const candidates = [String(id)];
    if (String(id).startsWith(`${PROVIDER_ID}:`)) candidates.push(String(id).slice(PROVIDER_ID.length + 1));
    const suffix = String(id).split(":").pop();
    if (externalId && suffix && records.has(`${externalId}:${suffix}`)) candidates.push(`${externalId}:${suffix}`);
    for (const cand of candidates) {
      const rec = records.get(cand);
      if (!rec) continue;
      const hit = toRecord(cand, rec);
      if (hit) return hit;
    }
  }
  // 2) Fallback nome/texto, na mesma conversa, mais recente primeiro.
  const entries = [...records.entries()].reverse();
  for (const [rid, rec] of entries) {
    if (externalId && rec.externalId !== externalId) continue;
    const hit = toRecord(rid, rec);
    if (!hit) continue;
    if (text != null && hit.messageText !== text) continue;
    if (author != null) {
      const canonicalAuthor = contactAliases.get(String(author)) ?? author;
      const authorOk =
        hit.side === "out" && GENERIC_YOU.test(String(author).trim())
          ? true // "You"/"Eu" localizado da app nunca é o nome guardado
          : author === rec.authorName ||
            author === rec.authorNumber ||
            author === rec.authorId ||
            canonicalAuthor === (contactAliases.get(String(rec.authorNumber ?? rec.authorId ?? "")) ?? rec.authorNumber ?? rec.authorId) ||
            String(author) === String(rec.authorNumber ?? "") ||
            String(author) === String(rec.authorId ?? "");
      if (!authorOk) continue;
    }
    return hit;
  }
  return null;
}

const cli = createSignalCli({
  onNotify(params) {
    // Sincronização inicial do telemóvel (contactos/grupos) após um link novo.
    for (const c of syncContactsOf(params)) {
      const canonical = contactIdOf(c);
      const isNewContact = Boolean(canonical && !contacts.has(canonical));
      const id = rememberContact(c);
      if (id) {
        avatarTried.delete(id);
        void cacheContactAvatar(id, c).catch(() => {});
        if (isNewContact) broadcast("conversation.updated", { conversationId: `${PROVIDER_ID}:${id}` });
      }
    }
    for (const g of syncGroupsOf(params)) {
      const id = g?.id ?? g?.groupId;
      if (id) {
        const isNewGroup = !groups.has(id);
        groups.set(id, g.name ?? g.title ?? "Grupo Signal");
        if (isNewGroup) broadcast("conversation.updated", { conversationId: `${PROVIDER_ID}:${id}` });
      }
    }
    const typing = typingOf(params, contactAliases);
    if (typing) {
      broadcast("typing", {
        conversationId: `${PROVIDER_ID}:${typing.externalId}`,
        typing: typing.typing,
      });
      return;
    }
    const receipt = receiptOf(params);
    if (receipt) {
      applyStatusReceipt(receipt, "receiptMessage");
      return;
    }
    // Leituras vindas por sync (readMessages): podem coexistir com um
    // sentMessage no mesmo envelope — não retornar, só aplicar e seguir.
    for (const syncReceipt of syncReceiptsOf(params)) {
      applyStatusReceipt(syncReceipt, "syncMessage.readMessages");
    }
    const norm = normalizeEnvelope(params, {
      names: contacts,
      groups,
      myNumber: cli.account,
      myName: ownDisplayName(),
      aliases: contactAliases,
      myIds: [cli.accountInfo?.aci, cli.accountInfo?.uuid, cli.accountInfo?.number].filter(Boolean),
    });
    if (!norm) return;

    if (norm.reaction) {
      const list = messagesByConv.get(norm.externalId) ?? [];
      const target = list.find((m) => m.id.endsWith(`:${norm.reaction.targetTimestamp}`));
      if (target) {
        target.reactions = norm.reaction.emoji ? [norm.reaction.emoji] : undefined;
        broadcast("message.updated", { conversationId: target.conversationId, message: target });
        scheduleSave();
      }
      return;
    }
    if (norm.remoteDelete) {
      const list = messagesByConv.get(norm.externalId) ?? [];
      const idx = list.findIndex((m) => m.id.endsWith(`:${norm.targetTimestamp}`));
      if (idx >= 0) {
        const updated = {
        ...list[idx],
        text: "[mensagem apagada]",
        deleted: true,
        attachments: undefined,
        reactions: undefined,
      };
        list[idx] = updated;
        broadcast("message.updated", { conversationId: updated.conversationId, message: updated });
        scheduleSave();
      }
      return;
    }
    if (norm.edit) {
      const suffix = `:${norm.edit.targetTimestamp}`;
      let target = (messagesByConv.get(norm.externalId) ?? []).find((m) => m.id.endsWith(suffix));
      if (!target) {
        // externalId pode divergir (uuid vs número): procurar nas outras conversas.
        for (const list of messagesByConv.values()) {
          target = list.find((m) => m.id.endsWith(suffix));
          if (target) break;
        }
      }
      if (target) {
        target.text = norm.edit.text;
        target.edited = true;
        if (norm.edit.attachments?.length) target.attachments = norm.edit.attachments;
        broadcast("message.updated", { conversationId: target.conversationId, message: target });
        scheduleSave();
      } else {
        console.error(
          `[signal] edição sem mensagem alvo conhecida (conversa=${norm.externalId} alvo=${norm.edit.targetTimestamp})`,
        );
      }
      return;
    }
    applyNormalized(norm);
  },
  onExit(info) {
    console.error(`[signal] signal-cli caiu: ${info}`);
    scheduleSignalReconnect(info);
  },
});

// Nome do PERFIL Signal (o que a pessoa colocou no Signal), obtido via
// listContacts detalhado e guardado em cache. NUNCA reutilizar o authorName das
// mensagens guardadas: a bridge antiga tinha um fallback hardcoded errado
// ("Marina Silva") que ficou persistido — reutilizá-lo perpetuava o erro.
// Sem perfil acessível, "Eu" (genérico mas honesto, nunca inventado).
let ownProfileName = null;
let ownProfilePromise = null;

function ownDisplayName() {
  if (ownProfileName) return ownProfileName;
  const info = cli.accountInfo;
  return info?.profileName ?? info?.name ?? info?.displayName ?? "Eu";
}

async function ensureOwnProfileName() {
  if (ownProfileName || !cli.account) return ownProfileName;
  if (!ownProfilePromise) {
    ownProfilePromise = (async () => {
      try {
        const name = await cli.getProfileNameFor(cli.accountInfo?.number ?? cli.account);
        if (name) ownProfileName = name;
      } catch (err) {
        console.error("[signal] nome do perfil falhou:", err?.message ?? err);
      }
      return ownProfileName;
    })();
  }
  return ownProfilePromise;
}

function setAuth(state, detail) {
  auth = { state, detail };
  return auth;
}

function broadcastLogin() {
  broadcast({ type: "login.updated", state: auth.state, detail: auth.detail });
}

function isMissingBinary(err) {
  return /não encontrado|ENOENT|falhou ao arrancar/i.test(String(err?.message ?? err));
}

function setupSummary(info) {
  if (info.status === "downloading") return "a descarregar as dependências do Signal…";
  if (info.status === "extracting") return "a extrair as dependências do Signal…";
  if (info.status === "error") {
    return info.detail || "não foi possível preparar as dependências do Signal";
  }
  return "faltam dependências do Signal (signal-cli 0.14+ e/ou Java 25) — confirma a instalação na aplicação";
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Avatar do contacto ----
// O signal-cli já descarrega os avatares para <data-dir>/avatars/contact-<id>
// na sincronização de contactos (sem RPC). Copiamos para a nossa cache de
// media (session/media) e servimos via /media/avatar-<hash> — o id é um hash
// determinístico do externalId, nunca o identificador cru.
function signalDataDir() {
  if (process.env.SIGNAL_CLI_DATA_DIR) return process.env.SIGNAL_CLI_DATA_DIR;
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  return join(home, ".local", "share", "signal-cli");
}

function sniffImageMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 6 && buf.toString("ascii", 0, 6).startsWith("GIF8")) return "image/gif";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

function avatarMediaId(externalId) {
  let h = 5381;
  const s = String(externalId);
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `avatar-${h.toString(36)}`;
}

async function cacheContactAvatar(externalId, contact, { isGroup = false } = {}) {
  if (avatarUrls.has(externalId) && !contact) return avatarUrls.get(externalId);
  try {
    const candidates = [...new Set([contact?.number, contact?.uuid, contact?.aci, externalId].filter(Boolean).map(String))];
    const sanitize = (s) => String(s).replace(/[^A-Za-z0-9+._-]/g, "_");
    // profile-* (foto de perfil do Signal) ANTES de contact-* (lista de
    // contactos); grupos vivem em group-<id>.
    const prefixes = isGroup ? ["group-"] : ["profile-", "contact-"];
    for (const prefix of prefixes) {
      for (const cand of candidates) {
        const path = join(signalDataDir(), "avatars", `${prefix}${sanitize(cand)}`);
        if (!existsSync(path)) continue;
        const buffer = readFileSync(path);
        const mime = buffer.length ? sniffImageMime(buffer) : null;
        if (!mime) continue;
        const mediaId = avatarMediaId(externalId);
        cacheMedia(mediaId, buffer, mime);
        const url = `/media/${mediaId}`;
        avatarUrls.set(externalId, url);
        const chat = chats.get(externalId);
        if (chat) chat.avatarUrl = url;
        scheduleSave();
        return url;
      }
    }
    // Fallback canónico: RPC getAvatar (profile -> contact; grupo -> groupId).
    if (cli.account && !avatarTried.has(externalId)) {
      avatarTried.add(externalId);
      capSet(avatarTried, MAX_AVATAR_TRIED);
      try {
        const result = await cli.getAvatar(externalId, { isGroup });
        const buffer = result?.dataBase64 ? Buffer.from(result.dataBase64, "base64") : null;
        const mime = buffer?.length ? (result.contentType ?? sniffImageMime(buffer)) : null;
        if (buffer && mime) {
          const mediaId = avatarMediaId(externalId);
          cacheMedia(mediaId, buffer, mime);
          const url = `/media/${mediaId}`;
          avatarUrls.set(externalId, url);
          const chat = chats.get(externalId);
          if (chat) chat.avatarUrl = url;
          scheduleSave();
          return url;
        }
      } catch { /* sem avatar por RPC: fica as iniciais */ }
    }
  } catch (err) {
    console.error("[signal] avatar do contacto falhou:", err?.message ?? err);
  }
  return undefined;
}

async function fetchListsOnce() {
  const list = (await cli.listContacts()) ?? [];
  const contactList = Array.isArray(list) ? list : (list.contacts ?? []);
  await Promise.all(
    contactList.map(async (c) => {
      const id = rememberContact(c);
      if (id) await cacheContactAvatar(id, c);
    }),
  );
  const grp = (await cli.listGroups()) ?? [];
  const groupList = Array.isArray(grp) ? grp : (grp.groups ?? []);
  for (const g of groupList) {
    const id = g?.id ?? g?.groupId;
    if (id) groups.set(id, g.name ?? g.title ?? "Grupo Signal");
  }
  await Promise.all(
    groupList.map(async (g) => {
      const id = g?.id ?? g?.groupId;
      if (id) await cacheContactAvatar(id, null, { isGroup: true });
    }),
  );
  // Nome do perfil próprio (para citações minhas e authorName futuro).
  await ensureOwnProfileName();
  scheduleSave();
}

async function fetchContactsGroups({ syncIfEmpty = false } = {}) {
  await fetchListsOnce();
  const acc = cli.account ?? "";
  const needsSync = syncIfEmpty && contacts.size === 0 && groups.size === 0;
  const stale = Date.now() - syncRequestedAt > 60_000;
  if (needsSync && acc && (syncRequestedFor !== acc || stale)) {
    syncRequestedFor = acc;
    syncRequestedAt = Date.now();
    try {
      await cli.sendSyncRequest();
    } catch { /* a lista pode já vir por syncMessage */ }
    await delay(2500);
    await fetchListsOnce();
  }
}

function cancelSignalReconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

/** Agenda o relançamento do signal-cli após uma queda (backoff 2s→30s).
 *  Só com sessão já estabelecida: durante o QR quem manda é finishLink. */
function scheduleSignalReconnect(reason) {
  if (cliStopping || shuttingDown || reconnectTimer || reconnectPromise) return;
  if (auth.state !== "logged_in") return;
  const wait = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
  console.error(`[signal] a relançar o signal-cli em ${wait}ms (${reason ?? "queda"})`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void reviveSignalCli();
  }, wait);
  reconnectTimer.unref?.();
}

/** Relança o signal-cli (se morreu), refresca listas e reanuncia o login —
 *  a app ressincroniza no login.updated e a fila de envelopes do servidor
 *  Signal descarrega no novo processo. Falhas reagendam com backoff. */
async function reviveSignalCli() {
  if (reconnectPromise) return reconnectPromise;
  if (cliStopping || shuttingDown) return auth;
  reconnectPromise = (async () => {
    try {
      await cli.listAccounts(); // força ensureProc: relança se tiver morrido
      if (cliStopping || shuttingDown) return auth;
      if (!cli.isRunning()) throw new Error("signal-cli não arrancou");
      await fetchContactsGroups({ syncIfEmpty: true });
      reconnectDelay = RECONNECT_BASE_MS;
      setAuth("logged_in", "conta ligada via signal-cli");
      broadcastLogin();
      console.error("[signal] signal-cli relançado — a receber envelopes em fila");
    } catch (err) {
      console.error("[signal] relançar o signal-cli falhou:", err?.message ?? err);
      reconnectPromise = null; // scheduleSignalReconnect recusa com promise em curso
      scheduleSignalReconnect(err?.message ?? err);
    } finally {
      reconnectPromise = null;
    }
    return auth;
  })();
  return reconnectPromise;
}

/** Completa a verificação pós-link: contactos/grupos + estado logged_in. */
async function verifyAfterLink() {
  await cli.resolveAccount();
  await fetchContactsGroups({ syncIfEmpty: true });
  cliStopping = false;
  cancelSignalReconnect();
  setAuth("logged_in", "conta ligada via signal-cli");
  broadcastLogin();
  scheduleSave();
  return auth;
}

async function ensureLoggedIn() {
  if (auth.state === "logged_in") {
    if (!cli.isRunning() && !cliStopping && !shuttingDown && !finishLinkPromise && !linkStarting) {
      // O push morreu com o processo (a app chama-nos a cada sync): relançar
      // já, em vez de servir a store velha para sempre. Se falhar, o watchdog
      // reagenda e esta chamada continua a servir o que há em memória.
      cancelSignalReconnect();
      await reviveSignalCli();
    } else {
      // Sessão restaurada do store: fetchListsOnce (que busca o nome do
      // perfil) não corre neste arranque — dispara-o em segundo plano.
      void ensureOwnProfileName();
    }
    return auth;
  }
  // Sem signal-cli/Java 25 não vale a pena arrancar o processo: o estado é
  // "error" e o /auth/status leva o bloco `setup` com o que falta instalar.
  const pendingSetup = setupManager.status();
  if (pendingSetup) {
    setAuth("error", setupSummary(pendingSetup));
    return auth;
  }
  // Durante o aprovisionamento por QR não sondamos o RPC: o estado é waiting_qr.
  if (finishLinkPromise || linkStarting) return auth;
  if (loginAttempt) return loginAttempt;
  loginAttempt = (async () => {
    try {
      const acc = await cli.resolveAccount();
      if (!acc) {
        setAuth("logged_out", "conta Signal não ligada — faz login com QR");
        return auth;
      }
      await fetchContactsGroups({ syncIfEmpty: true });
      cliStopping = false;
      cancelSignalReconnect();
      setAuth("logged_in", "conta ligada via signal-cli");
      broadcastLogin();
    } catch (err) {
      if (isMissingBinary(err)) {
        setAuth("error", String(err?.message ?? err));
      } else {
        setAuth("error", String(err?.message ?? err));
      }
    } finally {
      loginAttempt = null;
    }
    return auth;
  })();
  return loginAttempt;
}

/** Inicia (ou devolve em cache) o aprovisionamento por QR. */
async function startQrLink() {
  if (auth.state === "logged_in") return null;
  if (linkUri && finishLinkPromise) return linkUri; // mesmo QR enquanto se espera
  if (linkStarting) return linkStarting;

  const gen = ++linkGeneration;
  setAuth("verifying", "a gerar o QR do Signal…");
  broadcastLogin();
  const starting = (async () => {
    let uri;
    try {
      uri = await cli.startLink();
    } catch (err) {
      if (gen === linkGeneration) {
        if (isMissingBinary(err)) {
          setAuth("error", String(err?.message ?? err));
        } else {
          setAuth("logged_out", `não foi possível gerar o QR: ${err?.message ?? err}`);
        }
        broadcastLogin();
      }
      return null;
    }
    if (gen !== linkGeneration) return null;
    linkUri = uri;
    setAuth("waiting_qr", "lê o QR no Signal (Definições → Dispositivos ligados) e aprova");
    broadcastLogin();

    finishLinkPromise = (async () => {
      try {
        await cli.finishLink(uri);
        if (gen !== linkGeneration) return;
        setAuth("verifying", "QR lido — a confirmar a ligação…");
        broadcastLogin();
        syncRequestedFor = "";
        await verifyAfterLink();
      } catch (err) {
        if (gen === linkGeneration) {
          if (isMissingBinary(err)) {
            setAuth("error", `signal-cli falhou durante a ligação: ${err?.message ?? err}`);
          } else {
            setAuth("logged_out", `ligação por QR não concluída: ${err?.message ?? err} — pede um QR novo`);
          }
          broadcastLogin();
        }
      } finally {
        if (gen === linkGeneration) {
          finishLinkPromise = null;
          linkUri = null;
        }
      }
    })();
    return uri;
  })();
  linkStarting = starting;
  starting.finally(() => {
    if (linkStarting === starting) linkStarting = null;
  });
  return starting;
}

function requireLoggedIn() {
  if (auth.state !== "logged_in") {
    throw new BridgeError("Signal ainda não ligado — abre a extensão e faz login com QR", 409);
  }
}

// ---- Media: bytes de anexos em cache na sessão (GET /media/:id) ----
const MEDIA_DIR = join(SESSION_DIR, "media");
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const EXT_BY_MIME = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "image/svg+xml": "svg", "image/avif": "avif", "video/mp4": "mp4",
};
const MIME_BY_EXT = Object.fromEntries(Object.entries(EXT_BY_MIME).map(([m, e]) => [e, m]));

function mediaFileFor(id, contentType) {
  const safe = String(id).replace(/[^A-Za-z0-9._-]/g, "_");
  const suffix = safe.includes(".") ? safe.split(".").pop() : "";
  const ext = EXT_BY_MIME[contentType] ?? (suffix && suffix.length <= 5 ? suffix : "bin");
  return join(MEDIA_DIR, `${safe}.${ext}`);
}

function cacheMedia(id, buffer, contentType) {
  try {
    mkdirSync(MEDIA_DIR, { recursive: true });
    writeFileSync(mediaFileFor(id, contentType), buffer);
  } catch (err) {
    console.error("[signal] não consegui guardar media em cache:", err?.message ?? err);
  }
}

function readCachedMedia(id) {
  try {
    for (const file of readdirSync(MEDIA_DIR)) {
      if (file.startsWith(`${String(id).replace(/[^A-Za-z0-9._-]/g, "_")}.`)) {
        const ext = file.split(".").pop();
        return { buffer: readFileSync(join(MEDIA_DIR, file)), contentType: MIME_BY_EXT[ext] ?? "application/octet-stream" };
      }
    }
  } catch { /* sem cache ainda */ }
  return null;
}

function findAttachmentMeta(id) {
  for (const list of messagesByConv.values()) {
    for (const m of list) {
      for (const a of m.attachments ?? []) {
        if (String(a.id ?? "") === String(id) || a.url?.endsWith(`/media/${encodeURIComponent(id)}`)) return a;
      }
    }
  }
  return null;
}

/**
 * Contexto que o `getAttachment` do signal-cli 0.14 exige (--recipient
 * para DMs = remetente; --group-id para grupos), derivado da mensagem
 * dona do anexo: externalId da conversa + registo autor (records).
 */
function findAttachmentContext(id) {
  for (const [externalId, list] of messagesByConv.entries()) {
    const msg = list.find((m) =>
      (m.attachments ?? []).some(
        (a) => String(a.id ?? "") === String(id) || a.url?.endsWith(`/media/${encodeURIComponent(id)}`),
      ),
    );
    if (!msg) continue;
    const isGroup = chats.get(externalId)?.isGroup ?? groups.has(externalId);
    if (isGroup) return { groupId: externalId };
    const rec = records.get(msg.id);
    const recipient = msg.side === "in" ? (rec?.authorId ?? rec?.authorNumber ?? null) : externalId;
    return recipient ? { recipient } : {};
  }
  return {};
}

const server = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  handlers: {
    setup: {
      install() {
        return setupManager.install();
      },
      async cancel() {
        await setupManager.cancel();
      },
    },
    auth: {
      async status() {
        const setup = setupManager.status();
        if (setup) {
          const s = setAuth("error", setupSummary(setup));
          return { ...s, setup };
        }
        const s = await ensureLoggedIn();
        if (s.state !== "logged_in") return s;
        const label = ownProfileName || cli.account || undefined;
        return label ? { ...s, accountLabel: String(label) } : s;
      },
      async qr() {
        const setup = setupManager.status();
        if (setup) {
          setAuth("error", setupSummary(setup));
          return null;
        }
        return startQrLink();
      },
      async cookie() {
        throw new BridgeError("o Signal liga-se por QR, não por cookie", 400);
      },
      async logout() {
        linkGeneration++;
        linkUri = null;
        linkStarting = null;
        finishLinkPromise = null;
        cliStopping = true;
        cancelSignalReconnect();
        cli.stop();
        setAuth("logged_out", "sessão terminada nesta bridge (a conta signal-cli nesta máquina mantém-se; para desligar de vez, remove o dispositivo no telemóvel)");
        ownProfileName = null; ownProfilePromise = null;
        contacts.clear(); contactAliases.clear(); avatarTried.clear(); groups.clear(); chats.clear(); messagesByConv.clear(); records.clear(); hiddenByConv.clear(); avatarUrls.clear();
        syncRequestedFor = "";
        saveStoreNow();
        return auth;
      },
    },
    async conversations() {
      await ensureLoggedIn();
      if (auth.state !== "logged_in") return [];
      // Conversas novas (ex.: primeira mensagem de um DM) sem avatar: tenta
      // uma vez em segundo plano; o URL aparece no próximo sync da app.
      for (const [eid, c] of chats) {
        if (!c.avatarUrl && !avatarUrls.has(eid) && !avatarTried.has(eid)) {
          void cacheContactAvatar(eid, null, { isGroup: Boolean(c.isGroup) }).catch(() => {});
        }
      }
      let changed = false;
      for (const [id, name] of groups) {
        if (!chats.has(id)) { rememberChat(id, name, true, 0, ""); changed = true; }
      }
      for (const [number, name] of contacts) {
        if (!chats.has(number)) { rememberChat(number, name, false, 0, "", { avatarUrl: avatarUrls.get(number) }); changed = true; }
      }
      if (changed) scheduleSave();
      return [...chats.entries()]
        .map(([externalId, c]) => {
          // Preview = última mensagem visível (a guardada no chat pode ser
          // anterior a um delete/hide posterior).
          let preview = c.preview;
          const list = messagesByConv.get(externalId) ?? [];
          for (let i = list.length - 1; i >= 0; i--) {
            const m = list[i];
            if (!m || m.deleted || hiddenByConv.get(externalId)?.has(m.id)) continue;
            const text = m.text?.trim();
            if (text && text !== "[mensagem apagada]") { preview = text; break; }
            if (m.attachments?.length) { preview = `📎 ${m.attachments[0].name}`; break; }
          }
          return buildConversation({
            providerId: PROVIDER_ID,
            externalId,
            platformId: "signal",
            platformName: PLATFORM_NAME,
            title: c.title,
            kind: c.isGroup ? "group" : "dm",
            unread: c.unread,
            ts: c.ts || Date.now(),
            preview,
            avatarUrl: c.avatarUrl ?? avatarUrls.get(externalId),
            encryptionNote: "E2EE Signal",
          });
        })
        .sort((a, b) => b.sortKey - a.sortKey);
    },
    async messages(externalId) {
      await ensureLoggedIn();
      // Nome do perfil próprio para resolver citações minhas já históricas.
      await ensureOwnProfileName();
      const hidden = hiddenByConv.get(externalId);
      return (messagesByConv.get(externalId) ?? [])
        .filter((m) => !hidden?.has(m.id))
        .map((m) => presentMessage(m, externalId));
    },
    async getMedia(id) {
      const cached = readCachedMedia(id);
      if (cached) return cached;
      await ensureLoggedIn();
      if (auth.state !== "logged_in") return null;
      try {
        const result = await cli.getAttachment(id, findAttachmentContext(id));
        // signal-cli 0.14: JsonAttachmentData { data } (sem contentType —
        // o mime vem dos metadados guardados com a mensagem).
        const dataBase64 = result?.data ?? result?.dataBase64 ?? null;
        if (!dataBase64) return null;
        const meta = findAttachmentMeta(id);
        const contentType = result?.contentType ?? result?.mimeType ?? meta?.mimeType ?? "application/octet-stream";
        const buffer = Buffer.from(dataBase64, "base64");
        cacheMedia(id, buffer, contentType);
        return { buffer, contentType, filename: meta?.name };
      } catch (err) {
        // RPC indisponível: a app degrada para o chip de metadados — nunca rebentar.
        console.error("[signal] download de anexo falhou:", err?.message ?? err);
        return null;
      }
    },
    async send(body) {
      await ensureLoggedIn();
      requireLoggedIn();
      const externalId = body.conversationId?.includes(":")
        ? body.conversationId.slice(body.conversationId.indexOf(":") + 1)
        : body.conversationId;
      const isGroup = chats.get(externalId)?.isGroup ?? groups.has(externalId);
      let record = null;
      if (body.replyTo) {
        record = findRecord({
          id: body.replyTo.id,
          text: body.replyTo.text,
          author: body.replyTo.author,
          externalId,
        });
        if (!record) {
          throw new BridgeError("mensagem citada não encontrada nesta sessão — não consigo fazer reply", 404);
        }
        if (record.externalId !== externalId) {
          throw new BridgeError("a mensagem citada pertence a outra conversa", 400);
        }
      }

      // Anexos com bytes (base64): valida, guarda em cache local (para a
      // mensagem devolvida ter url servível) e envia ao signal-cli como
      // data URIs RFC2397. Anexos só-metadados são ignorados (sem bytes,
      // nada para enviar) — o texto segue normalmente.
      const sentAttachments = [];
      const dataUris = [];
      for (const a of body.attachments ?? []) {
        if (!a?.dataBase64) continue;
        const mimeType = a.mimeType ?? a.contentType ?? "application/octet-stream";
        const buffer = Buffer.from(a.dataBase64, "base64");
        if (buffer.length > MAX_IMAGE_BYTES) {
          throw new BridgeError("imagem demasiado grande (máx. 10 MB)", 400);
        }
        const name = String(a.name ?? "imagem").replace(/[;\r\n]/g, "_");
        dataUris.push(`data:${mimeType};filename=${name};base64,${a.dataBase64}`);
        const mediaId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        cacheMedia(mediaId, buffer, mimeType);
        sentAttachments.push({
          name,
          meta: a.meta ?? `${mimeType.split("/").pop()?.toUpperCase() ?? "FILE"} · ${Math.max(1, Math.round(buffer.length / 1024))} KB`,
          kind: mimeType.startsWith("image/") ? "image" : "file",
          mimeType,
          sizeBytes: buffer.length,
          ...(a.width != null ? { width: Number(a.width) } : {}),
          ...(a.height != null ? { height: Number(a.height) } : {}),
          id: mediaId,
          url: `/media/${mediaId}`,
        });
      }

      if (body.attachments?.length && !dataUris.length && !body.text) {
        // Anexos sem bytes (ex.: Retry depois de reiniciar a app, onde os
        // bytes são descartados ao persistir): nunca entregar mensagem vazia.
        throw new BridgeError("anexos sem dados — os bytes perderam-se ao reiniciar; anexa outra vez", 400);
      }

      const result = await cli.sendMessage({
        ...(isGroup ? { groupId: externalId } : { recipient: [externalId] }),
        message: body.text ?? "",
        ...(dataUris.length ? { attachments: dataUris } : {}),
        // signal-cli exige quoteAuthor (identificador, não nome) + quoteMessage
        // sempre que quoteTimestamp está presente — sem eles rebenta com
        // "Quote author parameter is missing".
        ...(record
          ? {
              quoteTimestamp: record.signalTs,
              quoteAuthor: record.authorNumber ?? record.authorId,
              quoteMessage: record.messageText ?? body.replyTo?.text ?? "",
            }
          : {}),
      });
      const ts = Number(result?.timestamp ?? result?.result?.timestamp ?? Date.now());
      const message = buildMessage({
        id: `${externalId}:${ts}`,
        conversationId: `${PROVIDER_ID}:${externalId}`,
        side: "out",
        authorName: ownDisplayName(),
        text: body.text ?? "",
        ts,
        platformName: PLATFORM_NAME,
        status: "sent",
        replyTo: record
          ? {
              id: record.id,
              author: record.side === "out" ? ownDisplayName() : (record.authorName ?? body.replyTo.author),
              ...(record.side === "out" ? { authorIsYou: true } : {}),
              text: record.messageText ?? body.replyTo.text,
            }
          : body.replyTo,
        attachments: sentAttachments.length ? sentAttachments : undefined,
      });
      const stored = applyNormalized(
        {
          externalId,
          title: chats.get(externalId)?.title ?? externalId,
          isGroup,
          authorId: cli.account,
          authorNumber: cli.account,
          message,
        },
        { broadcastIt: false },
      );
      return stored;
    },
    async edit(body) {
      await ensureLoggedIn();
      requireLoggedIn();
      const text = body?.text ?? "";
      if (!String(text).trim()) throw new BridgeError("texto vazio", 400);
      const { rec, msg } = ownOutgoingRecord(body);
      const isGroup = chats.get(rec.externalId)?.isGroup ?? groups.has(rec.externalId);
      // signal-cli: editar = `send` com editTimestamp = ts da mensagem original.
      await cli.editMessage({
        ...(isGroup ? { groupId: rec.externalId } : { recipient: [rec.externalId] }),
        message: text,
        editTimestamp: rec.signalTs,
      });
      msg.text = text;
      msg.edited = true;
      broadcast("message.updated", { conversationId: msg.conversationId, message: msg });
      scheduleSave();
      return msg;
    },
    async delete(body) {
      await ensureLoggedIn();
      requireLoggedIn();
      const { rec, msg } = ownOutgoingRecord(body);
      const isGroup = chats.get(rec.externalId)?.isGroup ?? groups.has(rec.externalId);
      // signal-cli: método `remoteDelete` (só mensagens próprias; em grupo,
      // recipients vazio + groupIds com o grupo).
      await cli.remoteDelete({
        targetTimestamp: rec.signalTs,
        recipients: isGroup ? [] : [rec.externalId],
        groupIds: isGroup ? [rec.externalId] : [],
        noteToSelf: false,
      });
      msg.text = "[mensagem apagada]";
      msg.deleted = true;
      msg.attachments = undefined;
      msg.reactions = undefined;
      broadcast("message.updated", { conversationId: msg.conversationId, message: msg });
      scheduleSave();
      return { ok: true };
    },
    async react(body) {
      await ensureLoggedIn();
      requireLoggedIn();
      const targetId = body.messageId ?? body.id ?? "";
      const rec = targetId ? records.get(targetId) : findRecord({ text: body.text ?? null, author: body.author ?? null });
      if (!rec) throw new BridgeError("mensagem desconhecida nesta sessão", 404);
      const isGroup = chats.get(rec.externalId)?.isGroup ?? false;
      const emoji = body.reaction ?? body.emoji ?? "";
      await cli.sendReaction({
        ...(isGroup ? { groupId: rec.externalId } : { recipient: [rec.externalId] }),
        emoji,
        targetAuthor: rec.authorNumber ?? rec.authorId,
        targetTimestamp: rec.signalTs,
      });
      const msg = (messagesByConv.get(rec.externalId) ?? []).find((m) => m.id === targetId);
      if (msg) beginReaction(msg, emoji);
      return { ok: true };
    },
    /**
     * Typing de SAÍDA: a app avisa quando eu estou a escrever aqui, para o
     * contacto ver o indicador no Signal. Fire-and-forget por contrato: a app
     * engole falhas, e aqui um erro do signal-cli só é registado (nunca
     * transforma escrever numa ação que falha). START sem `stop` expira ao
     * fim de 15s no destinatário; a app refresca/parar explicitamente.
     */
    async typing(body) {
      const raw = String(body?.conversationId ?? body?.externalId ?? "");
      const stripped = raw.startsWith(`${PROVIDER_ID}:`)
        ? raw.slice(PROVIDER_ID.length + 1)
        : raw.includes(":")
          ? raw.slice(raw.indexOf(":") + 1)
          : raw;
      const externalId = contactAliases.get(stripped) ?? stripped;
      if (!externalId) throw new BridgeError("conversationId é obrigatório", 400);
      await ensureLoggedIn();
      if (auth.state !== "logged_in") return { ok: true };
      const isGroup = chats.get(externalId)?.isGroup ?? groups.has(externalId);
      const stop = body?.typing === false;
      try {
        await cli.sendTyping({
          ...(isGroup ? { groupId: externalId } : { recipient: [externalId] }),
          ...(stop ? { stop: true } : {}),
        });
      } catch (err) {
        console.error("[signal] sendTyping falhou:", err?.message ?? err);
      }
      return { ok: true };
    },
    /**
     * Confirmação de leitura de SAÍDA (Bridge v1.4): o recibo do signal-cli
     * vai ao AUTOR de cada mensagem (sendReceipt sem parâmetro de grupo —
     * ver rpc.mjs). Em DM o autor é o interlocutor; em grupo agrupa-se por
     * autor. Ids são `<externalId>:<ts>` (normalize.mjs): o ts vem do registo
     * da mensagem (fallback: sufixo do id). Fire-and-forget como o typing:
     * erro do signal-cli só é registado, nunca propagado como falha da leitura.
     */
    async read(body) {
      const raw = String(body?.conversationId ?? body?.externalId ?? "");
      const stripped = raw.startsWith(`${PROVIDER_ID}:`)
        ? raw.slice(PROVIDER_ID.length + 1)
        : raw.includes(":")
          ? raw.slice(raw.indexOf(":") + 1)
          : raw;
      const externalId = contactAliases.get(stripped) ?? stripped;
      if (!externalId) throw new BridgeError("conversationId é obrigatório", 400);
      await ensureLoggedIn();
      if (auth.state !== "logged_in") return { ok: true };
      const isGroup = chats.get(externalId)?.isGroup ?? groups.has(externalId);
      const byAuthor = new Map(); // autor -> Set<timestamp>
      for (const rawId of Array.isArray(body?.messageIds) ? body.messageIds : []) {
        const id = String(rawId);
        const rec = records.get(id);
        const ts = rec?.signalTs ?? Number(id.split(":").pop());
        if (!Number.isFinite(ts) || ts <= 0) continue;
        const authorRaw = rec?.authorNumber ?? rec?.authorId ?? (isGroup ? null : externalId);
        if (!authorRaw || authorRaw === cli.account) continue;
        const author = contactAliases.get(String(authorRaw)) ?? String(authorRaw);
        if (!byAuthor.has(author)) byAuthor.set(author, new Set());
        byAuthor.get(author).add(ts);
      }
      for (const [author, timestamps] of byAuthor) {
        try {
          await cli.sendReceipt({ recipient: author, targetTimestamp: [...timestamps], type: "read" });
        } catch (err) {
          console.error("[signal] sendReceipt falhou:", err?.message ?? err);
        }
      }
      return { ok: true };
    },
    async hide(body) {
      const raw = String(body.conversationId ?? body.externalId ?? "");
      const externalId = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1) : raw;
      const messageId = body.messageId;
      if (!externalId || !messageId)
        throw new BridgeError("conversationId e messageId são obrigatórios", 400);
      const set = hiddenByConv.get(externalId) ?? new Set();
      set.add(messageId);
      capSet(set, MAX_HIDDEN_IDS_PER_CONV);
      hiddenByConv.set(externalId, set);
      messagesByConv.set(externalId, (messagesByConv.get(externalId) ?? []).filter((m) => m.id !== messageId));
      records.delete(messageId);
      scheduleSave();
      return { ok: true };
    },
  },
});

function beginReaction(msg, emoji) {
  msg.reactions = emoji ? [emoji] : undefined;
  broadcast("message.updated", { conversationId: msg.conversationId, message: msg });
  scheduleSave();
}

const broadcast = server.broadcast;

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  cliStopping = true;
  cancelSignalReconnect();
  saveStoreNow();
  cli.stop();
  // Mantém o timer ref para dar tempo ao taskkill do signal-cli antes de sair.
  setTimeout(() => process.exit(0), 250);
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
// O supervisor Rust mantém o stdin aberto enquanto a app está viva. Se o pai
// morrer (crash/kill forçado), o EOF no stdin fecha a bridge e o tree-kill do
// cli.stop() liberta o lock do signal-cli em vez de deixar um órfão preso.
process.stdin.on("end", shutdown);
process.stdin.on("close", shutdown);
process.stdin.on("error", shutdown);

server.listen();
console.log(`[signal] bridge experimental em http://127.0.0.1:${PORT} (requer signal-cli >= 0.14; sessão em ${SESSION_DIR}; pid=${process.pid} caps=${CAPABILITIES.join(",")})`);
