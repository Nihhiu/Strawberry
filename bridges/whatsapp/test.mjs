// Teste WhatsApp: normalização Baileys (fixtures) + boot offline da bridge.
// Correr: node test.mjs   (não liga ao WhatsApp nem precisa de QR)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const { normalizeBaileysMessage, extractContent, reactionOf, mapStatus, isGroupJid } =
  await import("./normalize.mjs");

const ME = "351910000000@s.whatsapp.net";
const ANA = "351920000000@s.whatsapp.net";
const GROUP = "120207000000000000@g.us";
const ts = 1_700_000_000;

// 1. DM recebida (Ana)
const dm = normalizeBaileysMessage(
  {
    key: { remoteJid: ANA, fromMe: false, id: "W1" },
    pushName: "Ana Martins",
    messageTimestamp: ts,
    message: { conversation: "Olá, viste o desenho?" },
  },
  { myJid: ME },
);
assert.equal(dm.externalId, ANA);
assert.equal(dm.message.side, "in");
assert.equal(dm.message.authorName, "Ana Martins");
assert.equal(dm.message.conversationId, `com.strawberry.whatsapp:${ANA}`);

// 2. Grupo: participante identificado, kind group via jid
assert.equal(isGroupJid(GROUP), true);
const grp = normalizeBaileysMessage(
  {
    key: { remoteJid: GROUP, fromMe: false, id: "W2", participant: ANA },
    pushName: "Ana Martins",
    messageTimestamp: ts + 60,
    message: { extendedTextMessage: { text: "reunião às 15h", contextInfo: { stanzaId: "W1" } } },
  },
  { myJid: ME },
);
assert.equal(grp.message.text, "reunião às 15h");
assert.equal(grp.replyWaId, "W1");

// 3. Enviada por mim (out) com imagem+legenda -> anexo normalizado
const out = normalizeBaileysMessage(
  {
    key: { remoteJid: ANA, fromMe: true, id: "W3" },
    messageTimestamp: ts + 120,
    message: { imageMessage: { caption: "o mockup", mimetype: "image/png", fileLength: 204800, fileName: "mockup.png" } },
  },
  { myJid: ME },
);
assert.equal(out.message.side, "out");
assert.equal(out.message.text, "o mockup");
assert.deepEqual(out.message.attachments, [{ name: "mockup.png", meta: "PNG · 200 KB" }]);

// 4. Edição (protocolMessage) -> texto novo + editedOfId
const editInner = extractContent({
  protocolMessage: {
    type: 14,
    key: { id: "W3" },
    editedMessage: { conversation: "o mockup final" },
  },
});
assert.equal(editInner.text, "o mockup final");
assert.equal(editInner.editedOfId, "W3");

// 5. Reação
const reaction = reactionOf({
  key: { remoteJid: ANA, fromMe: false, id: "W9" },
  pushName: "Ana Martins",
  message: { reactionMessage: { text: "❤️", key: { id: "W1" } } },
});
assert.equal(reaction.emoji, "❤️");
assert.equal(reaction.targetId, "W1");

// 6. Status broadcast é ignorado; mapping de estados de entrega
assert.equal(
  normalizeBaileysMessage(
    { key: { remoteJid: "status@broadcast", fromMe: false, id: "S1" }, messageTimestamp: ts, message: { conversation: "oi" } },
    {},
  ),
  null,
);
assert.equal(mapStatus(4), "read");
assert.equal(mapStatus(3), "delivered");

// 7. Boot offline: health + auth logged_out + conversas vazias (sem QR real)
const PORT = 18791;
const child = spawn("node", ["server.mjs"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  env: { ...process.env, PORT: String(PORT), STRAWBERRY_OFFLINE: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
try {
  const base = `http://127.0.0.1:${PORT}`;
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try {
      up = (await fetch(`${base}/health`)).ok;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  assert.equal(up, true, "bridge offline não arrancou");
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.ok, true);
  const auth = await (await fetch(`${base}/auth/status`)).json();
  assert.equal(auth.state, "logged_out");
  const convs = await (await fetch(`${base}/conversations`)).json();
  assert.deepEqual(convs, []);
  const caps = await (await fetch(`${base}/capabilities`)).json();
  assert.ok(caps.capabilities.includes("sendText") && caps.capabilities.includes("edit"));
} finally {
  child.kill();
}

console.log("whatsapp bridge: OK (normalização + boot offline)");
