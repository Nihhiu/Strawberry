// Strawberry — bridge Signal (experimental) sobre o signal-cli (modo jsonRpc).
//
// Estado: EXPERIMENTAL. Requer signal-cli >= 0.14 instalado no PATH (ou
// SIGNAL_CLI_BIN) — ver README.md. Sem conta ligada, /auth/status devolve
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
  normalizeEnvelope,
  syncContactsOf,
  syncGroupsOf,
  typingOf,
} from "./normalize.mjs";
import { createSignalCli } from "./rpc.mjs";

const PORT = Number(process.env.PORT ?? 8792);
const HERE = dirname(fileURLToPath(import.meta.url));
const SESSION_DIR = process.env.SIGNAL_SESSION_DIR ?? join(HERE, "session");
const STORE_PATH = join(SESSION_DIR, "bridge-store.json");

let auth = { state: "logged_out", detail: "conta Signal não ligada — faz login com QR" };
let loginAttempt = null;
let linkUri = null; // URI de aprovisionamento em curso (cache enquanto finishLink espera)
let linkStarting = null;
let finishLinkPromise = null;
let linkGeneration = 0;
let syncRequestedFor = "";
let syncRequestedAt = 0;

const contacts = new Map(); // number/uuid -> nome
const groups = new Map(); // groupId -> nome (string)
const chats = new Map(); // externalId -> {title,isGroup,unread,ts,preview}
const messagesByConv = new Map(); // externalId -> Message[]
const records = new Map(); // message.id -> {externalId, signalTs, authorId, authorNumber, authorName}
const hiddenByConv = new Map(); // externalId -> Set<messageId> ocultadas pelo utilizador (não voltam no sync)
const avatarUrls = new Map(); // externalId -> /media/avatar-<hash> (bytes já descarregados pelo signal-cli)

// ---- Persistência local (sessão/bridge-store.json, como o WhatsApp) ----
// O signal-cli não reenvia histórico ao religar: sem isto, reiniciar a
// bridge perdia as conversas já recebidas.
function loadStore() {
  try {
    if (!existsSync(STORE_PATH)) return;
    const store = JSON.parse(readFileSync(STORE_PATH, "utf8"));
    for (const [k, v] of Object.entries(store.contacts ?? {})) contacts.set(k, String(v));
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
      const list = messagesByConv.get(ext);
      if (list) messagesByConv.set(ext, list.filter((m) => !set.has(m.id)));
    }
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

function applyNormalized(norm, { broadcastIt = true } = {}) {
  if (hiddenByConv.get(norm.externalId)?.has(norm.message.id)) return norm.message;
  const sortTs = Number(norm.message.id.split(":").pop()) || Date.now();
  const list = messagesByConv.get(norm.externalId) ?? [];
  const existingIdx = list.findIndex((m) => m.id === norm.message.id);
  let stored;
  if (existingIdx >= 0) {
    stored = { ...list[existingIdx], ...norm.message };
    list[existingIdx] = stored;
    broadcast("message.updated", { conversationId: norm.message.conversationId, message: stored });
  } else {
    stored = norm.message;
    list.push(stored);
    messagesByConv.set(norm.externalId, list.slice(-100));
    rememberChat(
      norm.externalId,
      norm.title,
      norm.isGroup,
      sortTs,
      norm.message.text || (norm.message.attachments?.length ? `📎 ${norm.message.attachments[0].name}` : ""),
      { incoming: norm.message.side === "in" },
    );
    if (broadcastIt) {
      broadcast("message.created", { conversationId: norm.message.conversationId, message: stored });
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

function findRecord({ text, author } = {}) {
  for (const [id, rec] of records) {
    const msg = (messagesByConv.get(rec.externalId) ?? []).find((x) => x.id === id);
    if (!msg) continue;
    if (text != null && msg.text !== text) continue;
    if (author != null && msg.authorName !== author && rec.authorNumber !== author && rec.authorId !== author) continue;
    return { id, ...rec };
  }
  return null;
}

const cli = createSignalCli({
  onNotify(params) {
    // Sincronização inicial do telemóvel (contactos/grupos) após um link novo.
    for (const c of syncContactsOf(params)) {
      const id = contactIdOf(c);
      if (id) contacts.set(id, contactName(c));
    }
    for (const g of syncGroupsOf(params)) {
      const id = g?.id ?? g?.groupId;
      if (id) groups.set(id, g.name ?? g.title ?? "Grupo Signal");
    }
    const typing = typingOf(params);
    if (typing) {
      broadcast("typing", {
        conversationId: `${PROVIDER_ID}:${typing.externalId}`,
        typing: typing.typing,
      });
      return;
    }
    const norm = normalizeEnvelope(params, {
      names: contacts,
      groups,
      myNumber: cli.account,
      myName: ownDisplayName(),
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
    applyNormalized(norm);
  },
});

function ownDisplayName() {
  const info = cli.accountInfo;
  return info?.profileName ?? info?.name ?? info?.displayName ?? "Marina Silva";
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

function cacheContactAvatar(externalId, contact) {
  try {
    const candidates = [contact?.number, contact?.uuid, contact?.aci, externalId].filter(Boolean);
    for (const cand of candidates) {
      const fileName = `contact-${String(cand).replace(/[^A-Za-z0-9+._-]/g, "_")}`;
      const path = join(signalDataDir(), "avatars", fileName);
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
      return url;
    }
  } catch (err) {
    console.error("[signal] avatar do contacto falhou:", err?.message ?? err);
  }
  return undefined;
}

async function fetchListsOnce() {
  const list = (await cli.listContacts()) ?? [];
  const contactList = Array.isArray(list) ? list : (list.contacts ?? []);
  for (const c of contactList) {
    const id = contactIdOf(c);
    if (id) {
      contacts.set(id, contactName(c));
      cacheContactAvatar(id, c);
    }
  }
  const grp = (await cli.listGroups()) ?? [];
  const groupList = Array.isArray(grp) ? grp : (grp.groups ?? []);
  for (const g of groupList) {
    const id = g?.id ?? g?.groupId;
    if (id) groups.set(id, g.name ?? g.title ?? "Grupo Signal");
  }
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

/** Completa a verificação pós-link: contactos/grupos + estado logged_in. */
async function verifyAfterLink() {
  await cli.resolveAccount();
  await fetchContactsGroups({ syncIfEmpty: true });
  setAuth("logged_in", "conta ligada via signal-cli");
  broadcastLogin();
  scheduleSave();
  return auth;
}

async function ensureLoggedIn() {
  if (auth.state === "logged_in") return auth;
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
      setAuth("logged_in", "conta ligada via signal-cli");
      broadcastLogin();
    } catch (err) {
      if (isMissingBinary(err)) {
        setAuth("error", `signal-cli não encontrado. Instala o signal-cli >= 0.14 (ver README desta bridge): ${err.message}`);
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
          setAuth("error", `signal-cli não encontrado. Instala o signal-cli >= 0.14 (ver README desta bridge): ${err.message}`);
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
    auth: {
      async status() {
        return ensureLoggedIn();
      },
      async qr() {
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
        cli.stop();
        setAuth("logged_out", "sessão terminada nesta bridge (a conta signal-cli nesta máquina mantém-se; para desligar de vez, remove o dispositivo no telemóvel)");
        contacts.clear(); groups.clear(); chats.clear(); messagesByConv.clear(); records.clear(); hiddenByConv.clear(); avatarUrls.clear();
        syncRequestedFor = "";
        saveStoreNow();
        return auth;
      },
    },
    async conversations() {
      await ensureLoggedIn();
      if (auth.state !== "logged_in") return [];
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
      const hidden = hiddenByConv.get(externalId);
      return (messagesByConv.get(externalId) ?? []).filter((m) => !hidden?.has(m.id));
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
      const record = body.replyTo ? findRecord(body.replyTo) : null;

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
        ...(record ? { quoteTimestamp: record.signalTs } : {}),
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
        replyTo: body.replyTo,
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
    async edit() {
      throw new BridgeError("o Signal não suporta editar mensagens enviadas", 501);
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
    async hide(body) {
      const raw = String(body.conversationId ?? body.externalId ?? "");
      const externalId = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1) : raw;
      const messageId = body.messageId;
      if (!externalId || !messageId)
        throw new BridgeError("conversationId e messageId são obrigatórios", 400);
      const set = hiddenByConv.get(externalId) ?? new Set();
      set.add(messageId);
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
  saveStoreNow();
  cli.stop();
  setTimeout(() => process.exit(0), 150).unref?.();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

server.listen();
console.log(`[signal] bridge experimental em http://127.0.0.1:${PORT} (requer signal-cli >= 0.14; sessão em ${SESSION_DIR})`);
