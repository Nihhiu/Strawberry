// Smoke test do template: arranca a bridge e verifica o contrato mínimo.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const PORT = 18899;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitFor(fn, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch { /* segue */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("timeout");
}

try {
  assert.ok(await waitFor(async () => (await fetch(`${BASE}/health`)).ok), "health");
  const caps = await (await fetch(`${BASE}/capabilities`)).json();
  assert.ok(caps.capabilities.includes("sendText"));
  const auth = await (await fetch(`${BASE}/auth/status`)).json();
  assert.equal(auth.state, "logged_in");
  const convs = await (await fetch(`${BASE}/conversations`)).json();
  assert.equal(convs[0].title, "Conversa de exemplo");
  const sent = await (
    await fetch(`${BASE}/messages/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: "demo", text: "olá template" }),
    })
  ).json();
  assert.equal(sent.status, "delivered");
  console.log("template: OK");
} catch (err) {
  console.error("template: FALHOU", err);
  process.exitCode = 1;
} finally {
  server.kill();
}
