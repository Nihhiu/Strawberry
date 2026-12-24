// Teste do transporte stdio (M2) do harness: NDJSON sobre stdin/stdout,
// zero portas. Corre com: node bridges/common/test-stdio.mjs (sem dependências)

import { spawn } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(dir, ".tmp-stdio-fixture.mjs");

writeFileSync(
  fixturePath,
  `
import { createBridgeServer } from "./bridge-server.mjs";
const bridge = createBridgeServer({
  port: 0,
  capabilities: ["sendText", "media"],
  handlers: {
    async conversations() { return [{ id: "p:c1", title: "Conversa fixture" }]; },
    async messages() { return []; },
    async send(body) {
      if (body.text === "trigger-event") {
        bridge.broadcast({ type: "message.created", conversationId: "c1", message: { id: "c1:1", text: "via evento" } });
      }
      return { id: "c1:1", conversationId: body.conversationId, text: body.text ?? "", attachments: body.attachments };
    },
    async getMedia(id) {
      return id === "x" ? { buffer: Buffer.from("fake-media"), contentType: "audio/ogg", filename: "voz.ogg" } : null;
    },
    // sem handler delete de propósito: deve dar 501 honesto
  },
});
await bridge.listen();
`,
);

const proc = spawn("node", [fixturePath], {
  env: { ...process.env, STRAWBERRY_TRANSPORT: "stdio" },
  stdio: ["pipe", "pipe", "pipe"],
});
let stderrLog = "";
proc.stderr.on("data", (d) => (stderrLog += d));

const pending = new Map();
const notifications = [];
const rawLines = [];
let buf = "";
let nextId = 1;
proc.stdout.on("data", (d) => {
  buf += d.toString();
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    if (!line.trim()) continue;
    rawLines.push(line);
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      throw new Error(`linha stdout não-JSON (poluição do protocolo): ${line}\n${stderrLog}`);
    }
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(Object.assign(new Error(msg.error.message), { code: msg.error.code }));
      else resolve(msg.result);
    } else if (msg.method === "event") {
      notifications.push(msg.params);
    }
  }
});

function assert(cond, label) {
  if (!cond) throw new Error(`FALHOU: ${label}\n--- stderr ---\n${stderrLog}`);
  console.log(`ok - ${label}`);
}

function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    proc.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`timeout em ${method}\n${stderrLog}`));
      }
    }, 10000).unref();
  });
}

async function waitFor(fn, label, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Tempo esgotado: ${label}\n--- stderr ---\n${stderrLog}`);
}

try {
  const health = await call("health");
  assert(health.ok === true, "health via stdio");

  const caps = await call("capabilities");
  assert(caps.capabilities.includes("media"), "capabilities via stdio");

  const convs = await call("conversations");
  assert(Array.isArray(convs) && convs[0].title === "Conversa fixture", "conversations via stdio");

  const sent = await call("send", {
    conversationId: "c1",
    text: "trigger-event",
    attachments: [{ name: "voz.ogg", kind: "voice", dataBase64: "Zm9v" }],
  });
  assert(sent.text === "trigger-event" && sent.attachments?.[0]?.kind === "voice", "send via stdio com anexo");

  const ev = await waitFor(
    () => notifications.find((n) => n.type === "message.created"),
    "notificação event (substitui SSE)",
  );
  assert(ev.message?.text === "via evento", "broadcast vira notificação {method:event}");

  let deleteErr = null;
  try {
    await call("delete", { conversationId: "c1", messageId: "c1:1" });
  } catch (e) {
    deleteErr = e;
  }
  assert(deleteErr?.code === 501, "delete sem handler → erro 501 honesto");

  const media = await call("getMedia", { id: "x" });
  assert(Buffer.from(media.dataBase64, "base64").toString() === "fake-media", "getMedia devolve dataBase64");
  assert(media.contentType === "audio/ogg", "getMedia contentType");

  let methodErr = null;
  try {
    await call("naoexiste");
  } catch (e) {
    methodErr = e;
  }
  assert(methodErr?.code === 404, "método desconhecido → 404");

  console.log("\nStdio transport (harness): TODOS OS TESTES PASSARAM");
} finally {
  proc.kill("SIGKILL");
  try {
    unlinkSync(fixturePath);
  } catch { /* já apagado */ }
}
