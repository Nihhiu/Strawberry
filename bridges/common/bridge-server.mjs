// Strawberry — harness partilhado das bridges (protocolo Bridge v1).
//
// Cada bridge real (Telegram, Matrix, Email) é um servidor HTTP local
// que implementa exatamente os mesmos endpoints da bridge de exemplo
// (samples/echo-bridge): /health, /capabilities, /conversations,
// /conversations/:id/messages, /messages/send|edit|react|hide|delete|typing|read e /events (SSE).
// A lógica de cada plataforma vive no seu server.mjs; este módulo trata
// de CORS, JSON, SSE e erros.
//
// Transporte stdio (M2, zero portas): com STRAWBERRY_TRANSPORT=stdio (ou
// `transport: "stdio"`), os mesmos handlers são expostos em NDJSON sobre
// stdin/stdout — requests {"id":n,"method":"send","params":{...}}, respostas
// {"id":n,"result":...}|{"id":n,"error":{"code":502,"message":"..."}}, e
// notificações de eventos {"method":"event","params":{...}} (substituem o
// SSE). Nenhuma porta é aberta; stdout é o canal do protocolo (logs vão
// para stderr). O núcleo Rust supervisiona estes processos no desktop;
// browser/dev continua a usar HTTP via hub.
//
// Token de bridge remota (M3a, só HTTP): com STRAWBERRY_BRIDGE_TOKEN (ou
// opt `token`), todos os endpoints exigem `Authorization: Bearer <token>`
// (ou `X-Bridge-Token`), exceto GET /health (probe do hub). Sem token, o
// comportamento histórico local mantém-se. Exceção SSE: /events também
// aceita `?token=` porque EventSource não envia headers — fallback mais
// fraco (pode acabar em logs), por isso só vale para /events. O stdio é
// canal local do supervisor Rust e ignora o token. Token NÃO dá TLS:
// para sair de localhost, mete a bridge atrás de HTTPS/reverse-proxy ou
// de uma rede privada (ex.: Tailscale).

import { createServer } from "node:http";
import { createInterface } from "node:readline";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Bridge-Token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", ...CORS });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

export class BridgeError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/**
 * handlers:
 *  - conversations(): Promise<Conversation[]>
 *  - messages(externalId): Promise<Message[]>
 *  - send(body): Promise<Message>
 *  - edit(body): Promise<void>
 *  - delete(body: {conversationId,messageId}) (opcional, Bridge v1.2):
 *    apaga a mensagem NO provider (≠ hide, que só oculta localmente na
 *    bridge). Sem handler → 501 (a app degrada para remoção local honesta).
 *  - search({conversationId,q,limit}) (opcional, Bridge v1.3):
 *    devolve { messages: Message[], total?: number } do histórico do provider.
 *    Sem handler → 501 (a app degrada para pesquisa local honesta).
 *  - react(body): Promise<void>
 *  - typing(body: {conversationId, typing}) (opcional): avisa o provider de
 *    que o utilizador está (ou deixou de estar) a escrever nesta app.
 *    Sem handler → 501 (a app trata como fire-and-forget e ignora).
 *  - read(body: {conversationId, messageIds}) (opcional, Bridge v1.4):
 *    confirma no provider que estas mensagens foram lidas na app (recibo de
 *    leitura de saída). Sem handler → 501 (a app trata como fire-and-forget
 *    e ignora; o estado local de leitura nunca depende disto).
 *  - getMedia(id, req) (opcional): { buffer|dataBase64, contentType } | null
 *    → servido em GET /media/:id (a app resolve `attachments[].url` =
 *    "/media/<id>" contra a origem da bridge). null/ausente = 404 JSON.
 *  - auth (opcional, Bridge v1.1): { status(), qr(), cookie(body), logout() }
 *    · status() → { state, detail? }
 *    · qr() → string (data URL ou URI) — exposto como { qr }
 *    · cookie(body: {value}) → AuthStatus
 *    · logout() → void
 *  Sem handlers.auth, as rotas /auth/* devolvem 404 (a app trata como
 *  "bridge sem fluxo de login").
 *  - setup (opcional, Bridge v1.5): { install(params?), cancel() }
 *    · install() → SetupInfo | null (arranca a instalação assíncrona de
 *      dependências e devolve o estado corrente; null = já não falta nada)
 *    · cancel() → void (aborta a instalação em curso e limpa temporários)
 *    O estado corrente é publicado em auth.status() como campo `setup` (só
 *    presente enquanto houver algo para instalar/erro). Sem handlers.setup,
 *    POST /setup/* e os métodos stdio setupInstall/setupCancel dão 501.
 */
export function createBridgeServer({ port, capabilities, handlers, onListen, transport, token, onShutdown }) {
  const sseClients = new Set();
  const heartbeatTimers = new Set();
  const useStdio =
    transport === "stdio" || process.env.STRAWBERRY_TRANSPORT === "stdio";
  // M3a: token só tem efeito no transporte HTTP (ver cabeçalho do módulo).
  const authToken = process.env.STRAWBERRY_BRIDGE_TOKEN || token || null;

  function authorized(req, url) {
    if (!authToken) return true;
    const header = req.headers.authorization ?? "";
    const bearer = /^Bearer\s+(.+)$/i.exec(header)?.[1];
    if (bearer === authToken) return true;
    if (req.headers["x-bridge-token"] === authToken) return true;
    // Fallback só para o SSE (EventSource não manda headers): ?token=.
    return url.pathname === "/events" && url.searchParams.get("token") === authToken;
  }
  let rl = null;

  function broadcast(event, data) {
    // Aceita broadcast({type, ...}) e broadcast("message.created", {...}) —
    // autores de extensões não têm de decorar a forma exata; a app recebe
    // sempre um objeto com `type`.
    const ev = typeof event === "string" ? { type: event, ...(data ?? {}) } : event;
    if (useStdio) {
      process.stdout.write(`${JSON.stringify({ method: "event", params: ev })}\n`);
      return;
    }
    const line = `data: ${JSON.stringify(ev)}\n\n`;
    for (const res of sseClients) res.write(line);
  }

  /** Despacho partilhado HTTP/stdio: método → handler (mesma semântica das rotas). */
  async function dispatch(method, params = {}) {
    switch (method) {
      case "health":
        return { ok: true };
      case "capabilities":
        return { capabilities };
      case "conversations":
        return handlers.conversations();
      case "messages":
        return handlers.messages(params.conversationId);
      case "send":
        return handlers.send(params);
      case "edit":
        await handlers.edit(params);
        return { ok: true };
      case "react":
        await handlers.react(params);
        return { ok: true };
      case "typing":
        if (!handlers.typing) throw new BridgeError("typing não implementado nesta bridge", 501);
        await handlers.typing(params);
        return { ok: true };
      case "read":
        if (!handlers.read) throw new BridgeError("read não implementado nesta bridge", 501);
        await handlers.read(params);
        return { ok: true };
      case "delete":
        if (!handlers.delete) throw new BridgeError("delete não implementado nesta bridge", 501);
        await handlers.delete(params);
        return { ok: true };
      case "search":
        if (!handlers.search) throw new BridgeError("search não implementado nesta bridge", 501);
        return handlers.search(params);
      case "hide":
        if (!handlers.hide) throw new BridgeError("hide não implementado nesta bridge", 404);
        return handlers.hide(params);
      case "getMedia": {
        if (typeof handlers.getMedia !== "function") throw new BridgeError("media não suportado nesta bridge", 404);
        const media = await handlers.getMedia(params.id, null);
        if (!media) throw new BridgeError(`media not found: ${params.id}`, 404);
        const buffer = Buffer.isBuffer(media.buffer)
          ? media.buffer
          : media.dataBase64
            ? Buffer.from(media.dataBase64, "base64")
            : null;
        if (!buffer) throw new BridgeError("media not found", 404);
        return {
          contentType: media.contentType ?? "application/octet-stream",
          ...(media.filename ? { filename: media.filename } : {}),
          dataBase64: buffer.toString("base64"),
        };
      }
      case "authStatus":
        if (!handlers.auth) throw new BridgeError("not found: auth", 404);
        return handlers.auth.status();
      case "authQr":
        if (!handlers.auth) throw new BridgeError("not found: auth", 404);
        return { qr: await handlers.auth.qr() };
      case "authCookie":
        if (!handlers.auth) throw new BridgeError("not found: auth", 404);
        return handlers.auth.cookie(params);
      case "authLogout":
        if (!handlers.auth) throw new BridgeError("not found: auth", 404);
        await handlers.auth.logout();
        return { ok: true };
      case "setupInstall":
        if (!handlers.setup) throw new BridgeError("setup não suportado nesta bridge", 501);
        return handlers.setup.install(params);
      case "setupCancel":
        if (!handlers.setup) throw new BridgeError("setup não suportado nesta bridge", 501);
        await handlers.setup.cancel();
        return { ok: true };
      default:
        throw new BridgeError(`método desconhecido: ${method}`, 404);
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const path = url.pathname;
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS);
        return res.end();
      }
      if (path === "/health" && req.method === "GET") return sendJson(res, 200, { ok: true });
      if (!authorized(req, url))
        return sendJson(res, 401, { error: "não autorizado: token da bridge em falta ou inválido" });
      if (path === "/capabilities" && req.method === "GET")
        return sendJson(res, 200, { capabilities });

      if (path === "/conversations" && req.method === "GET")
        return sendJson(res, 200, await handlers.conversations());

      const messagesMatch = path.match(/^\/conversations\/([^/]+)\/messages$/);
      if (messagesMatch && req.method === "GET")
        return sendJson(res, 200, await handlers.messages(decodeURIComponent(messagesMatch[1])));

      const searchMatch = path.match(/^\/conversations\/([^/]+)\/messages\/search$/);
      if (searchMatch && req.method === "GET") {
        // Bridge v1.3 (opcional): sem handler → 501, para a app fazer fallback
        // local honesto em vez de fingir que pesquisou o histórico remoto.
        if (!handlers.search)
          return sendJson(res, 501, { error: "search não implementado nesta bridge" });
        const q = url.searchParams.get("q") ?? "";
        const limitRaw = url.searchParams.get("limit");
        const limit = limitRaw != null && /^\d+$/.test(limitRaw) ? Number(limitRaw) : undefined;
        return sendJson(
          res,
          200,
          await handlers.search({
            conversationId: decodeURIComponent(searchMatch[1]),
            q,
            ...(limit != null ? { limit } : {}),
          }),
        );
      }

      if (path === "/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "Access-Control-Allow-Origin": "*",
        });
        res.write(": strawberry-bridge\n\n");
        sseClients.add(res);
        // Heartbeat: comentários SSE a cada 15s mantêm proxies/browsers de
        // fechar a ligação em silêncio (a app só detetaria na reconexão do
        // EventSource — e os eventos desse intervalo perder-se-iam).
        const heartbeat = setInterval(() => {
          try { res.write(": ping\n\n"); } catch { /* cliente caído: close limpa */ }
        }, 15_000);
        heartbeat.unref?.();
        heartbeatTimers.add(heartbeat);
        req.on("close", () => {
          clearInterval(heartbeat);
          heartbeatTimers.delete(heartbeat);
          sseClients.delete(res);
        });
        return;
      }

      const mediaMatch = path.match(/^\/media\/([^/]+)$/);
      if (mediaMatch && req.method === "GET") {
        if (typeof handlers.getMedia !== "function")
          return sendJson(res, 404, { error: `not found: ${req.method} ${path}` });
        const media = await handlers.getMedia(decodeURIComponent(mediaMatch[1]), req);
        if (!media) return sendJson(res, 404, { error: `media not found: ${decodeURIComponent(mediaMatch[1])}` });
        const buffer = Buffer.isBuffer(media.buffer)
          ? media.buffer
          : media.dataBase64
            ? Buffer.from(media.dataBase64, "base64")
            : null;
        if (!buffer) return sendJson(res, 404, { error: "media not found" });
        res.writeHead(200, {
          "Content-Type": media.contentType ?? "application/octet-stream",
          "Content-Length": buffer.length,
          "Cache-Control": "public, max-age=86400",
          ...(media.filename
            ? {
                "Content-Disposition": `inline; filename="${String(media.filename)
                  .replace(/["\r\n]/g, "_")
                  .replace(/[^\x20-\x7E]/g, "_")}"`,
              }
            : {}),
          ...CORS,
        });
        return res.end(buffer);
      }

      if (path === "/messages/send" && req.method === "POST")
        return sendJson(res, 200, await handlers.send(await readJson(req)));
      if (path === "/messages/edit" && req.method === "POST") {
        await handlers.edit(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/messages/react" && req.method === "POST") {
        await handlers.react(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/messages/typing" && req.method === "POST") {
        // Opcional: indicador de escrita de saída. Sem handler → 501 (a app
        // chama fire-and-forget e ignora a falha).
        if (!handlers.typing) return sendJson(res, 501, { error: "typing não implementado nesta bridge" });
        await handlers.typing(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/messages/read" && req.method === "POST") {
        // Bridge v1.4 (opcional): confirmação de leitura de saída. Sem handler
        // → 501 (a app chama fire-and-forget e ignora a falha).
        if (!handlers.read) return sendJson(res, 501, { error: "read não implementado nesta bridge" });
        await handlers.read(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/messages/delete" && req.method === "POST") {
        // Bridge v1.2 (opcional): delete remoto no provider. Sem handler →
        // 501 para a app saber que NÃO apagou nada fora daqui.
        if (!handlers.delete) return sendJson(res, 501, { error: "delete não implementado nesta bridge" });
        await handlers.delete(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
      if (path === "/messages/hide" && req.method === "POST") {
        // Opcional: remover (ocultar) uma mensagem localmente na bridge, para
        // o sync não a ressuscitar. Sem handler → 404 (app ignora).
        if (!handlers.hide) return sendJson(res, 404, { error: "hide não implementado nesta bridge" });
        return sendJson(res, 200, await handlers.hide(await readJson(req)));
      }

      // Bridge v1.1 — fluxo de login de extensões com sessão pessoal.
      if (path.startsWith("/auth/")) {
        if (!handlers.auth) return sendJson(res, 404, { error: `not found: ${req.method} ${path}` });
        if (path === "/auth/status" && req.method === "GET")
          return sendJson(res, 200, await handlers.auth.status());
        if (path === "/auth/qr" && req.method === "GET") {
          const qr = await handlers.auth.qr();
          return sendJson(res, 200, { qr });
        }
        if (path === "/auth/cookie" && req.method === "POST")
          return sendJson(res, 200, await handlers.auth.cookie(await readJson(req)));
        if (path === "/auth/logout" && req.method === "POST") {
          await handlers.auth.logout();
          return sendJson(res, 200, { ok: true });
        }
      }

      // Bridge v1.5 (opcional) — setup de dependências da extensão. A app só
      // chama /setup/install depois de mostrar ao utilizador o que vai ser
      // descarregado e onde. Sem handler → 501.
      if (path === "/setup/install" && req.method === "POST") {
        if (!handlers.setup)
          return sendJson(res, 501, { error: "setup não suportado nesta bridge" });
        return sendJson(res, 200, await handlers.setup.install(await readJson(req)));
      }
      if (path === "/setup/cancel" && req.method === "POST") {
        if (!handlers.setup)
          return sendJson(res, 501, { error: "setup não suportado nesta bridge" });
        await handlers.setup.cancel();
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { error: `not found: ${req.method} ${path}` });
    } catch (err) {
      const status = err instanceof BridgeError ? err.status : 500;
      console.error(`[bridge:${port}] ${req.method} ${path} falhou:`, err?.message ?? err);
      if (!res.headersSent) sendJson(res, status, { error: err?.message ?? "erro interno" });
      else res.end();
    }
  });

  let shuttingDown = false;

  function closeNow() {
    if (useStdio) {
      rl?.close();
    } else {
      for (const res of sseClients) {
        try { res.end(); } catch { /* já fechado */ }
      }
      for (const timer of heartbeatTimers) clearInterval(timer);
      heartbeatTimers.clear();
      sseClients.clear();
    }
    return new Promise((resolve) => {
      if (useStdio || !server.listening) return resolve();
      server.close(() => resolve());
    });
  }

  /**
   * Paragem graciosa quando o pai morre (EOF no stdin em modo stdio): dá ao
   * handler da bridge oportunidade de fechar sockets/timers e gravar estado,
   * fecha o servidor e sai. Sem isto os processos Node ficavam órfãos.
   */
  async function shutdown(reason) {
    if (shuttingDown) return;
    shuttingDown = true;
    // Rede de segurança: nunca ficar preso se algum cleanup/close pendurar.
    const forceExit = setTimeout(() => process.exit(0), 250);
    void forceExit;
    try {
      await onShutdown?.(reason);
    } catch (err) {
      console.error(`[bridge] shutdown (${reason}) falhou:`, err?.message ?? err);
    }
    try {
      await closeNow();
    } catch { /* noop */ }
  }

  return {
    broadcast,
    dispatch,
    listen() {
      if (useStdio) {
        // stdout é o canal do protocolo: qualquer log acidental vai para stderr.
        for (const level of ["log", "info", "warn", "debug"]) {
          console[level] = (...args) => console.error(...args);
        }
        console.error(`[bridge] transporte stdio ativo (porta ${port} ignorada)`);
        rl = createInterface({ input: process.stdin });
        rl.on("line", (line) => {
          if (!line.trim()) return;
          void (async () => {
            let id = null;
            try {
              const req = JSON.parse(line);
              id = req.id ?? null;
              const method = String(req.method ?? "");
              const result = await dispatch(method, req.params ?? {});
              process.stdout.write(`${JSON.stringify({ id, result })}\n`);
            } catch (err) {
              const status = err instanceof BridgeError ? err.status : 500;
              console.error(`[bridge:stdio] ${err?.message ?? err}`);
              process.stdout.write(
                `${JSON.stringify({ id, error: { code: status, message: err?.message ?? "erro interno" } })}\n`,
              );
            }
          })();
        });
        // EOF/erro no stdin = o supervisor Rust morreu; não deixar órfãos.
        rl.on("close", () => { void shutdown("stdin-eof"); });
        process.stdin.on("error", () => { void shutdown("stdin-error"); });
        return Promise.resolve(server);
      }
      return new Promise((resolve) => {
        server.listen(port, "127.0.0.1", () => {
          onListen?.(port);
          resolve(server);
        });
      });
    },
    close() {
      return closeNow();
    },
  };
}
