// Teste da Matrix Bridge contra um homeserver simulado localmente.
// Corre com: node bridges/matrix/test.mjs   (sem dependências)

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const MOCK_PORT = 18798;
const BRIDGE_PORT = 18789;
const BASE = `http://127.0.0.1:${BRIDGE_PORT}`;
const ROOM = "!room1:test";
const ANA = "@ana:test";
const ME = "@marina:test";
const now = Date.now();

let pushed = false;
const sentBodies = [];
const redactUrls = [];
const receiptUrls = [];
const uploads = [];

function joinedRoom(events, { typing = [], unread = 0 } = {}) {
  return {
    state: {
      events: [
        { type: "m.room.member", state_key: ME, sender: ME, content: { membership: "join", displayname: "Marina Silva" } },
        { type: "m.room.member", state_key: ANA, sender: ANA, content: { membership: "join", displayname: "Ana Martins" } },
      ],
    },
    timeline: { events, limited: false },
    ephemeral: { events: [{ type: "m.typing", content: { user_ids: typing } }] },
    unread_notifications: { notification_count: unread },
  };
}

const initialEvent = {
  type: "m.room.message",
  event_id: "$ev1:test",
  sender: ANA,
  origin_server_ts: now - 60_000,
  content: { msgtype: "m.text", body: "Olá Matrix" },
};
const pushEvent = {
  type: "m.room.message",
  event_id: "$ev2:test",
  sender: ANA,
  origin_server_ts: now,
  content: { msgtype: "m.text", body: "chegou por sync" },
};

const mock = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  let body = {};
  try {
    body = raw.length ? JSON.parse(raw.toString()) : {};
  } catch {
    body = {}; // upload de media: bytes não-JSON
  }
  const json = (obj, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };

  if (url.pathname === "/_matrix/client/v3/sync") {
    const since = url.searchParams.get("since");
    if (!since) {
      return json({
        next_batch: "s1",
        rooms: { join: { [ROOM]: joinedRoom([initialEvent], { typing: [ANA], unread: 1 }) } },
      });
    }
    if (!pushed) {
      await new Promise((r) => setTimeout(r, 200));
      return json({ next_batch: "s1", rooms: { join: {} } });
    }
    pushed = "done";
    return json({
      next_batch: "s2",
      rooms: { join: { [ROOM]: joinedRoom([pushEvent]) } },
    });
  }
  if (url.pathname.includes("/_matrix/media/v3/upload")) {
    uploads.push({
      filename: url.searchParams.get("filename"),
      contentType: req.headers["content-type"],
      bytes: raw.toString(),
    });
    return json({ content_uri: "mxc://test/media1" });
  }
  if (url.pathname.includes("/receipt/")) {
    receiptUrls.push(url.pathname);
    return json({});
  }
  if (url.pathname.includes("/redact/")) {
    redactUrls.push(url.pathname);
    return json({ event_id: "$redacted:test" });
  }
  if (url.pathname.includes("/send/")) {
    sentBodies.push(body);
    return json({ event_id: "$sent:test" });
  }
  if (url.pathname.endsWith("/messages")) {
    return json({ chunk: [initialEvent], start: "t1", end: "t0" });
  }
  return json({ errcode: "M_UNKNOWN", error: "not found" }, 404);
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const bridge = spawn("node", [path.join(dir, "server.mjs")], {
  env: {
    ...process.env,
    PORT: String(BRIDGE_PORT),
    MATRIX_HOMESERVER_URL: `http://127.0.0.1:${MOCK_PORT}`,
    MATRIX_USER_ID: ME,
    MATRIX_ACCESS_TOKEN: "syt_test",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let bridgeLog = "";
bridge.stdout.on("data", (d) => (bridgeLog += d));
bridge.stderr.on("data", (d) => (bridgeLog += d));

function assert(cond, label) {
  if (!cond) throw new Error(`FALHOU: ${label}\n--- bridge log ---\n${bridgeLog}`);
  console.log(`ok - ${label}`);
}

async function waitFor(fn, label, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch { /* tenta outra vez */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Tempo esgotado à espera de: ${label}\n--- bridge log ---\n${bridgeLog}`);
}

try {
  const health = await waitFor(async () => {
    const r = await fetch(`${BASE}/health`);
    return r.ok ? await r.json() : null;
  }, "bridge /health");
  assert(health.ok === true, "health ok");

  const caps = await (await fetch(`${BASE}/capabilities`)).json();
  assert(caps.capabilities.includes("delete"), "capabilities inclui delete (v1.2)");
  assert(caps.capabilities.includes("readReceipts"), "capabilities inclui readReceipts (v1.4)");

  const conversations = await waitFor(async () => {
    const list = await (await fetch(`${BASE}/conversations`)).json();
    return list.length > 0 ? list : null;
  }, "sala após primeira sync");
  assert(conversations[0].title === "Ana Martins", "sala DM nomeada pelo outro membro");
  assert(conversations[0].platformId === "matrix", "platformId matrix");

  const messages = await (await fetch(`${BASE}/conversations/${encodeURIComponent(ROOM)}/messages`)).json();
  assert(messages.some((m) => m.text === "Olá Matrix" && m.authorName === "Ana Martins" && m.side === "in"), "mensagem normalizada com displayname");
  const incoming = messages.find((m) => m.text === "Olá Matrix");

  const sent = await (await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: ROOM, text: "resposta do teste" }),
  })).json();
  assert(sent.id === `${ROOM}:$sent:test` && sent.status === "delivered", "send via PUT /send/m.room.message");
  assert(sentBodies.some((b) => b.body === "resposta do teste" && b.msgtype === "m.text"), "mock recebeu o conteúdo certo");

  // M1b: envio de media — upload mxc:// + evento m.image com legenda.
  const mediaRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: ROOM,
      text: "legenda da foto",
      attachments: [
        { name: "foto.png", kind: "image", mimeType: "image/png", dataBase64: Buffer.from("fake-png-bytes").toString("base64") },
      ],
    }),
  });
  assert(mediaRes.ok, "send com anexo imagem aceite");
  assert(
    uploads.some((u) => u.filename === "foto.png" && u.contentType === "image/png" && u.bytes === "fake-png-bytes"),
    "upload mxc recebeu filename/content-type/bytes",
  );
  assert(
    sentBodies.some((b) => b.msgtype === "m.image" && b.url === "mxc://test/media1" && b.body === "legenda da foto" && b.info?.size === 14),
    "evento m.image com url mxc e legenda",
  );

  // M1b: áudio/voz → m.audio com info.duration (ms).
  const audioRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: ROOM,
      text: "",
      attachments: [
        { name: "voz.ogg", kind: "voice", mimeType: "audio/ogg", durationMs: 4200, dataBase64: Buffer.from("fake-ogg").toString("base64") },
      ],
    }),
  });
  assert(audioRes.ok, "send com anexo voice aceite");
  assert(
    sentBodies.some((b) => b.msgtype === "m.audio" && b.info?.duration === 4200 && b.info?.mimetype === "audio/ogg"),
    "evento m.audio com duration em ms",
  );

  // Anexo sem bytes → 501 honesto.
  const noBytesRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: ROOM,
      text: "",
      attachments: [{ name: "sem-bytes.png", kind: "image", mimeType: "image/png" }],
    }),
  });
  assert(noBytesRes.status === 501, "anexo sem dataBase64 → 501");

  // v1.2: reply resolvido por replyTo.id mesmo com author/text errados.
  const replyRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: ROOM,
      text: "a responder por id",
      replyTo: { id: incoming.id, author: "Autor Errado", text: "Texto errado de propósito" },
    }),
  });
  assert(replyRes.ok, "send com replyTo.id aceite");
  assert(
    sentBodies.some((b) => b.body === "a responder por id" && b["m.relates_to"]?.["m.in_reply_to"]?.event_id === "$ev1:test"),
    "m.in_reply_to.event_id vem de replyTo.id",
  );

  // v1.2: delete remoto chama PUT /redact/ no homeserver.
  const deleteRes = await fetch(`${BASE}/messages/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId: incoming.id }),
  });
  assert(deleteRes.ok, "redact aceite");
  assert(
    redactUrls.some((u) => decodeURIComponent(u).includes("$ev1:test")),
    "mock recebeu redact do evento $ev1:test",
  );

  const editRes = await fetch(`${BASE}/messages/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId: incoming.id, text: "editado" }),
  });
  assert(editRes.ok, "edit (m.replace) aceite");
  assert(
    sentBodies.some((b) => b["m.relates_to"]?.rel_type === "m.replace" && b["m.new_content"]?.body === "editado"),
    "mock recebeu m.replace com m.new_content",
  );

  const reactRes = await fetch(`${BASE}/messages/react`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId: incoming.id, reaction: "❤️" }),
  });
  assert(reactRes.ok, "react (m.annotation) aceite");

  // v1.4: read cumulativo — POST .../receipt/m.read/{eventId} do ÚLTIMO id.
  const readRes = await fetch(`${BASE}/messages/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: ROOM, messageIds: [incoming.id] }),
  });
  assert(readRes.ok, "read (m.read) aceite");
  assert(
    receiptUrls.some((u) => decodeURIComponent(u).includes("/receipt/m.read/$ev1:test")),
    "mock recebeu POST receipt/m.read do evento $ev1:test",
  );

  // SSE: push no sync seguinte deve virar message.created.
  const sse = await fetch(`${BASE}/events`);
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let received = "";
  const sseDone = (async () => {
    while (!received.includes("chegou por sync")) {
      const { value, done } = await reader.read();
      if (done) break;
      received += decoder.decode(value);
    }
  })();
  await new Promise((r) => setTimeout(r, 300));
  pushed = true;
  await Promise.race([
    sseDone,
    new Promise((_, reject) => setTimeout(() => reject(new Error("SSE timeout")), 8000)),
  ]);
  assert(received.includes("message.created"), "SSE message.created emitido a partir do sync");

  console.log("\nMatrix bridge: TODOS OS TESTES PASSARAM");
} finally {
  bridge.kill("SIGKILL");
  mock.close();
}
