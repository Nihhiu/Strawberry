// Teste da bridge Signal contra um signal-cli FALSO (fixture JSON-RPC).
// Não toca em nenhuma conta real: o "signal-cli" aqui é um script .mjs gerado
// em temp que implementa o modo jsonRpc moderno (listAccounts/startLink/
// finishLink/listContacts/listGroups/send/sendReaction/sendSyncRequest) e
// emite eventos receive. O estado ligado/desligado vive num ficheiro para o
// fluxo de QR (segunda instância) arrancar "sem conta".
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
// Bruno só tem avatar de PERFIL (profile-*), nunca contact-*.
writeFileSync(
  join(dataDir, "avatars", "profile-+351910000002"),
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]),
);

const readState = () => { try { return JSON.parse(readFileSync(statePath, "utf8")); } catch { return { linked: true }; } };
const writeState = (s) => writeFileSync(statePath, JSON.stringify(s));

writeFileSync(fakePath, `
import { readFileSync, appendFileSync, writeFileSync } from "node:fs";
const fixture = JSON.parse(readFileSync(process.env.SIGNAL_FAKE_FIXTURE, "utf8"));
const readState = () => { try { return JSON.parse(readFileSync(process.env.SIGNAL_FAKE_STATE, "utf8")); } catch { return { linked: true }; } };
const writeState = (s) => writeFileSync(process.env.SIGNAL_FAKE_STATE, JSON.stringify(s));
let seq = 1890000000000;
try { appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ spawnPid: process.pid }) + "\\n"); } catch {}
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
      if (!readState().linked) { reply([]); }
      else if (req.params?.allRecipients) {
        // Como o real: inclui a própria conta (só via allRecipients) com profile.*
        reply([...fixture.contacts, { number: "+351910000099", uuid: "fake-aci", name: "", profile: { givenName: "Test", familyName: "User" } }]);
      } else { reply(fixture.contacts); }
    } else if (req.method === "listGroups") {
      reply(readState().linked ? fixture.groups : []);
    } else if (req.method === "send") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify(req.params) + "\\n");
      if (req.params?.message === "__HANG__") {
        // Simula signal-cli vivo mas bloqueado (ex.: lock de configuração):
        // não responde para forçar o timeout e a recuperação do rpc.
      } else {
        reply({ timestamp: (seq += 1000) });
      }
    } else if (req.method === "sendTyping") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ sendTyping: req.params }) + "\\n");
      reply(null);
    } else if (req.method === "sendReceipt") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ sendReceipt: req.params }) + "\\n");
      reply(null);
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
    } else if (req.method === "getAvatar") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ getAvatar: req.params }) + "\\n");
      reply({ data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=" });
    } else if (req.method === "remoteDelete") {
      appendFileSync(process.env.SIGNAL_FAKE_LOG, JSON.stringify({ remoteDelete: req.params }) + "\\n");
      reply({ timestamp: (seq += 1000) });
    } else if (req.method === "sendSyncRequest") {
      reply(null);
    } else {
      reply(null);
    }
  }
});
`);

writeFileSync(fixturePath, JSON.stringify({
  contacts: [
    { number: "+351910000001", uuid: "uuid-ana", name: "Ana Martins" },
    { number: "+351910000002", uuid: "uuid-bruno", name: "Bruno Profile" },
  ],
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
      // Citação: author é identificador (número) — a bridge resolve o nome.
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000003500,
      dataMessage: {
        timestamp: 1790000003500, message: "a responder-te",
        quote: { author: "+351910000001", text: "Olá Signal", timestamp: 1790000001000 },
      },
    },
    {
      // Citação a MIM (+351910000099 = a minha conta): author deve ser o nome do perfil ("Test User" via listContacts detalhado).
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000003600,
      dataMessage: {
        timestamp: 1790000003600, message: "concordo contigo",
        quote: { author: "+351910000099", text: "mensagem do telemóvel", timestamp: 1790000003000 },
      },
    },
    {
      // Citação SEM texto (sync do telemóvel): o servidor preenche a partir
      // da mensagem alvo (quote.id aponta ao "Olá Signal" já guardado).
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000004500,
      dataMessage: {
        timestamp: 1790000004500, message: "a citar sem texto",
        quote: { id: 1790000001000, authorNumber: "+351910000001", authorUuid: "uuid-ana" },
      },
    },
    {
      // Citação só com authorUuid: resolve pelo alias uuid->número.
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000004600,
      dataMessage: {
        timestamp: 1790000004600, message: "a citar por uuid",
        quote: { id: 1790000001000, authorUuid: "uuid-ana", text: "Olá Signal" },
      },
    },
    {
      // Recibos da mensagem do telemóvel: DELIVERY → READ; um DELIVERY tardio
      // depois do READ nunca pode descer o estado.
      source: "+351910000001", sourceNumber: "+351910000001", timestamp: 1790000003700,
      receiptMessage: { when: 1790000003700, isDelivery: true, timestamps: [1790000003000] },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", timestamp: 1790000003800,
      receiptMessage: { when: 1790000003800, isRead: true, timestamps: [1790000003000] },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", timestamp: 1790000003900,
      receiptMessage: { when: 1790000003900, isDelivery: true, timestamps: [1790000003000] },
    },
    {
      // Outra mensagem minha (telemóvel) SEM receiptMessage: o "seen" chega
      // só por syncMessage.readMessages (JsonSyncReadMessage{ sender*, ts }).
      timestamp: 1790000008000,
      syncMessage: {
        sentMessage: {
          destination: "+351910000001", destinationNumber: "+351910000001",
          timestamp: 1790000008000, message: "outra do telemóvel",
        },
      },
    },
    {
      timestamp: 1790000008100,
      syncMessage: {
        readMessages: [{ sender: "+351910000001", senderNumber: "+351910000001", timestamp: 1790000008000 }],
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
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000006000,
      dataMessage: { timestamp: 1790000006000, message: "para editar" },
    },
    {
      // Forma REAL do signal-cli 0.14: edição de outra pessoa =
      // envelope.editMessage {targetSentTimestamp, dataMessage} (sem dataMessage).
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000007000,
      editMessage: {
        targetSentTimestamp: 1790000006000,
        dataMessage: { timestamp: 1790000007000, message: "para editar (editado)" },
      },
    },
    {
      // Edição MINHA no telemóvel (sync): sentMessage.editMessage.dataMessage.
      // Mensagem dedicada para não perturbar as asserções sobre a do telemóvel.
      timestamp: 1790000020000,
      syncMessage: {
        sentMessage: {
          destination: "+351910000001", destinationNumber: "+351910000001",
          timestamp: 1790000020000, message: "minha para editar no telemóvel",
        },
      },
    },
    {
      timestamp: 1790000021000,
      syncMessage: {
        sentMessage: {
          destination: "+351910000001", destinationNumber: "+351910000001",
          editMessage: {
            targetSentTimestamp: 1790000020000,
            dataMessage: { timestamp: 1790000021000, message: "minha para editar no telemóvel (editada)" },
          },
        },
      },
    },
    {
      // Edição em GRUPO: o groupId vem de editMessage.dataMessage.groupInfo.
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000022000,
      dataMessage: {
        timestamp: 1790000022000, message: "grupo para editar",
        groupInfo: { groupId: "grp1" },
      },
    },
    {
      source: "+351910000001", sourceNumber: "+351910000001", sourceName: "Ana Martins", timestamp: 1790000023000,
      editMessage: {
        targetSentTimestamp: 1790000022000,
        dataMessage: {
          timestamp: 1790000023000, message: "grupo para editar (editado)",
          groupInfo: { groupId: "grp1" },
        },
      },
    },
    {
      // Contacto NOVO via syncMessage (sync do telemóvel): deve gerar
      // conversation.updated e aparecer na lista sem restart da bridge.
      timestamp: 1790000009500,
      syncMessage: { contacts: [{ number: "+351910000003", uuid: "uuid-carla", name: "Carla Nova" }] },
    },
    {
      // Typing DM (número+uuid): START.
      source: "+351910000001", sourceNumber: "+351910000001", sourceUuid: "uuid-ana", timestamp: 1790000010000,
      typingMessage: { action: "START_TYPING", timestamp: 1790000010000 },
    },
    {
      // Typing DM só-uuid (sem sourceNumber): tem de canonicalizar para o
      // número via aliases, senão não bate com a conversa aberta.
      sourceUuid: "uuid-ana", timestamp: 1790000010500,
      typingMessage: { action: "START_TYPING", timestamp: 1790000010500 },
    },
    {
      // Typing em grupo: groupId base64 do grupo.
      source: "+351910000001", sourceNumber: "+351910000001", timestamp: 1790000011000,
      typingMessage: { action: "START_TYPING", timestamp: 1790000011000, groupId: "grp1" },
    },
    {
      // Typing DM: STOP.
      source: "+351910000001", sourceNumber: "+351910000001", sourceUuid: "uuid-ana", timestamp: 1790000012000,
      typingMessage: { action: "STOP_TYPING", timestamp: 1790000012000 },
    },
  ],
}));

let server = null;
let stderr = "";
let setupRoot = null;
let setupDownloadServer = null;

function startServer(extraEnv = {}) {
  stderr = "";
  const env = {
    ...process.env,
    PORT: String(PORT),
    SIGNAL_CLI_BIN: fakePath,
    SIGNAL_FAKE_FIXTURE: fixturePath,
    SIGNAL_FAKE_LOG: logPath,
    SIGNAL_FAKE_STATE: statePath,
    SIGNAL_SESSION_DIR: sessionDir,
    SIGNAL_CLI_DATA_DIR: dataDir,
    SIGNAL_RECONNECT_BASE_MS: "300",
    SIGNAL_REQUEST_TIMEOUT_MS: "500",
  };
  // Overrides sem depender da capitalização das variáveis no Windows (Path/PATH).
  for (const [key, value] of Object.entries(extraEnv)) {
    for (const existing of Object.keys(env)) {
      if (existing.toLowerCase() === key.toLowerCase()) delete env[existing];
    }
    env[key] = value;
  }
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: HERE,
    env,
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
const postJson = async (path, body = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const spawnPids = () => {
  try {
    return (readFileSync(logPath, "utf8").match(/"spawnPid":(\d+)/g) ?? []).map((s) => Number(s.match(/\d+/)[0]));
  } catch { return []; }
};

/**
 * Fixture do setup: arquivos .tar.gz falsos servidos por HTTP local, catálogo
 * com os URLs/hashes reais desses arquivos e um PATH controlado (só tar/gzip)
 * para o preflight não apanhar o Java/signal-cli da máquina que corre o teste.
 */
async function createSetupFixture() {
  const root = mkdtempSync(join(tmpdir(), "strawberry-signal-setup-test-"));
  const binDir = join(root, "bin");
  mkdirSync(binDir, { recursive: true });
  const isWin = process.platform === "win32";
  const javaName = isWin ? "java.exe" : "java";
  const cliBinName = isWin ? "signal-cli.bat" : "signal-cli";
  let tarCmd;
  if (isWin) {
    const sys32 = join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32");
    const realTar = join(sys32, "tar.exe");
    if (!existsSync(realTar)) throw new Error(`tar.exe não encontrado em ${realTar}`);
    copyFileSync(realTar, join(binDir, "tar.exe"));
    tarCmd = join(binDir, "tar.exe");
  } else {
    const whichTar = spawnSync("which", ["tar"], { encoding: "utf8" });
    const realTar = (whichTar.stdout ?? "").trim() || "/usr/bin/tar";
    copyFileSync(realTar, join(binDir, "tar"));
    chmodSync(join(binDir, "tar"), 0o755);
    tarCmd = join(binDir, "tar");
    // GNU tar chama gzip externo em -xzf; o PATH do servidor de teste só tem binDir.
    const whichGzip = spawnSync("which", ["gzip"], { encoding: "utf8" });
    const realGzip = (whichGzip.stdout ?? "").trim();
    if (realGzip) {
      copyFileSync(realGzip, join(binDir, "gzip"));
      chmodSync(join(binDir, "gzip"), 0o755);
    }
  }

  const cliBuild = join(root, "cli-build");
  const cliRoot = join(cliBuild, "signal-cli-0.14.11");
  mkdirSync(join(cliRoot, "bin"), { recursive: true });
  mkdirSync(join(cliRoot, "lib"), { recursive: true });
  writeFileSync(join(cliRoot, "bin", cliBinName), "fixture");
  if (!isWin) chmodSync(join(cliRoot, "bin", cliBinName), 0o755);
  writeFileSync(join(cliRoot, "lib", "signal-cli-0.14.11.jar"), "fixture");

  const jreBuild = join(root, "jre-build");
  const jreRoot = join(jreBuild, "jdk-25.0.5.1+2-jre");
  mkdirSync(join(jreRoot, "bin"), { recursive: true });
  writeFileSync(join(jreRoot, "bin", javaName), "fixture");
  if (!isWin) chmodSync(join(jreRoot, "bin", javaName), 0o755);

  const signalArchivePath = join(root, "signal-cli.tar.gz");
  const jreArchivePath = join(root, "jre.tar.gz");
  execFileSync(tarCmd, ["-czf", signalArchivePath, "-C", cliBuild, "signal-cli-0.14.11"], { stdio: "pipe" });
  execFileSync(tarCmd, ["-czf", jreArchivePath, "-C", jreBuild, "jdk-25.0.5.1+2-jre"], { stdio: "pipe" });
  const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
  const signalArchive = readFileSync(signalArchivePath);
  const jreArchive = readFileSync(jreArchivePath);
  // No Windows o JRE oficial é .zip (bsdtar extrai zip); testa esse caminho
  // em vez do tar.gz que só existe para macOS/Linux.
  let jreZipArchive = null;
  if (isWin) {
    const jreZipPath = join(root, "jre.zip");
    execFileSync(tarCmd, ["-a", "-cf", jreZipPath, "-C", jreBuild, "jdk-25.0.5.1+2-jre"], { stdio: "pipe" });
    jreZipArchive = readFileSync(jreZipPath);
  }
  const jreServed = jreZipArchive ?? jreArchive;
  const jreRoute = jreZipArchive ? "/jre.zip" : "/jre.tar.gz";
  const slowArchive = Buffer.concat([signalArchive, Buffer.alloc(1024 * 1024, 0)]);
  const signalSha = sha256(signalArchive);
  const jreSha = sha256(jreServed);
  const platformKey = `${process.platform}-${process.arch}`;

  const downloadLog = [];
  const downloadServer = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    downloadLog.push(path);
    if (path === "/slow-signal.tar.gz") {
      res.writeHead(200, {
        "Content-Type": "application/gzip",
        "Content-Length": String(slowArchive.length),
      });
      let offset = 0;
      let timer = null;
      const stop = () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
      const pump = () => {
        if (res.destroyed) return stop();
        if (offset >= slowArchive.length) {
          stop();
          res.end();
          return;
        }
        const chunk = slowArchive.subarray(offset, offset + 32 * 1024);
        offset += chunk.length;
        res.write(chunk);
      };
      res.on("close", stop);
      pump();
      if (offset < slowArchive.length) timer = setInterval(pump, 150);
      return;
    }
    const map = {
      "/signal-cli.tar.gz": signalArchive,
      "/jre.tar.gz": jreArchive,
      ...(jreZipArchive ? { "/jre.zip": jreZipArchive } : {}),
    };
    const buf = map[path];
    if (!buf) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/gzip", "Content-Length": String(buf.length) });
    res.end(buf);
  });
  await new Promise((resolve) => downloadServer.listen(0, "127.0.0.1", resolve));
  const downloadBase = `http://127.0.0.1:${downloadServer.address().port}`;

  return {
    root,
    binDir,
    signalArchive,
    jreArchive,
    jreServed,
    jreRoute,
    slowArchive,
    signalSha,
    jreSha,
    downloadBase,
    downloadServer,
    downloadLog,
    writeCatalog(name, { signal = {}, jre = {} } = {}) {
      const file = join(root, `catalog-${name}.json`);
      writeFileSync(file, JSON.stringify({
        signalCli: {
          url: `${downloadBase}/signal-cli.tar.gz`,
          sha256: signalSha,
          downloadBytes: signalArchive.length,
          installBytes: 150_000,
          ...signal,
        },
        jreArchives: {
          [platformKey]: {
            archive: jreZipArchive ? "zip" : "tar.gz",
            url: `${downloadBase}${jreRoute}`,
            sha256: jreSha,
            downloadBytes: jreServed.length,
            installBytes: 200_000,
            ...jre,
          },
        },
      }));
      return file;
    },
    serverEnv(tag, toolsDir, catalogPath) {
      const session = join(root, `session-${tag}`);
      const data = join(root, `data-${tag}`);
      mkdirSync(session, { recursive: true });
      mkdirSync(data, { recursive: true });
      return {
        SIGNAL_CLI_BIN: "",
        SIGNAL_SETUP_CATALOG: catalogPath,
        STRAWBERRY_TOOLS_DIR: toolsDir,
        STRAWBERRY_SESSION_DIR: session,
        SIGNAL_SESSION_DIR: session,
        SIGNAL_CLI_DATA_DIR: data,
        JAVA_HOME: join(root, "no-java-home"),
        PATH: binDir,
      };
    },
  };
}

// Store pré-semeado: citações HISTÓRICAS guardadas pela bridge antiga com o
// número cru como autor — ao servir, têm de aparecer resolvidas para nome.
mkdirSync(sessionDir, { recursive: true });
writeFileSync(join(sessionDir, "bridge-store.json"), JSON.stringify({
  version: 1, contacts: {}, contactAliases: {}, groups: {}, chats: {},
  messagesByConv: {
    "+351910000001": [
      {
        id: "+351910000001:1790000009000", conversationId: "com.strawberry.signal:+351910000001",
        side: "in", authorName: "Ana Martins", text: "responde à histórica", ts: 1790000009000,
        atLabel: "21:00", status: "received",
        replyTo: { author: "+351910000001", text: "Olá Signal" },
      },
      {
        id: "+351910000001:1790000009100", conversationId: "com.strawberry.signal:+351910000001",
        side: "in", authorName: "Ana Martins", text: "responde à minha histórica", ts: 1790000009100,
        atLabel: "21:01", status: "received",
        replyTo: { author: "+351910000099", text: "mensagem do telemóvel" },
      },
    ],
  },
  records: {}, hiddenByConv: {}, avatarUrls: {},
}));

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
  assert.ok(caps.capabilities.includes("edit"), "Signal declara edit (send com editTimestamp)");
  assert.ok(caps.capabilities.includes("delete"), "Signal declara delete (remoteDelete)");
  assert.ok(caps.capabilities.includes("readReceipts"), "Signal declara readReceipts (receiptMessage)");
  assert.ok(caps.capabilities.includes("typing"), "Signal declara typing (sendTyping + typingMessage)");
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
  const brunoConv = convs.find((c) => c.title === "Bruno Profile");
  assert.match(brunoConv?.avatarUrl ?? "", /^\/media\/avatar-/, "avatar só-profile (profile-*) também é servido");
  const withCarla = await waitFor(async () => {
    const list = await getJson("/conversations");
    return list.some((c) => c.title === "Carla Nova") ? list : null;
  });
  assert.ok(withCarla.some((c) => c.title === "Carla Nova"), "contacto novo via syncMessage aparece sem restart");

  const msgs = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
    const ola = list.find((m) => m.text === "Olá Signal");
    return ola?.reactions?.includes("❤️") ? list : null;
  });
  assert.ok(msgs.some((m) => m.text === "Olá Signal"), `mensagem recebida normalizada: ${JSON.stringify(msgs)}`);
  assert.ok(msgs.some((m) => m.text === "mensagem do telemóvel" && m.side === "out"),
    `syncMessage.sentMessage aparece como enviada: ${JSON.stringify(msgs)}`);

  // Citações: author resolvido para nome (e "Eu" quando sou eu), id derivado.
  const quoted = msgs.find((m) => m.text === "a responder-te");
  assert.equal(quoted?.replyTo?.author, "Ana Martins", `quote.author (número) vira nome: ${JSON.stringify(quoted?.replyTo)}`);
  assert.equal(quoted?.replyTo?.id, "+351910000001:1790000001000", "replyTo.id deriva de quote.timestamp");
  assert.ok(!quoted?.replyTo?.authorIsYou, "quote da Ana não é marcada como minha");
  const quotedMe = msgs.find((m) => m.text === "concordo contigo");
  assert.equal(quotedMe?.replyTo?.author, "Test User", `quote minha usa o nome do perfil: ${JSON.stringify(quotedMe?.replyTo)}`);
  assert.equal(quotedMe?.replyTo?.authorIsYou, true, "quote minha marcada authorIsYou (UI mostra You/Eu local)");
  const quotedNoText = msgs.find((m) => m.text === "a citar sem texto");
  assert.equal(quotedNoText?.replyTo?.text, "Olá Signal", `texto da citação preenchido pelo alvo: ${JSON.stringify(quotedNoText?.replyTo)}`);
  assert.equal(quotedNoText?.replyTo?.author, "Ana Martins");
  const quotedUuid = msgs.find((m) => m.text === "a citar por uuid");
  assert.equal(quotedUuid?.replyTo?.author, "Ana Martins", `quote só-UUID resolve pelo alias: ${JSON.stringify(quotedUuid?.replyTo)}`);
  // Históricas guardadas com número cru: resolvidas ao servir.
  const hist = msgs.find((m) => m.text === "responde à histórica");
  assert.equal(hist?.replyTo?.author, "Ana Martins", `autor histórico (número) vira nome: ${JSON.stringify(hist?.replyTo)}`);
  assert.ok(!hist?.replyTo?.authorIsYou, "histórica da Ana não é marcada como minha");
  const histMe = msgs.find((m) => m.text === "responde à minha histórica");
  assert.equal(histMe?.replyTo?.author, "Test User", `autor histórico meu vira o nome do perfil: ${JSON.stringify(histMe?.replyTo)}`);
  assert.equal(histMe?.replyTo?.authorIsYou, true, "histórica minha marcada authorIsYou ao servir");

  // Recibos: DELIVERY→READ aplica upgrade-only (DELIVERY tardio não desce).
  const phoneList = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
    return list.find((m) => m.text === "mensagem do telemóvel")?.status === "read" ? list : null;
  });
  assert.equal(
    phoneList.find((m) => m.text === "mensagem do telemóvel")?.status, "read",
    "receiptMessage READ marca a mensagem como lida, sem downgrade tardio",
  );

  // Sync readMessages também marca "seen" (sem receiptMessage para esta).
  const syncReadList = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
    return list.find((m) => m.text === "outra do telemóvel")?.status === "read" ? list : null;
  });
  assert.equal(
    syncReadList.find((m) => m.text === "outra do telemóvel")?.status, "read",
    "syncMessage.readMessages marca a mensagem como vista",
  );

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
  assert.equal(sent.status, "sent", "sem recibo ainda: nasce 'sent' (não 'delivered' inventado)");
  assert.equal(sent.text, "olá de volta");
  const log1 = readFileSync(logPath, "utf8");
  assert.ok(log1.includes("olá de volta"), "daemon falso recebeu o envio");
  assert.ok(log1.includes('"recipient":["+351910000001"]'), `send usa recipient em array: ${log1}`);

  // ---- signal-cli vivo mas bloqueado: timeout mata e o pedido seguinte recupera ----
  // Sem recuperação, um processo preso (ex.: à espera do lock do ficheiro de
  // configuração) deixava todos os send/edit seguintes em timeout para sempre.
  const pidsBeforeHang = spawnPids();
  const hangRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", text: "__HANG__" }),
  });
  assert.equal(hangRes.status, 500, "processo bloqueado devolve erro (não 200)");
  const hangBody = await hangRes.json();
  assert.match(hangBody.error ?? "", /timeout do signal-cli em send/, `erro de timeout claro: ${JSON.stringify(hangBody)}`);
  await waitFor(
    async () => (spawnPids().length > pidsBeforeHang.length ? spawnPids() : null),
    10000,
  );
  const afterHangRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", text: "depois do timeout" }),
  });
  assert.equal(afterHangRes.status, 200, `envio seguinte recupera: ${await afterHangRes.clone().text()}`);

  // ---- Reply: quoteTimestamp + quoteAuthor(identificador) + quoteMessage ----
  const replyRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "+351910000001", text: "a mentir",
      replyTo: { id: "+351910000001:1790000001000", author: "Ana Martins", text: "Olá Signal" },
    }),
  });
  assert.equal(replyRes.status, 200, `reply devolve 200: ${await replyRes.clone().text()}`);
  const replySent = await replyRes.json();
  assert.equal(replySent.status, "sent");
  assert.equal(replySent.replyTo?.author, "Ana Martins", "reply devolvido traz o nome resolvido");
  assert.equal(replySent.replyTo?.id, "+351910000001:1790000001000");
  const logReply = readFileSync(logPath, "utf8");
  assert.ok(
    logReply.includes('"quoteTimestamp":1790000001000')
      && logReply.includes('"quoteAuthor":"+351910000001"')
      && logReply.includes('"quoteMessage":"Olá Signal"'),
    `send inclui quoteTimestamp+quoteAuthor+quoteMessage: ${logReply.slice(-600)}`,
  );

  // Reply a mensagem MINHA (frontend manda author localizado "Eu", sem id):
  // o fallback tem de casar pelo lado + texto, com quoteAuthor = meu número.
  const replyOwnRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "+351910000001", text: "sim, fui eu",
      replyTo: { author: "Eu", text: "mensagem do telemóvel" },
    }),
  });
  assert.equal(replyOwnRes.status, 200, `reply à própria mensagem devolve 200: ${await replyOwnRes.clone().text()}`);
  const logReplyOwn = readFileSync(logPath, "utf8");
  assert.ok(
    logReplyOwn.includes('"quoteTimestamp":1790000003000') && logReplyOwn.includes('"quoteAuthor":"+351910000099"'),
    `reply à própria mensagem cita o meu ts/número: ${logReplyOwn.slice(-600)}`,
  );

  // Reply irresolúvel: falha explícita, nunca envio silencioso sem citação.
  const replyBadRes = await fetch(`${BASE}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: "+351910000001", text: "isto não devia enviar",
      replyTo: { author: "Ninguém", text: "mensagem inexistente xyz" },
    }),
  });
  assert.equal(replyBadRes.status, 404, "reply irresolúvel devolve 404");
  assert.match((await replyBadRes.json()).error ?? "", /citada/);

  const reactRes = await fetch(`${BASE}/messages/react`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: sent.id, reaction: "👍" }),
  });
  assert.equal(reactRes.status, 200, "reagir devolve 200");
  assert.ok(readFileSync(logPath, "utf8").includes("sendReaction"), "reação usa sendReaction");

  const sentTs = sent.id.split(":").pop();
  const editRes = await fetch(`${BASE}/messages/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: sent.id, text: "texto editado" }),
  });
  assert.equal(editRes.status, 200, `editar devolve 200: ${await editRes.clone().text()}`);
  const afterEdit = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
  const editMsg = afterEdit.find((m) => m.id === sent.id);
  assert.equal(editMsg?.text, "texto editado", "mensagem editada fica com o texto novo");
  assert.equal(editMsg?.edited, true, "mensagem editada fica marcada edited");
  const logEdit = readFileSync(logPath, "utf8");
  assert.ok(
    logEdit.includes(`"editTimestamp":${sentTs}`) && logEdit.includes('"message":"texto editado"'),
    `edição usa send com editTimestamp=ts original: ${logEdit.slice(-400)}`,
  );

  const delRes = await fetch(`${BASE}/messages/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: sent.id }),
  });
  assert.equal(delRes.status, 200, "delete devolve 200");
  const logDel = readFileSync(logPath, "utf8");
  assert.ok(
    logDel.includes('"remoteDelete"') && logDel.includes(`"targetTimestamp":${sentTs}`),
    `delete usa remoteDelete com targetTimestamp: ${logDel.slice(-400)}`,
  );
  const afterDel = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
  const delMsg = afterDel.find((m) => m.id === sent.id);
  assert.equal(delMsg?.deleted, true, "mensagem apagada fica tombstone local");
  assert.equal(delMsg?.text, "[mensagem apagada]");

  // Apagar mensagem DE OUTRA PESSOA: a bridge recusa (só as minhas).
  const delOtherRes = await fetch(`${BASE}/messages/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageId: "+351910000001:1790000001000" }),
  });
  assert.equal(delOtherRes.status, 400, "delete de mensagem alheia devolve 400");

  // ---- Typing de saída: POST /messages/typing → rpc sendTyping ----
  // Verificado no jar 0.14.11: dests recipient/group-id/stop (como no send).
  const typStart = await fetch(`${BASE}/messages/typing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", typing: true }),
  });
  assert.equal(typStart.status, 200, "typing START devolve 200");
  let logTyping = readFileSync(logPath, "utf8");
  assert.ok(
    logTyping.includes('"sendTyping"') && logTyping.includes('"recipient":["+351910000001"]'),
    `typing DM usa sendTyping {recipient:[id]}: ${logTyping.slice(-400)}`,
  );

  const typStop = await fetch(`${BASE}/messages/typing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "com.strawberry.signal:+351910000001", typing: false }),
  });
  assert.equal(typStop.status, 200, "typing STOP (id com prefixo) devolve 200");
  logTyping = readFileSync(logPath, "utf8");
  assert.ok(logTyping.includes('"stop":true'), `typing STOP envia {stop:true}: ${logTyping.slice(-400)}`);

  const typGroup = await fetch(`${BASE}/messages/typing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "grp1", typing: true }),
  });
  assert.equal(typGroup.status, 200, "typing em grupo devolve 200");
  logTyping = readFileSync(logPath, "utf8");
  assert.ok(logTyping.includes('"groupId":"grp1"'), `typing em grupo usa {groupId}: ${logTyping.slice(-400)}`);

  const typEmpty = await fetch(`${BASE}/messages/typing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "", typing: true }),
  });
  assert.equal(typEmpty.status, 400, "typing sem conversa devolve 400");

  // ---- Confirmação de leitura de saída (v1.4): POST /messages/read → rpc sendReceipt ----
  // Contrato do jar 0.14.11: recipient ÚNICO = autor, targetTimestamp=[ts], type read.
  // Sem parâmetro de grupo: em grupo o recibo vai ao autor de cada mensagem.
  const readRes = await fetch(`${BASE}/messages/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "+351910000001", messageIds: ["+351910000001:1790000001000"] }),
  });
  assert.equal(readRes.status, 200, "read devolve 200");
  let logRead = readFileSync(logPath, "utf8");
  assert.ok(
    logRead.includes('"sendReceipt"') &&
      logRead.includes('"recipient":"+351910000001"') &&
      logRead.includes('"targetTimestamp":[1790000001000]') &&
      logRead.includes('"type":"read"'),
    `read DM usa sendReceipt {recipient:autor, targetTimestamp:[ts], type:read}: ${logRead.slice(-400)}`,
  );

  const readGroupOffset = readFileSync(logPath, "utf8").length;
  const readGroupRes = await fetch(`${BASE}/messages/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "grp1", messageIds: ["grp1:1790000002000"] }),
  });
  assert.equal(readGroupRes.status, 200, "read em grupo devolve 200");
  const logReadGroup = readFileSync(logPath, "utf8").slice(readGroupOffset);
  assert.ok(
    logReadGroup.includes('"sendReceipt"') &&
      logReadGroup.includes('"recipient":"+351910000001"') &&
      logReadGroup.includes('"targetTimestamp":[1790000002000]') &&
      !logReadGroup.includes('"groupId"'),
    `read em grupo vai ao autor (sem groupId): ${logReadGroup.slice(-400)}`,
  );

  const readEmpty = await fetch(`${BASE}/messages/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "", messageIds: [] }),
  });
  assert.equal(readEmpty.status, 400, "read sem conversa devolve 400");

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

  // ---- Edição recebida (envelope.editMessage) aplica-se à mensagem alvo ----
  const editedList = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("+351910000001")}/messages`);
    return list.some((m) => m.id.endsWith(":1790000006000") && m.text === "para editar (editado)") ? list : null;
  });
  const editedMsg = editedList.find((m) => m.id.endsWith(":1790000006000"));
  assert.equal(editedMsg.edited, true, "mensagem editada recebida fica marcada edited");
  assert.equal(editedList.filter((m) => m.id.endsWith(":1790000006000")).length, 1, "edição recebida não cria mensagem nova");

  // ---- Edição própria via telemóvel (syncMessage.sentMessage.editMessage) ----
  const phoneEdited = editedList.find((m) => m.id.endsWith(":1790000020000"));
  assert.equal(phoneEdited?.text, "minha para editar no telemóvel (editada)", `edição via sync aplica-se: ${JSON.stringify(phoneEdited)}`);
  assert.equal(phoneEdited?.edited, true, "mensagem editada via telemóvel fica marcada edited");
  assert.equal(editedList.filter((m) => m.id.endsWith(":1790000020000")).length, 1, "edição via sync não cria mensagem nova");

  // ---- Edição em grupo (groupId dentro de editMessage.dataMessage) ----
  const groupEditedList = await waitFor(async () => {
    const list = await getJson(`/conversations/${encodeURIComponent("grp1")}/messages`);
    return list.some((m) => m.id.endsWith(":1790000022000") && m.text === "grupo para editar (editado)") ? list : null;
  });
  const groupEdited = groupEditedList.find((m) => m.id.endsWith(":1790000022000"));
  assert.equal(groupEdited?.edited, true, "mensagem de grupo editada fica marcada edited");
  assert.equal(groupEditedList.filter((m) => m.id.endsWith(":1790000022000")).length, 1, "edição de grupo não cria mensagem nova");

  // ---- Watchdog: o signal-cli falso morre a meio da sessão ----
  // Antes disto a bridge servia a store velha para sempre (só desligar/ligar
  // a extensão recuperava). Agora: onExit → relançamento com backoff →
  // login.updated logged_in por SSE, sem reiniciar a bridge.
  const beforePid = spawnPids().at(-1);
  assert.ok(beforePid, "fake registou o pid ao arrancar");
  const sseCtrl = new AbortController();
  let sseText = "";
  const ssePromise = fetch(`${BASE}/events`, { signal: sseCtrl.signal })
    .then(async (r) => {
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sseText += dec.decode(value, { stream: true });
      }
    })
    .catch(() => {});
  assert.ok(await waitFor(async () => (sseText.includes("strawberry-bridge") ? true : null), 5000), "SSE ligado antes da queda");
  process.kill(beforePid); // SIGTERM ao fake — simula queda do signal-cli real
  await waitFor(
    async () => (spawnPids().length >= 2 && spawnPids().at(-1) !== beforePid ? spawnPids() : null),
    15000,
  );
  await waitFor(
    async () => (sseText.includes('"type":"login.updated"') && sseText.includes('"state":"logged_in"') ? true : null),
    10000,
  );
  const afterRevive = await getJson("/auth/status");
  assert.equal(afterRevive.state, "logged_in", "após relançamento, volta a logged_in sem restart da bridge");
  const convsAfter = await getJson("/conversations");
  assert.ok(convsAfter.some((c) => c.title === "Ana Martins"), "conversas continuam a ser servidas após a queda");
  // Typing de entrada: no respawn os eventos da fixture re-emitem já com os
  // aliases conhecidos — o DM só-uuid tem de chegar canonicalizado ao número.
  await waitFor(
    async () => (sseText.includes('"type":"typing"') ? true : null),
    10000,
  );
  assert.ok(
    sseText.includes('"conversationId":"com.strawberry.signal:+351910000001","typing":true'),
    `typing DM (incl. só-uuid canonicalizado) chega por SSE: ${sseText.slice(-600)}`,
  );
  assert.ok(
    sseText.includes('"conversationId":"com.strawberry.signal:grp1","typing":true'),
    `typing em grupo chega por SSE: ${sseText.slice(-600)}`,
  );
  assert.ok(
    sseText.includes('"conversationId":"com.strawberry.signal:+351910000001","typing":false'),
    `STOP_TYPING chega por SSE: ${sseText.slice(-600)}`,
  );
  sseCtrl.abort();
  await ssePromise;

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
  await stopServer();

  // ===== Bridge v1.5: setup de dependências (signal-cli + Java 25) =====
  const setup = await createSetupFixture();
  setupRoot = setup.root;
  setupDownloadServer = setup.downloadServer;
  const isWin = process.platform === "win32";
  const javaName = isWin ? "java.exe" : "java";
  const cliBinName = isWin ? "signal-cli.bat" : "signal-cli";
  const waitHealth = () =>
    waitFor(async () => {
      const r = await fetch(`${BASE}/health`);
      return r.ok ? true : null;
    });

  // ---- A: em falta → cartão de permissão (sem downloads) → instalar → pronto ----
  const toolsA = join(setup.root, "tools-a");
  const catalogA = setup.writeCatalog("a");
  startServer(setup.serverEnv("a", toolsA, catalogA));
  await waitHealth();

  const needed = await getJson("/auth/status");
  assert.equal(needed.state, "error", `sem ferramentas o estado é error: ${JSON.stringify(needed)}`);
  assert.equal(needed.setup?.status, "needed", `setup needed com artefactos: ${JSON.stringify(needed.setup)}`);
  assert.equal(needed.setup.canInstall, true);
  assert.deepEqual(needed.setup.artifacts.map((a) => a.id), ["signal-cli", "jre"]);
  const cliArt = needed.setup.artifacts[0];
  const jreArt = needed.setup.artifacts[1];
  assert.equal(cliArt.destination, join(toolsA, "signal-cli-0.14.11"));
  assert.equal(cliArt.license, "GPL-3.0");
  assert.equal(cliArt.downloadBytes, setup.signalArchive.length);
  assert.ok(cliArt.sourceUrl.startsWith(setup.downloadBase), `origem visível no cartão: ${cliArt.sourceUrl}`);
  assert.equal(jreArt.destination, join(toolsA, "jre25-25.0.5.1+2"));
  assert.equal(jreArt.license, "GPL-2.0+CE");
  assert.equal(jreArt.downloadBytes, setup.jreServed.length);
  assert.equal(setup.downloadLog.length, 0, "sondar /auth/status NÃO descarrega nada");
  assert.equal((await getJson("/auth/qr")).qr, null, "com setup pendente não há QR");
  assert.equal(setup.downloadLog.length, 0, "e /auth/qr também não descarrega nada");

  const installStart = await postJson("/setup/install");
  assert.equal(installStart.status, 200);
  assert.ok(
    ["downloading", "extracting"].includes(installStart.body?.status),
    `install arranca download assíncrono: ${JSON.stringify(installStart.body)}`,
  );
  const installed = await waitFor(async () => {
    const s = await getJson("/auth/status");
    return s.setup == null ? s : null;
  }, 20000);
  assert.ok(!Object.hasOwn(installed, "setup"), "depois de instalar, /auth/status já não traz setup");
  assert.ok(existsSync(join(toolsA, "signal-cli-0.14.11", "bin", cliBinName)), "signal-cli extraído no destino");
  assert.ok(
    existsSync(join(toolsA, "signal-cli-0.14.11", "lib", "signal-cli-0.14.11.jar")),
    "lib do signal-cli extraída",
  );
  assert.ok(
    existsSync(join(toolsA, "jre25-25.0.5.1+2", "bin", javaName)),
    "JRE extraído (conteúdo do arquivo na raiz do destino)",
  );
  assert.ok(existsSync(join(setup.root, "session-a")), "sessão isolada usada");
  assert.ok(!existsSync(join(toolsA, ".tmp")), ".tmp limpo depois de instalar");
  assert.ok(
    setup.downloadLog.includes("/signal-cli.tar.gz") && setup.downloadLog.includes(setup.jreRoute),
    `ambos os arquivos foram descarregados: ${JSON.stringify(setup.downloadLog)}`,
  );
  const downloadsAfterInstall = setup.downloadLog.length;
  const cancelIdle = await postJson("/setup/cancel");
  assert.equal(cancelIdle.status, 200, "cancel sem instalação em curso é inofensivo");
  await stopServer();

  // Processo novo sobre a mesma pasta: deteta as ferramentas e não volta a pedir setup.
  startServer(setup.serverEnv("a2", toolsA, catalogA));
  await waitHealth();
  const afterRestart = await getJson("/auth/status");
  assert.ok(
    !Object.hasOwn(afterRestart, "setup"),
    `ferramentas instaladas são detetadas num processo novo: ${JSON.stringify(afterRestart)}`,
  );
  assert.equal(setup.downloadLog.length, downloadsAfterInstall, "deteção não descarrega nada");
  await stopServer();

  // ---- B: cancelar a meio do download limpa .tmp e volta a pedir permissão ----
  const toolsB = join(setup.root, "tools-b");
  const catalogB = setup.writeCatalog("b", {
    signal: {
      url: `${setup.downloadBase}/slow-signal.tar.gz`,
      downloadBytes: setup.slowArchive.length,
    },
  });
  startServer(setup.serverEnv("b", toolsB, catalogB));
  await waitHealth();
  assert.equal((await getJson("/auth/status")).setup?.status, "needed");
  await postJson("/setup/install");
  const downloading = await waitFor(async () => {
    const s = await getJson("/auth/status");
    return s.setup?.status === "downloading" && (s.setup.progress?.downloadedBytes ?? 0) > 0 ? s : null;
  }, 10000);
  assert.ok(downloading.setup.progress.percent > 0, `progresso percentual visível: ${JSON.stringify(downloading.setup.progress)}`);
  const cancelMid = await postJson("/setup/cancel");
  assert.equal(cancelMid.status, 200);
  const afterCancel = await getJson("/auth/status");
  assert.equal(
    afterCancel.setup?.status,
    "needed",
    `depois de cancelar volta a needed (não fica erro): ${JSON.stringify(afterCancel.setup)}`,
  );
  assert.equal(afterCancel.setup.canInstall, true);
  assert.ok(!existsSync(join(toolsB, ".tmp")), "cancelar remove .tmp");
  assert.ok(!existsSync(join(toolsB, "signal-cli-0.14.11")), "cancelar não deixa instalação a meio");
  await stopServer();

  // ---- C: SHA-256 errado → erro honesto, nada extraído, .tmp limpo ----
  const toolsC = join(setup.root, "tools-c");
  const catalogC = setup.writeCatalog("c", { signal: { sha256: "0".repeat(64) } });
  startServer(setup.serverEnv("c", toolsC, catalogC));
  await waitHealth();
  assert.equal((await getJson("/auth/status")).setup?.status, "needed");
  await postJson("/setup/install");
  const failed = await waitFor(async () => {
    const s = await getJson("/auth/status");
    return s.setup?.status === "error" ? s : null;
  }, 15000);
  assert.match(failed.setup.detail ?? "", /SHA-256/, `detalhe explica o checksum: ${failed.setup.detail}`);
  assert.equal(failed.setup.canInstall, true, "pode tentar novamente");
  assert.equal(failed.setup.artifacts.length, 2, "artefactos continuam listados para retry");
  assert.ok(!existsSync(join(toolsC, "signal-cli-0.14.11")), "checksum errado não instala signal-cli");
  assert.ok(!existsSync(join(toolsC, "jre25-25.0.5.1+2")), "checksum errado não instala JRE");
  assert.ok(!existsSync(join(toolsC, ".tmp")), "checksum errado limpa .tmp");
  await stopServer();

  console.log("signal bridge: OK (daemon falso; sem conta real)");
} catch (err) {
  console.error("signal bridge: FALHOU\n", err, "\nstderr:", stderr.slice(-2000));
  process.exitCode = 1;
} finally {
  await stopServer();
  if (setupDownloadServer) {
    setupDownloadServer.closeAllConnections?.();
    await new Promise((resolve) => setupDownloadServer.close(() => resolve()));
  }
  if (setupRoot) {
    try {
      rmSync(setupRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      /* pasta temporária do teste */
    }
  }
}
