// Teste da bridge Instagram contra uma API direct_v2 FALSA (mock local).
// Valida: login por cookie (persistência), inbox/thread normalizados,
// envio registado pelo mock, e 501 honesto ao editar.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const MOCK_PORT = 18796;
const PORT = 18793;
const BASE = `http://127.0.0.1:${PORT}`;
const sent = [];
const sessionDir = join(mkdtempSync(join(tmpdir(), "strawberry-ig-test-")), "session");

const mock = createServer((req, res) => {
  const json = (obj) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (!String(req.headers.cookie ?? "").includes("sessionid=fake123")) {
    res.writeHead(401); res.end("{}"); return;
  }
  if (req.url.startsWith("/api/v1/direct_v2/inbox/")) {
    return json({
      inbox: {
        threads: [{
          thread_id: "t1",
          users: [{ pk: 42, username: "ana.martins", full_name: "Ana Martins" }],
          read_state: 1,
          last_permanent_item: { id: "m1", user_id: 42, text: "Olá do Instagram", timestamp: "1790000001000000" },
        }],
      },
    });
  }
  if (req.url.startsWith("/api/v1/direct_v2/threads/t1/") && req.method === "GET") {
    return json({
      thread: {
        items: [{ id: "m1", user_id: 42, text: "Olá do Instagram", timestamp: "1790000001000000" }],
      },
    });
  }
  if (req.url.startsWith("/api/v1/direct_v2/threads/t1/items/") && req.method === "POST") {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => { sent.push(body); json({ id: "m2" }); });
    return;
  }
  res.writeHead(404); res.end("{}");
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const server = spawn(process.execPath, ["server.mjs"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  env: {
    ...process.env,
    PORT: String(PORT),
    INSTAGRAM_API_BASE: `http://127.0.0.1:${MOCK_PORT}`,
    INSTAGRAM_SESSION_DIR: sessionDir,
    INSTAGRAM_POLL_MS: "0",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let stderr = "";
server.stderr.on("data", (c) => { stderr += c; });

async function waitFor(fn, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch { /* segue */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("timeout");
}

try {
  await waitFor(async () => (await fetch(`${BASE}/health`)).ok);

  const before = await (await fetch(`${BASE}/auth/status`)).json();
  assert.equal(before.state, "logged_out");

  const loginRes = await fetch(`${BASE}/auth/cookie`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value: "sessionid=fake123; csrftoken=abc" }),
  });
  const login = await loginRes.json();
  assert.equal(login.state, "logged_in", `login por cookie: ${JSON.stringify(login)}`);
  assert.ok(existsSync(join(sessionDir, "cookie.txt")), "cookie persistido só na sessão da bridge");

  const convs = await (await fetch(`${BASE}/conversations`)).json();
  assert.ok(convs.some((c) => c.title === "Ana Martins" && c.platformId === "instagram"), `conversa normalizada: ${JSON.stringify(convs)}`);

  const msgs = await (await fetch(`${BASE}/conversations/t1/messages`)).json();
  assert.ok(msgs.some((m) => m.text === "Olá do Instagram" && m.side === "in"), `mensagem normalizada: ${JSON.stringify(msgs)}`);

  const sentMsg = await (
    await fetch(`${BASE}/messages/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: "t1", text: "olá IG" }),
    })
  ).json();
  assert.equal(sentMsg.status, "delivered");
  assert.ok(sent.some((b) => decodeURIComponent(b.replace(/\+/g, " ")).includes("olá IG")), "mock recebeu o envio");

  const editRes = await fetch(`${BASE}/messages/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "t1", messageId: sentMsg.id, text: "x" }),
  });
  assert.equal(editRes.status, 501);

  console.log("instagram bridge: OK (API falsa local; sem conta real)");
} catch (err) {
  console.error("instagram bridge: FALHOU\n", err, "\nstderr:", stderr.slice(-2000));
  process.exitCode = 1;
} finally {
  server.kill();
  mock.close();
}
