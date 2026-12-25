// Strawberry — TEMPLATE de extensão (Bridge v1.2 aditivo sobre a v1.1).
//
// Copia esta pasta, troca o upstream de exemplo pelos teus dados reais e
// publica. Não tem dependências: só Node ≥ 18 (http, fetch globais).
//
// Checklist da tua bridge:
//  [ ] PORT por omissão só teu (não reutilizes 8791-8794 das oficiais)
//  [ ] Bind só a 127.0.0.1 — NUNCA 0.0.0.0 (bridge remota = token + HTTPS/
//      reverse-proxy ou rede privada; ver "Bridge remota com token" no
//      docs/EXTENSIONS.md — nunca expor a porta nua)
//  [ ] Segredos só em variáveis de ambiente / pasta de sessão local
//  [ ] /capabilities declara SÓ o que funciona (a app esconde o resto)
//  [ ] Funções puras de normalização separadas (ver ../normalize.example)
//  [ ] README com limites honestos + como remover tudo
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8899);
const PROVIDER_ID = "com.exemplo.minhaextensao";
const CAPABILITIES = ["sendText", "reply", "typing"]; // TODO: as TUAS capacidades reais

// TODO: estado da tua plataforma (memória é suficiente para o MVP;
// persiste em ficheiro/SQLite se precisares sobreviver a reinícios).
const conversations = [
  {
    id: `${PROVIDER_ID}:demo`,
    providerId: PROVIDER_ID,
    externalId: "demo",
    platformId: "strawberry",
    platformName: "Exemplo",
    title: "Conversa de exemplo",
    initials: "CE",
    tone: "peach",
    subtitle: "Exemplo",
    online: true,
    kind: "dm",
    unread: 0,
    priority: false,
    archived: false,
    groupLabel: "Today",
    lastPreview: "Edita server.mjs e liga a tua API",
    lastAtLabel: "agora",
    sortKey: Date.now(),
    capabilities: CAPABILITIES,
  },
];
const messagesByConversation = new Map([
  [
    "demo",
    [
      {
        id: `${PROVIDER_ID}:demo:1`,
        conversationId: `${PROVIDER_ID}:demo`,
        side: "in",
        authorName: "Exemplo",
        text: "Olá! Sou a conversa de exemplo do template.",
        atLabel: "agora · Exemplo",
        status: "received",
      },
    ],
  ],
]);

const sseClients = new Set();
function broadcast(event) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of sseClients) res.write(line);
}
function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { resolve({}); } });
  });
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  try {
    if (req.method === "OPTIONS") { sendJson(res, 204, {}); return; }
    if (path === "/health") { sendJson(res, 200, { ok: true }); return; }
    if (path === "/capabilities") { sendJson(res, 200, { capabilities: CAPABILITIES }); return; }

    // Bridge v1.1 — auth. Se a tua plataforma não precisa de login, responde
    // logged_in. Se precisa (QR/cookie/token), implementa status/qr/cookie/logout.
    if (path === "/auth/status") {
      sendJson(res, 200, { state: "logged_in", detail: "template: sem login" }); return;
    }
    if (path === "/auth/qr") { sendJson(res, 404, { error: "sem fluxo QR nesta extensão" }); return; }

    if (path === "/conversations") { sendJson(res, 200, conversations); return; }

    const msgMatch = path.match(/^\/conversations\/(.+)\/messages$/);
    if (msgMatch && req.method === "GET") {
      const externalId = decodeURIComponent(msgMatch[1]).split(":").pop();
      sendJson(res, 200, messagesByConversation.get(externalId) ?? []); return;
    }

    // Bridge v1.3 (opcional): pesquisa no histórico do provider.
    // Só declara "search" em CAPABILITIES quando implementares esta rota
    // (e o método `search` no transporte stdio) a sério; devolve
    // { messages: Message[], total?: number }. Sem handler, 501 → a app
    // faz fallback honesto para pesquisa local.
    const searchMatch = path.match(/^\/conversations\/(.+)\/messages\/search$/);
    if (searchMatch && req.method === "GET") {
      sendJson(res, 501, { error: "search não implementado nesta extensão" }); return;
    }

    if (path === "/messages/send" && req.method === "POST") {
      const body = await readBody(req);
      const externalId = String(body.conversationId ?? "demo").split(":").pop();
      // TODO: envia de verdade para a tua plataforma aqui (fetch/SDK).
      const message = {
        id: `${PROVIDER_ID}:${externalId}:${Date.now()}`,
        conversationId: `${PROVIDER_ID}:${externalId}`,
        side: "out",
        authorName: "Marina Silva",
        text: String(body.text ?? ""),
        atLabel: "agora · Delivered",
        status: "delivered",
        ...(body.replyTo ? { replyTo: body.replyTo } : {}),
      };
      const list = messagesByConversation.get(externalId) ?? [];
      list.push(message);
      messagesByConversation.set(externalId, list);
      // TODO: quando a plataforma confirmar entrada de outra pessoa, faz
      // broadcast({type:"message.created", conversationId: externalId, message})
      sendJson(res, 200, message); return;
    }

    if (path === "/messages/edit" || path === "/messages/react" || path === "/messages/delete") {
      // TODO: implementa ou responde 501 — nunca fakes sucesso.
      // Bridge v1.2: delete remoto é DISTINTO de esconder localmente; só
      // declara a capability "delete" se chamares mesmo o upstream (e avisa
      // outras sessões com broadcast message.deleted). body.replyTo pode
      // trazer `id` da mensagem citada — usa-o antes do fallback author/text.
      sendJson(res, 501, { error: "não suportado por esta extensão" }); return;
    }

    // Bridge v1.4 (opcional): confirmação de leitura de saída —
    // POST /messages/read { conversationId, messageIds } (stdio: método "read").
    // Só declara "readReceipts" em CAPABILITIES quando confirmares mesmo a
    // leitura no teu upstream (ex.: readMessages do Baileys, sendReceipt do
    // signal-cli, receipt m.read do Matrix); sem handler, 501 → a app ignora
    // (fire-and-forget) e a leitura local não muda. messageIds são só os ids
    // recém-lidos; providers com recibo cumulativo usam só o último.
    if (path === "/messages/read" && req.method === "POST") {
      sendJson(res, 501, { error: "read não implementado nesta extensão" }); return;
    }

    if (path === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Access-Control-Allow-Origin": "*",
      });
      res.write(": ligado\n\n");
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    sendJson(res, 404, { error: "rota não encontrada" });
  } catch (err) {
    console.error("[template]", err);
    sendJson(res, 500, { error: String(err?.message ?? err) });
  }
});

server.listen(PORT, "127.0.0.1", () =>
  console.log(`[template] http://127.0.0.1:${PORT} — edita server.mjs e liga a tua API`),
);
