// Strawberry — harness partilhado das bridges (protocolo Bridge v1).
//
// Cada bridge real (Telegram, Matrix, Email) é um servidor HTTP local
// que implementa exatamente os mesmos endpoints da bridge de exemplo
// (samples/echo-bridge): /health, /capabilities, /conversations,
// /conversations/:id/messages, /messages/send|edit|react e /events (SSE).
// A lógica de cada plataforma vive no seu server.mjs; este módulo trata
// de CORS, JSON, SSE e erros.

import { createServer } from "node:http";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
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
 *  - react(body): Promise<void>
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
 */
export function createBridgeServer({ port, capabilities, handlers, onListen }) {
  const sseClients = new Set();

  function broadcast(event, data) {
    // Aceita broadcast({type, ...}) e broadcast("message.created", {...}) —
    // autores de extensões não têm de decorar a forma exata; a app recebe
    // sempre um objeto com `type`.
    const ev = typeof event === "string" ? { type: event, ...(data ?? {}) } : event;
    const line = `data: ${JSON.stringify(ev)}\n\n`;
    for (const res of sseClients) res.write(line);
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
      if (path === "/capabilities" && req.method === "GET")
        return sendJson(res, 200, { capabilities });

      if (path === "/conversations" && req.method === "GET")
        return sendJson(res, 200, await handlers.conversations());

      const messagesMatch = path.match(/^\/conversations\/([^/]+)\/messages$/);
      if (messagesMatch && req.method === "GET")
        return sendJson(res, 200, await handlers.messages(decodeURIComponent(messagesMatch[1])));

      if (path === "/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "Access-Control-Allow-Origin": "*",
        });
        res.write(": strawberry-bridge\n\n");
        sseClients.add(res);
        req.on("close", () => sseClients.delete(res));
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

      return sendJson(res, 404, { error: `not found: ${req.method} ${path}` });
    } catch (err) {
      const status = err instanceof BridgeError ? err.status : 500;
      console.error(`[bridge:${port}] ${req.method} ${path} falhou:`, err?.message ?? err);
      if (!res.headersSent) sendJson(res, status, { error: err?.message ?? "erro interno" });
      else res.end();
    }
  });

  return {
    broadcast,
    listen() {
      return new Promise((resolve) => {
        server.listen(port, "127.0.0.1", () => {
          onListen?.(port);
          resolve(server);
        });
      });
    },
    close() {
      for (const res of sseClients) res.end();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
