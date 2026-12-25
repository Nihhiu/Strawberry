// Strawberry — Bridge Hub: supervisor central das bridges locais.
//
// Um só comando arranca (quase) todas as bridges em vez de terminais avulsos:
//   node scripts/bridge-hub.mjs                  # as que tiverem env válido
//   node scripts/bridge-hub.mjs --only whatsapp,echo
//   node scripts/bridge-hub.mjs --check          # arranca, confirma /health, pára (CI/smoke)
//   node scripts/bridge-hub.mjs --list
//   node scripts/bridge-hub.mjs --control-only   # servidor de controlo p/ a app (browser)
//
// Cada bridge continua no seu porto localhost (isolamento de extensão), mas
// o utilizador não gere processos nem portos: este hub trata disso por ele.
// Ctrl+C pára tudo. Na app desktop (Tauri) o mesmo arranque é feito pelo
// núcleo Rust automaticamente ao ligares uma extensão — ver src-tauri.
// No browser, a app pede a este hub (modo --control-only, porta 8795) para
// arrancar a bridge ao ligar e pará-la ao desligar, tal como no desktop.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Bridges conhecidas: id -> pasta/ficheiro e env obrigatórias. */
const BRIDGES = {
  whatsapp:   { dir: "bridges/whatsapp", port: 8791, needs: [] },
  signal:     { dir: "bridges/signal", port: 8792, needs: [] },
  instagram:  { dir: "bridges/instagram", port: 8793, needs: [] },
  messenger:  { dir: "bridges/messenger", port: 8794, needs: [] },
};

const CONTROL_PORT = Number(process.env.BRIDGE_HUB_CONTROL_PORT ?? 8795);

const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith("--only="))?.slice("--only=".length)
  ?? (args.includes("--only") ? args[args.indexOf("--only") + 1] : null);
const checkMode = args.includes("--check");
const listMode = args.includes("--list");
const controlMode = args.includes("--control-only");

function missingEnv(id) {
  return BRIDGES[id].needs.filter((k) => !process.env[k]);
}

if (listMode) {
  for (const [id, b] of Object.entries(BRIDGES)) {
    const miss = missingEnv(id);
    console.log(`${id.padEnd(10)} :${b.port}  ${miss.length ? `falta env: ${miss.join(", ")}` : "pronta"}`);
  }
  process.exit(0);
}

const children = new Map();
let shuttingDown = false;

/** Migra a sess?o legada (bridges/<x>/session) para a primeira conta quando
 *  a pasta da conta ainda n?o tem mensagens (Signal/WhatsApp n?o reenviam hist?rico). */
function migrateLegacySession(id, dirAbs, sessionAbs) {
  const short = String(dirAbs).split(/[\\/]/).filter(Boolean).pop();
  if (id !== `com.strawberry.${short}`) return;
  const legacy = join(dirAbs, "session");
  if (!existsSync(legacy) || resolve(legacy) === resolve(sessionAbs)) return;
  let hasMessages = false;
  try {
    const store = JSON.parse(readFileSync(join(sessionAbs, "bridge-store.json"), "utf8"));
    hasMessages = Object.values(store.messagesByConv ?? {}).some((list) => Array.isArray(list) && list.length > 0);
  } catch { /* sem store ainda */ }
  if (hasMessages) return;
  try {
    mkdirSync(sessionAbs, { recursive: true });
    cpSync(legacy, sessionAbs, { recursive: true, force: true });
  } catch { /* best-effort */ }
}

function start(key, dirAbs, envOverrides = {}) {
  const dir = dirAbs ?? (BRIDGES[key] ? join(ROOT, BRIDGES[key].dir) : null);
  if (!dir) { console.error(`[hub] ${key}: pasta da bridge desconhecida`); return null; }
  const script = join(dir, "server.mjs");
  if (!existsSync(script)) { console.error(`[hub] ${key}: ${script} não existe`); return null; }
  const existing = children.get(key);
  if (existing && !existing.killed) return existing;
  const env = { ...process.env };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v !== undefined && v !== null) env[k] = String(v);
  }
  if (envOverrides.STRAWBERRY_SESSION_DIR) {
    mkdirSync(envOverrides.STRAWBERRY_SESSION_DIR, { recursive: true });
  }
  const child = spawn(process.execPath, [script], {
    cwd: dir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tag = `[${key}]`;
  child.stdout.on("data", (c) => process.stdout.write(`${tag} ${c}`));
  child.stderr.on("data", (c) => process.stdout.write(`${tag} ${c}`));
  child.on("exit", (code) => {
    if (children.get(key) === child) children.delete(key);
    if (!shuttingDown) {
      console.log(`[hub] ${key} terminou (código ${code})${checkMode ? "" : " — não reinicia; vê o log acima"}`);
    }
  });
  children.set(key, child);
  return child;
}

function stopOne(key) {
  const child = children.get(key);
  if (!child) return false;
  children.delete(key);
  try { child.stdout?.destroy(); child.stderr?.destroy(); } catch { /* noop */ }
  try { child.kill(); } catch { /* noop */ }
  return true;
}

function stopAll() {
  shuttingDown = true;
  for (const key of [...children.keys()]) stopOne(key);
  children.clear();
}

/** Pasta absoluta validada para um pedido de controlo (dentro da raiz). */
function resolveControlDir(id, dirParam, extensionId) {
  if (dirParam) {
    const clean = dirParam.replace(/\\/g, "/");
    const segments = clean.split("/").filter(Boolean);
    if (clean.startsWith("/") || /^[a-z]:/i.test(clean) || segments.includes("..")) return null;
    const abs = resolve(ROOT, clean);
    if (abs !== ROOT && !abs.startsWith(ROOT + sep)) return null;
    return existsSync(join(abs, "server.mjs")) ? abs : null;
  }
  const short = (extensionId || id).split(".").pop();
  const b = BRIDGES[short];
  return b ? join(ROOT, b.dir) : null;
}

/** Pasta de sessão absoluta validada (relativa, dentro da raiz); null se inválida. */
function resolveControlSessionDir(sessionDir) {
  const clean = String(sessionDir).replace(/\\/g, "/");
  const segments = clean.split("/").filter(Boolean);
  if (!clean || clean.startsWith("/") || /^[a-z]:/i.test(clean) || segments.includes("..")) return null;
  const abs = resolve(ROOT, clean);
  if (abs !== ROOT && !abs.startsWith(ROOT + sep)) return null;
  return abs;
}

function startControlServer() {
  const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", ...CORS });
    res.end(JSON.stringify(body));
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${CONTROL_PORT}`);
      if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
      if (url.pathname === "/health" && req.method === "GET")
        return json(res, 200, { ok: true, control: true, running: [...children.keys()] });
      // A app (browser) pede:
      // POST /start?id=<accountId>&dir=<localBridgeDir>&extensionId=<manifest-id>
      //   &port=<porta opcional>&sessionDir=<caminho relativo opcional>
      // ou POST /stop?id=<accountId>. Resposta rápida: quem confirma é o
      // /health da própria bridge.
      if (url.pathname === "/start" && req.method === "POST") {
        const id = url.searchParams.get("id") ?? "";
        const extensionId = url.searchParams.get("extensionId") ?? "";
        const dir = resolveControlDir(id, url.searchParams.get("dir"), extensionId);
        if (!id || !dir) return json(res, 400, { ok: false, error: "sem bridge local declarada para este id" });
        let sessionAbs = null;
        const sessionParam = url.searchParams.get("sessionDir");
        if (sessionParam) {
          sessionAbs = resolveControlSessionDir(sessionParam);
          if (!sessionAbs) return json(res, 400, { ok: false, error: "sessionDir inválido" });
        }
        let port = null;
        const portParam = url.searchParams.get("port");
        if (portParam) {
          port = Number(portParam);
          if (!Number.isInteger(port) || port < 1 || port > 65535)
            return json(res, 400, { ok: false, error: "port inválido" });
        } else {
          const b = BRIDGES[(extensionId || id).split(".").pop()];
          if (b) port = b.port;
        }
        const envOverrides = { STRAWBERRY_ACCOUNT_ID: id };
        if (port != null) envOverrides.PORT = String(port);
        if (sessionAbs) {
          migrateLegacySession(extensionId || id, dir, sessionAbs);
          envOverrides.STRAWBERRY_SESSION_DIR = sessionAbs;
        }
        const child = start(id, dir, envOverrides);
        if (!child) return json(res, 500, { ok: false, error: "falha ao arrancar a bridge (vê o log do hub)" });
        console.log(`[hub] ${id} arrancada sob pedido (pid ${child.pid})`);
        return json(res, 200, { ok: true, pid: child.pid });
      }
      if (url.pathname === "/stop" && req.method === "POST") {
        const id = url.searchParams.get("id") ?? "";
        const stopped = stopOne(id);
        console.log(`[hub] ${id}: ${stopped ? "parada sob pedido" : "não estava a correr"}`);
        return json(res, 200, { ok: true, stopped });
      }
      return json(res, 404, { ok: false, error: `not found: ${req.method} ${url.pathname}` });
    } catch (err) {
      return json(res, 500, { ok: false, error: String(err?.message ?? err) });
    }
  });
  server.listen(CONTROL_PORT, "127.0.0.1", () => {
    console.log(`[hub] controlo em http://127.0.0.1:${CONTROL_PORT} (POST /start|/stop) — Ctrl+C para parar tudo`);
  });
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => { stopAll(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 500); });
  }
}

if (controlMode) {
  startControlServer();
} else {
  const wanted = onlyArg ? onlyArg.split(",").map((s) => s.trim()).filter(Boolean) : Object.keys(BRIDGES);
  for (const id of wanted) {
    if (!BRIDGES[id]) { console.error(`bridge desconhecida: ${id} (usa --list)`); process.exit(1); }
  }
  const toStart = wanted.filter((id) => {
    const miss = missingEnv(id);
    if (miss.length) {
      console.log(`[hub] ${id}: ignorada (falta ${miss.join(", ")})`);
      return false;
    }
    return true;
  });
  if (toStart.length === 0) { console.error("[hub] nenhuma bridge arrancável com o env atual"); process.exit(1); }

  async function waitHealth(id, timeoutMs = 15000) {
    const { port } = BRIDGES[id];
    const startAt = Date.now();
    while (Date.now() - startAt < timeoutMs) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) return true;
      } catch { /* ainda a arrancar */ }
      await new Promise((r) => setTimeout(r, 400));
    }
    return false;
  }

  for (const id of toStart) start(id);

  const healthy = new Map();
  for (const id of toStart) healthy.set(id, await waitHealth(id));
  for (const id of toStart) {
    console.log(`[hub] ${id}: ${healthy.get(id) ? `saudável em :${BRIDGES[id].port}` : "SEM resposta /health (vê o log acima)"}`);
  }

  if (checkMode) {
    stopAll();
    const allOk = [...healthy.values()].every(Boolean);
    console.log(allOk ? "[hub] check OK" : "[hub] check FALHOU");
    // Pequena espera para os pipes dos filhos fecharem (evita assertion libuv no Windows).
    setTimeout(() => process.exit(allOk ? 0 : 1), 300);
  }

  if (!checkMode) {
    console.log(`[hub] ${toStart.length} bridge(s) em execução. Ctrl+C para parar tudo.`);
    for (const sig of ["SIGINT", "SIGTERM"]) {
      process.on(sig, () => { stopAll(); setTimeout(() => process.exit(0), 300); });
    }
  }
}
