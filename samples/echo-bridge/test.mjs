// Teste da Echo Bridge (exemplo): caps v1.2, replyTo.id, áudio sem dataBase64 guardado,
// delete remoto. Corre com: node samples/echo-bridge/test.mjs   (sem dependências)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = 18787;
const BASE = `http://127.0.0.1:${PORT}`;

const child = spawn("node", [path.join(dir, "server.mjs")], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "pipe"],
});

try {
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try {
      up = (await fetch(`${BASE}/health`)).ok;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  assert.equal(up, true, "echo bridge não arrancou");

  const caps = await (await fetch(`${BASE}/capabilities`)).json();
  assert.ok(caps.capabilities.includes("delete"), "capabilities inclui delete (v1.2)");
  assert.ok(caps.capabilities.includes("edit") && caps.capabilities.includes("reactions"));

  // Envio com replyTo.id + anexo de áudio (dataBase64 nunca fica guardado).
  const sent = await (
    await fetch(`${BASE}/messages/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: "echo",
        text: "com áudio",
        replyTo: { id: "echo-1", author: "Canal Echo", text: "Escreve qualquer coisa — devolvo um eco." },
        attachments: [
          { name: "nota.ogg", kind: "voice", mimeType: "audio/ogg", durationMs: 4200, dataBase64: "AAAA" },
        ],
      }),
    })
  ).json();
  assert.equal(sent.replyTo.id, "echo-1");
  assert.equal(sent.attachments[0].kind, "voice");
  assert.equal(sent.attachments[0].durationMs, 4200);
  assert.equal(sent.attachments[0].dataBase64, undefined, "dataBase64 não é persistido");

  const list = await (await fetch(`${BASE}/conversations/echo/messages`)).json();
  assert.ok(list.some((m) => m.id === sent.id && m.replyTo?.id === "echo-1"), "replyTo.id preservado");

  // Delete remoto: tombstone, sem anexos.
  const delRes = await fetch(`${BASE}/messages/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId: sent.id }),
  });
  assert.equal(delRes.ok, true);
  const after = await (await fetch(`${BASE}/conversations/echo/messages`)).json();
  const deleted = after.find((m) => m.id === sent.id);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.attachments, undefined);

  // v1.4: confirmação de leitura de saída aceite pela referência.
  const readRes = await fetch(`${BASE}/messages/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "echo", messageIds: ["echo-1"] }),
  });
  assert.equal((await readRes.json()).ok, true, "read (v1.4) aceite");
} finally {
  child.kill("SIGKILL");
}

console.log("echo bridge: OK (v1.2 delete/replyTo.id/áudio)");
