// Strawberry — Echo Bridge (exemplo de extensão, sem dependências)
// Corre com: node samples/echo-bridge/server.mjs   (porta 8787)
//
// Implementa o protocolo Bridge v1 (+ v1.2 aditivo: /messages/delete,
// replyTo.id; + v1.3 aditivo: /conversations/:id/messages/search;
// + v1.4 aditivo: /messages/read): REST + SSE em /events.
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

const readIds = new Set(); // v1.4: ids confirmados como lidos (referência)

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
    return sendJson(res, 200, { capabilities: ["sendText", "media", "reply", "typing", "edit", "reactions", "delete", "search", "readReceipts"] });
  if (path === "/conversations" && req.method === "GET") return sendJson(res, 200, conversations);

  const messagesMatch = path.match(/^\/conversations\/([^/]+)\/messages$/);
  if (messagesMatch && req.method === "GET") {
    return sendJson(res, 200, messages[decodeURIComponent(messagesMatch[1])] ?? []);
  }

  // Bridge v1.3 (opcional): pesquisa no histórico mantido pela bridge.
  const searchMatch = path.match(/^\/conversations\/([^/]+)\/messages\/search$/);
  if (searchMatch && req.method === "GET") {
    const normalize = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = normalize(url.searchParams.get("q") ?? "").trim();
    const limitRaw = url.searchParams.get("limit");
    const limit = limitRaw && /^\d+$/.test(limitRaw) ? Number(limitRaw) : undefined;
    const list = messages[decodeURIComponent(searchMatch[1])] ?? [];
    const hits = q
      ? list.filter((m) => !m.deleted && normalize(m.text ?? "").includes(q))
      : [];
    return sendJson(res, 200, {
      messages: limit ? hits.slice(0, limit) : hits,
      total: hits.length,
    });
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
      // Bytes nunca ficam guardados: mensagens servidas carregam só metadados
      // (kind/mimeType/durationMs) — contrato Bridge v1.2.
      attachments: body.attachments?.map(({ dataBase64: _bytes, ...rest }) => rest),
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

  // Bridge v1.4: confirmação de leitura de saída. Sem upstream real, a echo
  // só regista os ids — numa bridge a sério é aqui que se chama o provider.
  if (path === "/messages/read" && req.method === "POST") {
    const body = await readJson(req);
    for (const id of Array.isArray(body.messageIds) ? body.messageIds : []) readIds.add(String(id));
    return sendJson(res, 200, { ok: true });
  }

  // Bridge v1.2: delete remoto. Marca tombstone + avisa outras sessões.
  if (path === "/messages/delete" && req.method === "POST") {
    const body = await readJson(req);
    for (const [conversationId, list] of Object.entries(messages)) {
      const m = list.find((x) => x.id === body.messageId);
      if (m) {
        m.deleted = true;
        m.text = "[mensagem apagada]";
        delete m.attachments;
        broadcast({ type: "message.deleted", conversationId, messageId: m.id });
        break;
      }
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: `not found: ${req.method} ${path}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Strawberry Echo Bridge em http://127.0.0.1:${PORT} (/health, /conversations, /events SSE)`);
});
