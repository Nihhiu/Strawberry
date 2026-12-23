// Strawberry — Echo Bridge (exemplo de extensão, sem dependências)
// Corre com: node samples/echo-bridge/server.mjs   (porta 8787)
//
// Implementa o protocolo Bridge v1: REST + SSE em /events.
// Na app: abre Extensões (ícone do puzzle na sidebar) → "Ligar" em
// "Echo Bridge (exemplo)".

import { createServer } from "node:http";

const PROVIDER_ID = "com.strawberry.echo";
const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;

const conversations = [
  {
    id: `${PROVIDER_ID}:echo`,
    providerId: PROVIDER_ID,
    externalId: "echo",
    platformId: "custom",
    platformName: "Echo",
    title: "Canal Echo",
    initials: "EC",
    subtitle: "Echo · bridge de exemplo",
    online: true,
    kind: "dm",
    unread: 0,
    priority: false,
    archived: false,
    groupLabel: "Today",
    lastPreview: "Escreve qualquer coisa — devolvo um eco.",
    lastAtLabel: "now",
    sortKey: 100,
    encryptionNote: "Via bridge local (exemplo)",
  },
];

let outSeq = 0;
const messages = {
  echo: [
    {
      id: "echo-1",
      conversationId: `${PROVIDER_ID}:echo`,
      side: "in",
      authorName: "Canal Echo",
      text: "Escreve qualquer coisa — devolvo um eco.",
      atLabel: "now · Echo",
      status: "received",
    },
  ],
};

const sseClients = new Set();
function broadcast(event) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of sseClients) res.write(line);
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const path = url.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    });
    return res.end();
  }

  if (path === "/health" && req.method === "GET") return sendJson(res, 200, { ok: true });
  if (path === "/capabilities" && req.method === "GET")
    return sendJson(res, 200, { capabilities: ["sendText", "media", "reply", "typing"] });
  if (path === "/conversations" && req.method === "GET") return sendJson(res, 200, conversations);

  const messagesMatch = path.match(/^\/conversations\/([^/]+)\/messages$/);
  if (messagesMatch && req.method === "GET") {
    return sendJson(res, 200, messages[decodeURIComponent(messagesMatch[1])] ?? []);
  }

  if (path === "/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });
    res.write(": strawberry-echo-bridge\n\n");
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  if (path === "/messages/send" && req.method === "POST") {
    const body = await readJson(req);
    const conversationId = String(body.conversationId ?? "echo");
    const text = String(body.text ?? "");
    const message = {
      id: `echo-out-${++outSeq}`,
      conversationId: `${PROVIDER_ID}:${conversationId}`,
      side: "out",
      authorName: "Marina Silva",
      text,
      atLabel: "Delivered · Echo",
      status: "delivered",
      replyTo: body.replyTo ?? undefined,
      attachments: body.attachments ?? undefined,
    };
    (messages[conversationId] ??= []).push(message);
    sendJson(res, 200, message);

    // Eco: typing + resposta, como um provider real faria por push.
    setTimeout(() => broadcast({ type: "typing", conversationId, typing: true }), 300);
    setTimeout(() => {
      broadcast({ type: "typing", conversationId, typing: false });
      const reply = {
        id: `echo-in-${++outSeq}`,
        conversationId: `${PROVIDER_ID}:${conversationId}`,
        side: "in",
        authorName: "Canal Echo",
        text: `Eco: ${text}`,
        atLabel: "now · Echo",
        status: "received",
      };
      messages[conversationId].push(reply);
      broadcast({ type: "message.created", conversationId, message: reply });
    }, 1300);
    return;
  }

  if (path === "/messages/edit" && req.method === "POST") {
    const body = await readJson(req);
    for (const list of Object.values(messages)) {
      const m = list.find((x) => x.id === body.messageId);
      if (m) m.text = String(body.text ?? m.text);
    }
    return sendJson(res, 200, { ok: true });
  }

  if (path === "/messages/react" && req.method === "POST") return sendJson(res, 200, { ok: true });

  return sendJson(res, 404, { error: `not found: ${req.method} ${path}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Strawberry Echo Bridge em http://127.0.0.1:${PORT} (/health, /conversations, /events SSE)`);
});
