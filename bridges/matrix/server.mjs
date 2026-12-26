// Strawberry — Matrix Bridge (Client-Server API v3)
//
// Corre com uma das duas formas de autenticação:
//   MATRIX_ACCESS_TOKEN=... MATRIX_USER_ID=@marina:matrix.org node bridges/matrix/server.mjs
//   MATRIX_PASSWORD=...   MATRIX_USER_ID=@marina:matrix.org node bridges/matrix/server.mjs   (faz login)
// Porta 8789. Na app: Extensões → "Matrix" → Ligar.
//
// Variáveis:
//   MATRIX_HOMESERVER_URL (default https://matrix.org)
//   MATRIX_USER_ID        (obrigatório) ex.: @marina:matrix.org
//   MATRIX_ACCESS_TOKEN   ou MATRIX_PASSWORD
//   PORT                  (default 8789)

import { BridgeError, createBridgeServer } from "../common/bridge-server.mjs";
import { buildConversation, buildMessage, formatAttachmentMeta } from "../common/normalize.mjs";

const PROVIDER_ID = "com.strawberry.matrix";
const PORT = process.env.PORT ? Number(process.env.PORT) : 8789;
const HOMESERVER = (process.env.MATRIX_HOMESERVER_URL ?? "https://matrix.org").replace(/\/$/, "");
const USER_ID = process.env.MATRIX_USER_ID ?? "";
const CAPABILITIES = ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups"];

if (!USER_ID) {
  console.error("Em falta MATRIX_USER_ID (ex.: @marina:matrix.org).");
  process.exit(1);
}

let accessToken = process.env.MATRIX_ACCESS_TOKEN ?? "";

async function matrix(path, { method = "GET", body } = {}) {
  const res = await fetch(`${HOMESERVER}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new BridgeError(
      `Matrix ${method} ${path} falhou (${res.status}): ${data.error ?? data.errcode ?? "erro"}`,
      res.status,
    );
  }
  return data;
}

/** Upload de media para o homeserver: devolve o URI mxc:// (spec media v3). */
async function uploadMedia(buffer, contentType, filename) {
  const res = await fetch(
    `${HOMESERVER}/_matrix/media/v3/upload?filename=${encodeURIComponent(filename)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": contentType || "application/octet-stream",
      },
      body: buffer,
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.content_uri) {
    throw new BridgeError(
      `Matrix upload falhou (${res.status}): ${data.error ?? data.errcode ?? "sem content_uri"}`,
      res.status,
    );
  }
  return data.content_uri;
}

async function ensureLogin() {
  if (accessToken) return;
  const password = process.env.MATRIX_PASSWORD ?? "";
  if (!password) {
    throw new Error(
      "Em falta MATRIX_ACCESS_TOKEN ou MATRIX_PASSWORD para a bridge Matrix.",
    );
  }
  const data = await fetch(`${HOMESERVER}/_matrix/client/v3/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "m.login.password",
      identifier: { type: "m.id.user", user: USER_ID },
      password,
      initial_device_display_name: "Strawberry Bridge",
    }),
  }).then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Login Matrix falhou (${r.status}): ${j.error ?? "credenciais?"}`);
    return j;
  });
  accessToken = data.access_token;
}

// Estado: salas conhecidas, mensagens recentes e índice de membros.
const rooms = new Map(); // roomId -> {name, kind, ts, preview, unread, members: Map<userId, displayname>}
const messagesByRoom = new Map(); // roomId -> Message[]
const messageIndex = new Map(); // messageId normalizado -> {roomId, eventId}
let syncToken = null;
let started = false;

function fullRoomId(roomId) {
  return `${PROVIDER_ID}:${roomId}`;
}

function roomState(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = { name: roomId, kind: "dm", ts: Date.now(), preview: "", unread: 0, members: new Map() };
    rooms.set(roomId, room);
  }
  return room;
}

function displayName(room, userId) {
  if (userId === USER_ID) return "Marina Silva";
  return room?.members.get(userId) ?? userId.split(":")[0].replace(/^@/, "");
}

function attachmentOf(content) {
  const name =
    content.filename ??
    (content.msgtype === "m.image"
      ? "imagem"
      : content.msgtype === "m.video"
        ? "vídeo"
        : content.msgtype === "m.audio"
          ? "áudio"
          : content.msgtype === "m.file"
            ? "ficheiro"
            : null);
  if (!name) return undefined;
  const mime = content.info?.mimetype;
  // Estruturados (v1.2): kind por msgtype/mime + duração (info.duration, ms
  // no Matrix) para a app mostrar player em m.audio.
  const kind =
    content.msgtype === "m.image" || mime?.startsWith("image/")
      ? "image"
      : content.msgtype === "m.audio" || mime?.startsWith("audio/")
        ? "audio"
        : "file";
  return {
    name: String(name),
    meta: formatAttachmentMeta(mime, content.info?.size),
    kind,
    ...(mime ? { mimeType: mime } : {}),
    ...(content.info?.size != null ? { sizeBytes: content.info.size } : {}),
    ...(content.info?.duration != null ? { durationMs: content.info.duration } : {}),
  };
}

function normalizeEvent(roomId, event) {
  const room = roomState(roomId);
  const content = event.content ?? {};
  const ts = event.origin_server_ts ?? Date.now();
  const relates = content["m.relates_to"];
  const isReplace = relates?.rel_type === "m.replace";
  const replacement = isReplace ? (content["m.new_content"] ?? {}) : null;
  const body = replacement?.body ?? content.body ?? "";
  const attachment = attachmentOf(replacement ?? content);
  const side = event.sender === USER_ID ? "out" : "in";
  const normalized = buildMessage({
    // Edições (m.replace) chegam como evento novo que aponta ao original:
    // normalizamos para o id do original para a app fazer update, não create.
    id: `${roomId}:${isReplace ? relates.event_id : event.event_id}`,
    conversationId: fullRoomId(roomId),
    side,
    authorName: displayName(room, event.sender),
    text: String(body).replace(/^\*\s*/, ""),
    ts,
    platformName: "Matrix",
    status: side === "out" ? "delivered" : "received",
    edited: isReplace || undefined,
    replyTo:
      relates?.rel_type === "m.in_reply_to" && relates["m.in_reply_to"]?.event_id
        ? findReply(roomId, relates["m.in_reply_to"].event_id)
        : undefined,
    attachments: attachment ? [attachment] : undefined,
  });
  if (!isReplace) messageIndex.set(normalized.id, { roomId, eventId: event.event_id });
  return normalized;
}

function findReply(roomId, eventId) {
  const target = (messagesByRoom.get(roomId) ?? []).find((m) => m.id === `${roomId}:${eventId}`);
  return target ? { id: target.id, author: target.authorName, text: target.text } : undefined;
}

const MAX_MESSAGES_PER_ROOM = 100;
function storeRoomMessages(roomId, list) {
  if (list.length <= MAX_MESSAGES_PER_ROOM) {
    messagesByRoom.set(roomId, list);
    return list;
  }
  const dropped = list.slice(0, list.length - MAX_MESSAGES_PER_ROOM);
  const kept = list.slice(-MAX_MESSAGES_PER_ROOM);
  // Índice eventId só serve mensagens ainda visíveis na janela da sala.
  for (const m of dropped) messageIndex.delete(m.id);
  messagesByRoom.set(roomId, kept);
  return kept;
}

function ingest(roomId, normalized, { isNewEvent }) {
  const list = messagesByRoom.get(roomId) ?? [];
  const at = list.findIndex((m) => m.id === normalized.id);
  const isUpdate = at >= 0;
  if (isUpdate) {
    list[at] = normalized;
  } else {
    list.push(normalized);
  }
  storeRoomMessages(roomId, list);

  const room = roomState(roomId);
  room.preview = normalized.text;
  room.ts = Date.now();
  if (isNewEvent && at < 0 && normalized.side === "in") room.unread += 1;
  if (isNewEvent && normalized.side === "in") {
    bridge.broadcast({
      type: isUpdate ? "message.updated" : "message.created",
      conversationId: roomId,
      message: normalized,
    });
  }
}

function applySyncState(roomId, joined) {
  const room = roomState(roomId);
  for (const ev of joined.state?.events ?? []) {
    if (ev.type === "m.room.name" && ev.content?.name) room.name = ev.content.name;
    if (ev.type === "m.room.canonical_alias" && ev.content?.alias && room.name === roomId)
      room.name = ev.content.alias;
    if (ev.type === "m.room.member" && ev.content?.membership === "join") {
      room.members.set(ev.state_key, ev.content.displayname ?? ev.state_key);
    }
  }
  const memberCount = room.members.size;
  room.kind = memberCount > 2 ? "group" : room.kind;
  room.unread = joined.unread_notifications?.notification_count ?? room.unread;
  // Nome da DM: displayname do outro membro quando só há 2.
  if (memberCount === 2) {
    for (const [userId, name] of room.members) {
      if (userId !== USER_ID) room.name = name;
    }
  }
}

async function syncOnce(timeoutMs = 30000) {
  const params = new URLSearchParams({ timeout: String(timeoutMs) });
  if (syncToken) params.set("since", syncToken);
  else params.set("full_state", "true");
  const data = await matrix(`/_matrix/client/v3/sync?${params}`);
  syncToken = data.next_batch ?? syncToken;

  const joined = data.rooms?.join ?? {};
  for (const [roomId, roomData] of Object.entries(joined)) {
    applySyncState(roomId, roomData);
    const room = roomState(roomId);
    for (const ev of roomData.timeline?.events ?? []) {
      if (ev.type === "m.room.member" && ev.content?.membership === "join") {
        room.members.set(ev.state_key, ev.content.displayname ?? ev.state_key);
      }
      if (ev.type !== "m.room.message") continue;
      ingest(roomId, normalizeEvent(roomId, ev), { isNewEvent: !syncTokenWasUnsetAtStart });
    }
    // Typing de outras pessoas na sala.
    const typing = (roomData.ephemeral?.events ?? []).find((e) => e.type === "m.typing");
    const someoneElse = (typing?.content?.user_ids ?? []).some((u) => u !== USER_ID);
    bridge.broadcast({ type: "typing", conversationId: roomId, typing: Boolean(someoneElse) });
  }
}

// syncTokenWasUnsetAtStart: no primeiro sync (full_state) não marcamos
// histórico como "novo" — só emissões futuras contam como unread/created.
let syncTokenWasUnsetAtStart = false;

async function syncLoop() {
  await ensureLogin();
  for (;;) {
    syncTokenWasUnsetAtStart = !syncToken;
    try {
      await syncOnce();
    } catch (err) {
      console.error("[matrix] sync falhou, a tentar outra vez em 3s:", err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

let txnSeq = 0;
function txnId(prefix) {
  return `${prefix}-${Date.now()}-${++txnSeq}`;
}

function lookup(input) {
  return messageIndex;
}

const bridge = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  onListen: (p) => console.log(`Strawberry Matrix Bridge em http://127.0.0.1:${p} (homeserver ${HOMESERVER})`),
  handlers: {
    async conversations() {
      if (!started) {
        started = true;
        void syncLoop();
        // Espera curta pela primeira sync para devolver salas já populadas.
        for (let i = 0; i < 20 && rooms.size === 0; i++) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      return [...rooms.entries()].map(([roomId, room]) =>
        buildConversation({
          providerId: PROVIDER_ID,
          externalId: roomId,
          platformId: "matrix",
          platformName: "Matrix",
          title: room.name,
          subtitle: room.kind === "group" ? "Matrix · grupo" : "Matrix",
          kind: room.kind,
          unread: room.unread,
          ts: room.ts,
          preview: room.preview,
          encryptionNote: "Via Matrix",
        }),
      );
    },
    async messages(externalId) {
      const cached = messagesByRoom.get(externalId) ?? [];
      if (cached.length > 0) return cached;
      // Backfill único via /messages (histórico recente da sala).
      try {
        const data = await matrix(
          `/rooms/${encodeURIComponent(externalId)}/messages?dir=b&limit=50`,
        );
        const events = [...(data.chunk ?? [])].reverse();
        for (const ev of events) {
          if (ev.type === "m.room.message") ingest(externalId, normalizeEvent(externalId, ev), { isNewEvent: false });
        }
        return messagesByRoom.get(externalId) ?? [];
      } catch {
        return cached;
      }
    },
    async send(body) {
      const roomId = String(body.conversationId ?? "");
      const text = String(body.text ?? "").trim();
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];
      if (!text && attachments.length === 0) throw new BridgeError("Texto vazio.", 400);

      // v1.2: replyTo.id primeiro; fallback preview só para clientes antigos.
      let relatesTo;
      if (body.replyTo) {
        const direct = body.replyTo.id ? messageIndex.get(String(body.replyTo.id))?.eventId : undefined;
        let eventId = direct;
        if (!eventId) {
          const list = messagesByRoom.get(roomId) ?? [];
          const target = [...list]
            .reverse()
            .find((m) => m.text === body.replyTo.text && m.authorName === body.replyTo.author);
          eventId = target ? messageIndex.get(target.id)?.eventId : undefined;
        }
        if (eventId) relatesTo = { "m.in_reply_to": { event_id: eventId } };
      }

      async function postMessage(content) {
        const result = await matrix(
          `/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(txnId("send"))}`,
          { method: "PUT", body: content },
        );
        return result.event_id;
      }

      function record(eventId, msgText, atts) {
        const normalized = buildMessage({
          id: `${roomId}:${eventId}`,
          conversationId: fullRoomId(roomId),
          side: "out",
          authorName: "Marina Silva",
          text: msgText,
          ts: Date.now(),
          platformName: "Matrix",
          replyTo: body.replyTo,
          attachments: atts,
        });
        messageIndex.set(normalized.id, { roomId, eventId });
        const list = messagesByRoom.get(roomId) ?? [];
        list.push(normalized);
        storeRoomMessages(roomId, list);
        const room = roomState(roomId);
        room.preview = msgText;
        room.ts = Date.now();
        return normalized;
      }

      if (attachments.length > 0) {
        // Bridge v1.2/M1b: upload mxc:// + evento m.image/m.audio/m.video/m.file.
        // Cada anexo é um evento próprio; a legenda (text) vai só no primeiro.
        let last;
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
          const filename = String(att.name ?? "ficheiro");
          const url = await uploadMedia(buffer, mime || "application/octet-stream", filename);
          const msgtype =
            kind === "image" || mime.startsWith("image/")
              ? "m.image"
              : kind === "audio" || kind === "voice" || mime.startsWith("audio/")
                ? "m.audio"
                : mime.startsWith("video/")
                  ? "m.video"
                  : "m.file";
          const caption = i === 0 && text ? text : filename;
          const info = {
            mimetype: mime || "application/octet-stream",
            size: buffer.length,
            ...(msgtype === "m.audio" && att.durationMs ? { duration: att.durationMs } : {}),
            ...(msgtype === "m.file" ? { filename } : {}),
          };
          const content = { msgtype, body: caption, url, info };
          if (i === 0 && relatesTo) content["m.relates_to"] = relatesTo;
          const eventId = await postMessage(content);
          last = record(eventId, caption, [
            {
              name: filename,
              meta: formatAttachmentMeta(mime || undefined, buffer.length),
              kind: msgtype === "m.image" ? "image" : msgtype === "m.audio" ? "audio" : "file",
              ...(mime ? { mimeType: mime } : {}),
              sizeBytes: buffer.length,
              ...(att.durationMs ? { durationMs: att.durationMs } : {}),
            },
          ]);
        }
        return last;
      }

      const content = { msgtype: "m.text", body: text };
      if (relatesTo) content["m.relates_to"] = relatesTo;
      const eventId = await postMessage(content);
      return record(eventId, text, undefined);
    },
    async edit(body) {
      const ref = lookup().get(String(body.messageId));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      const text = String(body.text ?? "");
      await matrix(
        `/rooms/${encodeURIComponent(ref.roomId)}/send/m.room.message/${encodeURIComponent(txnId("edit"))}`,
        {
          method: "PUT",
          body: {
            msgtype: "m.text",
            body: `* ${text}`,
            "m.new_content": { msgtype: "m.text", body: text },
            "m.relates_to": { rel_type: "m.replace", event_id: ref.eventId },
          },
        },
      );
    },
    async delete(body) {
      const ref = lookup().get(String(body.messageId));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      // Redact (spec C-S): PUT /rooms/{roomId}/redact/{eventId}/{txnId}
      await matrix(
        `/rooms/${encodeURIComponent(ref.roomId)}/redact/${encodeURIComponent(ref.eventId)}/${encodeURIComponent(txnId("redact"))}`,
        { method: "PUT", body: {} },
      );
    },
    async read(body) {
      // Bridge v1.4: recibo CUMULATIVO do Matrix — só interessa o último id:
      // POST /_matrix/client/v3/rooms/{roomId}/receipt/m.read/{eventId}.
      const ids = Array.isArray(body?.messageIds) ? body.messageIds : [];
      if (!ids.length) return { ok: true };
      const ref = lookup().get(String(ids[ids.length - 1]));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      await matrix(
        `/_matrix/client/v3/rooms/${encodeURIComponent(ref.roomId)}/receipt/m.read/${encodeURIComponent(ref.eventId)}`,
        { method: "POST", body: {} },
      );
      return { ok: true };
    },
    async react(body) {
      const ref = lookup().get(String(body.messageId));
      if (!ref) throw new BridgeError("Mensagem desconhecida nesta sessão da bridge.", 404);
      await matrix(
        `/rooms/${encodeURIComponent(ref.roomId)}/send/m.reaction/${encodeURIComponent(txnId("react"))}`,
        {
          method: "PUT",
          body: {
            "m.relates_to": {
              rel_type: "m.annotation",
              event_id: ref.eventId,
              key: String(body.reaction ?? "❤️"),
            },
          },
        },
      );
    },
  },
});

await bridge.listen();
