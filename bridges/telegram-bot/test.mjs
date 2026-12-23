// Teste da Telegram Bridge contra uma Bot API simulada localmente.
// Corre com: node bridges/telegram-bot/test.mjs   (sem dependências)

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const MOCK_PORT = 18799;
const BRIDGE_PORT = 18788;
const BASE = `http://127.0.0.1:${BRIDGE_PORT}`;

let updates = [
  {
    update_id: 1,
    message: {
      message_id: 10,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 42, type: "private", first_name: "Ana", last_name: "Martins", username: "ana_m" },
      from: { id: 42, is_bot: false, first_name: "Ana", last_name: "Martins" },
      text: "Olá do mock",
    },
  },
];
const calls = [];

const mock = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const json = (obj) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  const method = url.pathname.split("/").pop();
  calls.push({ method, body });
  if (method === "getUpdates") {
    const offset = Number(body.offset ?? 0);
    const ready = updates.filter((u) => u.update_id >= offset);
    if (ready.length === 0) await new Promise((r) => setTimeout(r, 200));
    return json({ ok: true, result: ready });
  }
  if (method === "sendMessage") {
    return json({
      ok: true,
      result: {
        message_id: 99,
        date: Math.floor(Date.now() / 1000),
        chat: { id: body.chat_id, type: "private" },
        from: { id: 1, is_bot: true, first_name: "StrawberryBot" },
        text: body.text,
      },
    });
  }
  if (method === "getMe") return json({ ok: true, result: { id: 1, is_bot: true, first_name: "StrawberryBot", username: "strawberry_bot" } });
  return json({ ok: true, result: true });
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const bridge = spawn("node", [path.join(dir, "server.mjs")], {
  env: {
    ...process.env,
    PORT: String(BRIDGE_PORT),
    TELEGRAM_BOT_TOKEN: "123:test",
    TELEGRAM_API_BASE: `http://127.0.0.1:${MOCK_PORT}`,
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

async function waitFor(fn, label, ms = 8000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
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
  assert(caps.capabilities.includes("editText") === false && caps.capabilities.includes("edit"), "capabilities inclui edit");

  const conversations = await waitFor(async () => {
    const list = await (await fetch(`${BASE}/conversations`)).json();
    return list.length > 0 ? list : null;
  }, "conversa do mock após polling");
  assert(conversations[0].title === "Ana Martins", "conversa normalizada (título)");
  assert(conversations[0].platformId === "telegram", "platformId telegram");

  const messages = await (await fetch(`${BASE}/conversations/42/messages`)).json();
  assert(messages.some((m) => m.text === "Olá do mock" && m.side === "in"), "mensagem recebida normalizada");

  const sent = await (await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "42", text: "resposta do teste" }),
  })).json();
  assert(sent.status === "delivered" && sent.text === "resposta do teste", "sendMessage via Bot API");

  const editRes = await fetch(`${BASE}/messages/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId: sent.id, text: "editado" }),
  });
  assert(editRes.ok, "editMessageText aceite");
  assert(calls.some((c) => c.method === "editMessageText" && c.body.text === "editado"), "mock recebeu editMessageText");

  // SSE: nova mensagem no mock deve chegar como message.created.
  const sse = await fetch(`${BASE}/events`);
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let received = "";
  const sseDone = (async () => {
    while (!received.includes("chegou por SSE")) {
      const { value, done } = await reader.read();
      if (done) break;
      received += decoder.decode(value);
    }
  })();
  await new Promise((r) => setTimeout(r, 300));
  updates.push({
    update_id: 2,
    message: {
      message_id: 11,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 42, type: "private", first_name: "Ana", last_name: "Martins" },
      from: { id: 42, is_bot: false, first_name: "Ana", last_name: "Martins" },
      text: "chegou por SSE",
    },
  });
  await Promise.race([
    sseDone,
    new Promise((_, reject) => setTimeout(() => reject(new Error("SSE timeout")), 6000)),
  ]);
  assert(received.includes("message.created"), "SSE message.created emitido");

  console.log("\nTelegram bridge: TODOS OS TESTES PASSARAM");
} finally {
  bridge.kill("SIGKILL");
  mock.close();
}
