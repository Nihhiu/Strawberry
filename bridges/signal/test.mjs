// Teste da bridge Signal contra um signal-cli FALSO (fixture JSON-RPC).
// Não toca em nenhuma conta real: o "signal-cli" aqui é um script .mjs gerado
// em temp que implementa o modo jsonRpc moderno (listAccounts/startLink/
// finishLink/listContacts/listGroups/send/sendReaction/sendSyncRequest) e
// emite eventos receive. O estado ligado/desligado vive num ficheiro para o
// fluxo de QR (segunda instância) arrancar "sem conta".
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const PORT = 18792;
const BASE = `http://127.0.0.1:${PORT}`;
const HERE = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "strawberry-signal-test-"));
const fakePath = join(dir, "fake-signal-cli.mjs");
const fixturePath = join(dir, "fixture.json");
const logPath = join(dir, "requests.log");
const statePath = join(dir, "state.json");
const sessionDir = join(dir, "session");
const dataDir = join(dir, "signal-data");
mkdirSync(join(dataDir, "avatars"), { recursive: true });
writeFileSync(
  join(dataDir, "avatars", "contact-+351910000001"),
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
);

const readState = () => { try { return JSON.parse(readFileSync(statePath, "utf8")); } catch { return { linked: true }; } };
const writeState = (s) => writeFileSync(statePath, JSON.stringify(s));

writeFileSync(fakePath, `
import { readFileSync, appendFileSync, writeFileSync } from "node:fs";
const fixture = JSON.parse(readFileSync(process.env.SIGNAL_FAKE_FIXTURE, "utf8"));
const readState = () => { try { return JSON.parse(readFileSync(process.env.SIGNAL_FAKE_STATE, "utf8")); } catch { return { linked: true }; } };
const writeState = (s) => writeFileSync(process.env.SIGNAL_FAKE_STATE, JSON.stringify(s));
let seq = 1890000000000;
setTimeout(() => {
  for (const env of fixture.events) {
    console.log(JSON.stringify({ jsonrpc: "2.0", method: "receive", params: { envelope: env } }));
  }
}, 80);
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    const req = JSON.parse(line);
    const reply = (result) => console.log(JSON.stringify({ jsonrpc: "2.0", id: req.id, result }));
    if (req.method === "listAccounts") {
      reply(readState().linked ? [{ number: "+351910000099", aci: "fake-aci" }] : []);
    } else if (req.method === "startLink") {
      reply({ deviceLinkUri: "sgnl://linkdevice?uuid=fake-uuid&pub_key=fake" });
    } else if (req.method === "finishLink") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ finishLink: req.params }) + "\\n");
      setTimeout(() => {
        writeState({ linked: true });
        reply({ number: "+351910000099", aci: "fake-aci" });
      }, 1200);
    } else if (req.method === "listContacts") {
      reply(readState().linked ? fixture.contacts : []);
    } else if (req.method === "listGroups") {
      reply(readState().linked ? fixture.groups : []);
    } else if (req.method === "send") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify(req.params) + "\\n");
      reply({ timestamp: (seq += 1000) });
    } else if (req.method === "sendReaction") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ sendReaction: req.params }) + "\\n");
      reply({ timestamp: (seq += 1000) });
    } else if (req.method === "getAttachment") {
      // Contrato REAL do signal-cli 0.14 (GetAttachmentCommand no jar):
      // {id, recipient} ou {id, groupId} -> { data: base64 }
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ getAttachment: req.params }) + "\\n");
      const p = req.params ?? {};
      const contextOk = p.recipient === "+351910000001" || p.groupId === "grp1";
      reply(p.id === "att-img-1" && contextOk
        ? { data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=" }
        : null);
    } else if (req.method === "sendSyncRequest") {
      reply(null);
    } else {
      reply(null);
    }
  }
});
`);

writeFileSync(fixturePath, JSON.stringify({
  contacts: [{ number: "+351910000001", name: "Ana Martins" }],
  groups: [{ id: "grp1", name: "Equipa Signal", members: [] }],
  events: [
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000001000,
      dataMessage: { timestamp: 1790000001000, message: "Olá Signal" },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000001500,
      dataMessage: {
        timestamp: 1790000001500,
        reaction: { emoji: "❤️", targetAuthor: "+351910000001", targetTimestamp: 1790000001000 },
      },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000002000,
      dataMessage: {
        timestamp: 1790000002000, message: "No grupo",
        groupInfo: { groupId: "grp1" },
      },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000004000,
      dataMessage: {
        timestamp: 1790000004000, message: "",
        attachments: [
          { id: "att-img-1", fileName: "foto.png", contentType: "image/png", size: 68, width: 8, height: 6, caption: "a nossa foto" },
          { id: "att-img-2", filename: "segunda.jpg", contentType: "image/jpeg", size: 100 },
        ],
      },
    },
    {
      timestamp: 1790000003000,
      syncMessage: {
        sentMessage: {
          destination: "+351910000001", destinationNumber: "+351910000001",
          timestamp: 1790000003000, message: "mensagem do telemóvel",
        },
      },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000002600,
      dataMessage: {
        timestamp: 1790000002600,
        groupInfo: { groupId: "grp1" },
        delete: { targetTimestamp: 1790000002000 },
      },
    },
  ],
}));

let server = null;
let stderr = "";

function startServer() {
  stderr = "";
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: HERE,
    env: {
      ...process.env,
      PORT: String(PORT),
      SIGNAL_CLI_BIN: fakePath,
      SIGNAL_FAKE_FIXTURE: fixturePath,
      SIGNAL_FAKE_LOG: logPath,
      SIGNAL_FAKE_STATE: statePath,
      SIGNAL_SESSION_DIR: sessionDir,
      SIGNAL_CLI_DATA_DIR: dataDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stderr.on("data", (c) => { stderr += c; });
  return server;
}

async function stopServer() {
  if (!server) return;
  const proc = server;
  server = null;
  proc.kill();
  await new Promise((r) => {
    proc.once("exit", r);
    setTimeout(r, 3000);
  });
}

async function waitFor(fn, timeoutMs = 10000) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) { lastErr = e; }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw lastErr ?? new Error("timeout");
}

const getJson = async (path) => (await fetch(`${BASE}${path}`)).json();

try {
  // ---- Instância 1: conta já ligada no signal-cli ----
  writeState({ linked: true });
  startServer();

  const health = await waitFor(async () => {
    const r = await fetch(`${BASE}/health`);
    return r.ok ? await r.json() : null;
  });
  assert.equal(health.ok, true);

  const caps = await getJson("/capabilities");
  assert.ok(caps.capabilities.includes("sendText"));
  assert.ok(caps.capabilities.includes("media"), "Signal declara media (envia/recebe imagens)");
  assert.ok(!caps.capabilities.includes("edit"), "Signal não edita mensagens");
  assert.ok(!caps.capabilities.includes("calls") && !caps.capabilities.includes("videoCalls"),
    "signal-cli não faz chamadas — botões não aparecem");

  const auth = await waitFor(async () => {
    const a = await getJson("/auth/status");
    return a.state === "logged_in" ? a : null;
  });
  assert.match(auth.detail, /signal-cli/);

  const convs = await waitFor(async () => {
    const list = await getJson("/conversations");
    return list.some((c) => c.title === "Ana Martins") ? list : null;
  });
  assert.ok(convs.some((c) => c.title === "Equipa Signal"), "grupo do signal-cli aparece");
  const anaConv = convs.find((c) => c.title === "Ana Martins");
  assert.match(anaConv?.avatarUrl ?? "", /^\/media\/avatar-/, "avatar do contacto servido via /media");

  const msgs = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
    const ola = list.find((m) => m.text === "Olá Signal");
    return ola?.reactions?.includes("❤️") ? list : null;
  });
  assert.ok(msgs.some((m) => m.text === "Olá Signal"), `mensagem recebida normalizada: ${JSON.stringify(msgs)}`);
  assert.ok(msgs.some((m) => m.text === "mensagem do telemóvel" && m.side === "out"),
    `syncMessage.sentMessage aparece como enviada: ${JSON.stringify(msgs)}`);

  const groupMsgs = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("grp1")}/messages`);
    const del = list.find((m) => m.id.endsWith(":1790000002000"));
    return del?.deleted ? list : null;
  });
  const deletedMsg = groupMsgs.find((m) => m.id.endsWith(":1790000002000"));
  assert.equal(deletedMsg.text, "[mensagem apagada]");
  assert.equal(deletedMsg.deleted, true);
  assert.ok(!deletedMsg.attachments, "apagada não mantém anexos");

  const sent = await (
    await fetch(`${BASE}/messages/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: "+351910000001", text: "olá de volta" }),
    })
  ).json();
  assert.equal(sent.status, "delivered");
  assert.equal(sent.text, "olá de volta");
  const log1 = readFileSync(logPath, "utf8");
  assert.ok(log1.includes("olá de volta"), "daemon falso recebeu o envio");
  assert.ok(log1.includes('"recipient":["+351910000001"]'), `send usa recipient em array: ${log1}`);

  const reactRes = await fetch(`${BASE}/messages/react`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: sent.id, reaction: "👍" }),
  });
  assert.equal(reactRes.status, 200, "reagir devolve 200");
  assert.ok(readFileSync(logPath, "utf8").includes("sendReaction"), "reação usa sendReaction");

  const editRes = await fetch(`${BASE}/messages/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: sent.id, text: "x" }),
  });
  assert.equal(editRes.status, 501, "editar devolve 501 honesto");

  // ---- Imagens: receber (todos os anexos + url), /media/:id e enviar ----
  const TINY_PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const withImage = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
    return list.some((m) => m.attachments?.some((a) => a.id === "att-img-1")) ? list : null;
  });
  const imgMsg = withImage.find((m) => m.attachments?.some((a) => a.id === "att-img-1"));
  assert.equal(imgMsg.attachments.length, 2, `todos os anexos são normalizados: ${JSON.stringify(imgMsg.attachments)}`);
  const firstAtt = imgMsg.attachments.find((a) => a.id === "att-img-1");
  assert.equal(firstAtt.kind, "image");
  assert.equal(firstAtt.mimeType, "image/png");
  assert.equal(firstAtt.url, "/media/att-img-1");
  assert.equal(firstAtt.width, 8);
  assert.equal(imgMsg.text, "a nossa foto", "caption do anexo vence o body vazio da foto");

  const mediaRes = await fetch(`${BASE}/media/att-img-1`);
  assert.equal(mediaRes.status, 200, "GET /media/:id serve os bytes do RPC attachment");
  assert.match(mediaRes.headers.get("content-type") ?? "", /image\/png/);
  const mediaBytes = Buffer.from(await mediaRes.arrayBuffer());
  assert.ok(mediaBytes.equals(Buffer.from(TINY_PNG_B64, "base64")), "bytes servidos = bytes do anexo falso");
  const logMedia = readFileSync(logPath, "utf8");
  assert.ok(
    logMedia.includes('"getAttachment"') && logMedia.includes('"id":"att-img-1"') && logMedia.includes('"recipient":"+351910000001"'),
    "getAttachment recebe {id, recipient} da conversa DM",
  );

  const missingRes = await fetch(`${BASE}/media/nao-existe`);
  assert.equal(missingRes.status, 404, "media desconhecido devolve 404 JSON");

  const imgSentRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "+351910000001",
      text: "",
      attachments: [{
        name: "pasted-image-1.png", meta: "PNG · 2 KB", kind: "image",
        mimeType: "image/png", sizeBytes: 68, dataBase64: TINY_PNG_B64,
      }],
    }),
  });
  assert.equal(imgSentRes.status, 200, "envio só-imagem é aceite (sem texto)");
  const imgSent = await imgSentRes.json();
  assert.equal(imgSent.text, "");
  assert.equal(imgSent.attachments?.[0]?.kind, "image");
  assert.match(imgSent.attachments?.[0]?.url ?? "", /^\/media\/upload-/);
  assert.ok(!("dataBase64" in (imgSent.attachments?.[0] ?? {})), "resposta nunca devolve bytes");
  const logImg = readFileSync(logPath, "utf8");
  assert.ok(
    logImg.includes(`data:image/png;filename=pasted-image-1.png;base64,${TINY_PNG_B64}`),
    `signal-cli recebeu data URI com filename+base64: ${logImg.slice(-500)}`,
  );

  const bigRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "+351910000001",
      text: "",
      attachments: [{
        name: "enorme.png", meta: "PNG", kind: "image", mimeType: "image/png",
        dataBase64: Buffer.alloc(10 * 1024 * 1024 + 1, 7).toString("base64"),
      }],
    }),
  });
  assert.equal(bigRes.status, 400, "imagem >10MB é rejeitada no servidor");
  assert.match((await bigRes.json()).error ?? "", /demasiado grande/);

  const noBytesRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "+351910000001",
      text: "",
      attachments: [{ name: "foto.png", meta: "PNG · 2 KB", kind: "image", mimeType: "image/png" }],
    }),
  });
  assert.equal(noBytesRes.status, 400, "anexo sem bytes + sem texto não vira mensagem vazia");
  assert.match((await noBytesRes.json()).error ?? "", /sem dados/);

  // ---- Hide: ocultar mensagem na bridge (não volta no sync) ----
  const hideRes = await fetch(`${BASE}/messages/hide`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: sent.id }),
  });
  assert.equal(hideRes.status, 200, "hide devolve 200");
  const afterHide = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
  assert.ok(!afterHide.some((m) => m.id === sent.id), "mensagem ocultada sai da lista da bridge");

  await stopServer();

  // ---- Instância 2: sem conta — fluxo de QR completo ----
  writeState({ linked: false });
  startServer();
  await waitFor(async () => {
    const r = await fetch(`${BASE}/health`);
    return r.ok ? await r.json() : null;
  });

  const loggedOut = await getJson("/auth/status");
  assert.equal(loggedOut.state, "logged_out", `sem conta devolve logged_out limpo: ${JSON.stringify(loggedOut)}`);

  const qr1 = (await getJson("/auth/qr")).qr;
  assert.ok(typeof qr1 === "string" && qr1.startsWith("sgnl://linkdevice?"), `QR é o URI de aprovisionamento: ${qr1}`);
  const qr2 = (await getJson("/auth/qr")).qr;
  assert.equal(qr2, qr1, "segundo pedido de QR devolve o MESMO URI enquanto finishLink espera");

  const during = await getJson("/auth/status");
  assert.equal(during.state, "waiting_qr", `durante o link, status é waiting_qr sem sondar: ${JSON.stringify(during)}`);

  const loggedIn = await waitFor(async () => {
    const a = await getJson("/auth/status");
    return a.state === "logged_in" ? a : null;
  }, 15000);
  assert.match(loggedIn.detail, /signal-cli/);
  assert.ok(existsSync(logPath) && readFileSync(logPath, "utf8").includes("finishLink"), "finishLink foi chamado uma vez");

  console.log("signal bridge: OK (daemon falso; sem conta real)");
} catch (err) {
  console.error("signal bridge: FALHOU\n", err, "\nstderr:", stderr.slice(-2000));
  process.exitCode = 1;
} finally {
  await stopServer();
}
