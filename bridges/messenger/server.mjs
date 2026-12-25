// Strawberry — spike Messenger (experimental, upstream NÃO validado).
//
// O que este spike prova: o fluxo completo de extensão (importar cookie ->
// persistir sessão local -> estado de login -> remoção limpa) sem fingir
// conversas ou envios. send/edit/react devolvem 501 honesto até existir um
// cliente upstream testado (ver README para os próximos passos).
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBridgeServer, BridgeError } from "../common/bridge-server.mjs";
import { parseMessengerCookie, CAPABILITIES } from "./normalize.mjs";

const PORT = Number(process.env.PORT ?? 8794);
const API_BASE = (process.env.MESSENGER_API_BASE ?? "https://www.messenger.com").replace(/\/$/, "");
const SESSION_DIR =
  process.env.STRAWBERRY_SESSION_DIR ??
  process.env.MESSENGER_SESSION_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "session");
const COOKIE_FILE = join(SESSION_DIR, "cookie.txt");

let cookie = "";
let auth = { state: "logged_out", detail: "cookie não importado (spike)" };

try {
  if (existsSync(COOKIE_FILE)) {
    cookie = readFileSync(COOKIE_FILE, "utf8").trim();
    if (cookie) auth = { state: "logged_in", detail: "sessão restaurada — upstream por validar (spike)" };
  }
} catch { /* sem sessão */ }

const NOT_VALIDATED = "spike: upstream do Messenger ainda não validado — envio indisponível nesta bridge";

const server = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  handlers: {
    auth: {
      async status() { return auth; },
      async qr() { throw new BridgeError("o Messenger liga-se por cookie, não por QR", 400); },
      async cookie(body) {
        const value = String(body?.value ?? "").trim();
        const parsed = parseMessengerCookie(value);
        if (!parsed.ok) {
          throw new BridgeError(
            `cookie incompleto: faltam ${parsed.missing.join(", ")} — copia os cookies c_user e xs de messenger.com (DevTools → Application → Cookies)`,
            400,
          );
        }
        // Validação leve: a base responde (o conteúdo real do upstream
        // — inbox/envio — é o trabalho seguinte do spike).
        try {
          const res = await fetch(`${API_BASE}/`, {
            headers: { Cookie: value, "User-Agent": "Mozilla/5.0 StrawberryBridge/0.1" },
            redirect: "manual",
          });
          if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
        } catch (err) {
          throw new BridgeError(`não foi possível contactar a base do Messenger: ${err.message}`, 502);
        }
        cookie = value;
        mkdirSync(SESSION_DIR, { recursive: true });
        writeFileSync(COOKIE_FILE, value, { mode: 0o600 });
        auth = { state: "logged_in", detail: "cookie importado — upstream por validar (spike)" };
        return auth;
      },
      async logout() {
        cookie = "";
        auth = { state: "logged_out", detail: "sessão terminada nesta bridge" };
        try { rmSync(SESSION_DIR, { recursive: true, force: true }); } catch { /* noop */ }
        return auth;
      },
    },
    async conversations() { return []; },
    async messages() { return []; },
    async send() { throw new BridgeError(NOT_VALIDATED, 501); },
    async edit() { throw new BridgeError(NOT_VALIDATED, 501); },
    async react() { throw new BridgeError(NOT_VALIDATED, 501); },
  },
});

server.listen();
console.log(`[messenger] spike em http://127.0.0.1:${PORT} (sem upstream validado)`);
