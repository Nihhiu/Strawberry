// Teste do spike Messenger contra uma base falsa: valida o fluxo de cookie
// (formato, persistência, logout) e a honestidade do 501 no envio.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const MOCK_PORT = 18797;
const PORT = 18794;
const BASE = `http://127.0.0.1:${PORT}`;
const sessionDir = join(mkdtempSync(join(tmpdir(), "strawberry-msgr-test-")), "session");

const mock = createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end("<html>ok</html>");
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const server = spawn(process.execPath, ["server.mjs"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  env: {
    ...process.env,
    PORT: String(PORT),
    MESSENGER_API_BASE: `http://127.0.0.1:${MOCK_PORT}`,
    MESSENGER_SESSION_DIR: sessionDir,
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

  const caps = await (await fetch(`${BASE}/capabilities`)).json();
  assert.deepEqual(caps.capabilities, [], "spike declara zero capacidades até validar o upstream");

  const bad = await fetch(`${BASE}/auth/cookie`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value: "sessionid=só-isto" }),
  });
  assert.equal(bad.status, 400, "cookie sem c_user/xs é rejeitado com explicação");

  const login = await (
    await fetch(`${BASE}/auth/cookie`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: "c_user=123; xs=fake" }),
    })
  ).json();
  assert.equal(login.state, "logged_in");
  assert.ok(existsSync(join(sessionDir, "cookie.txt")), "cookie só na pasta de sessão da bridge");

  const convs = await (await fetch(`${BASE}/conversations`)).json();
  assert.deepEqual(convs, [], "spike: sem upstream, sem conversas fingidas");

  const sendRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "x", text: "olá" }),
  });
  assert.equal(sendRes.status, 501, "envio devolve 501 honesto no spike");

  await fetch(`${BASE}/auth/logout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const out = await (await fetch(`${BASE}/auth/status`)).json();
  assert.equal(out.state, "logged_out");
  assert.ok(!existsSync(join(sessionDir, "cookie.txt")), "logout apaga a sessão local");

  console.log("messenger spike: OK (fluxo de extensão provado; upstream por validar)");
} catch (err) {
  console.error("messenger spike: FALHOU\n", err, "\nstderr:", stderr.slice(-2000));
  process.exitCode = 1;
} finally {
  server.kill();
  mock.close();
}
