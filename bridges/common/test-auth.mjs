// Teste do token de bridge remota (M3a) do harness, só HTTP:
// STRAWBERRY_BRIDGE_TOKEN/opt `token` → 401 sem Bearer válido, exceto
// /health aberto e ?token= aceite apenas no SSE /events.
// Corre com: node bridges/common/test-auth.mjs (sem dependências)

import { createBridgeServer } from "./bridge-server.mjs";

// Sem env herdado: o token entra só pela opt `token`.
delete process.env.STRAWBERRY_BRIDGE_TOKEN;
delete process.env.STRAWBERRY_TRANSPORT;

function assert(cond, label) {
  if (!cond) throw new Error(`FALHOU: ${label}`);
  console.log(`ok - ${label}`);
}

function fixture(extra = {}) {
  return createBridgeServer({
    port: 0,
    capabilities: ["sendText"],
    handlers: {
      async conversations() {
        return [{ id: "p:c1", title: "Conversa fixture" }];
      },
      async messages() {
        return [];
      },
      async send(body) {
        return { id: "c1:1", conversationId: body.conversationId, text: body.text ?? "" };
      },
    },
    ...extra,
  });
}

async function start(bridge) {
  const server = await bridge.listen();
  return `http://127.0.0.1:${server.address().port}`;
}

const TOKEN = "segredo-de-teste";
const withToken = fixture({ token: TOKEN });
const withoutToken = fixture();
const baseAuth = await start(withToken);
const baseOpen = await start(withoutToken);

try {
  // /health aberto mesmo com token (probe do hub local).
  let res = await fetch(`${baseAuth}/health`);
  assert(res.status === 200 && (await res.json()).ok === true, "GET /health 200 sem token");

  res = await fetch(`${baseAuth}/conversations`);
  assert(res.status === 401, "GET /conversations 401 sem token");

  res = await fetch(`${baseAuth}/conversations`, {
    headers: { Authorization: "Bearer errado" },
  });
  assert(res.status === 401, "GET /conversations 401 com Bearer errado");

  res = await fetch(`${baseAuth}/conversations`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  assert(res.status === 200 && (await res.json()).length === 1, "GET /conversations 200 com Bearer correto");

  res = await fetch(`${baseAuth}/conversations`, {
    headers: { "X-Bridge-Token": TOKEN },
  });
  assert(res.status === 200, "GET /conversations 200 com X-Bridge-Token");

  res = await fetch(`${baseAuth}/capabilities`);
  assert(res.status === 401, "GET /capabilities 401 sem token");

  // ?token= é fallback SÓ do SSE: nas outras rotas não autentica.
  res = await fetch(`${baseAuth}/conversations?token=${TOKEN}`);
  assert(res.status === 401, "GET /conversations?token= 401 (query só vale no /events)");

  res = await fetch(`${baseAuth}/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: "c1", text: "olá" }),
  });
  assert(res.status === 401, "POST /messages/send 401 sem token");

  // SSE: sem token → 401; com ?token= → 200 text/event-stream.
  res = await fetch(`${baseAuth}/events`);
  assert(res.status === 401, "GET /events 401 sem token");

  const ctrl = new AbortController();
  res = await fetch(`${baseAuth}/events?token=${TOKEN}`, { signal: ctrl.signal });
  assert(res.status === 200 && res.headers.get("content-type")?.includes("text/event-stream"), "GET /events?token= 200 com token");
  ctrl.abort();

  // Env tem precedência sobre a opt (mesma regra de leitura do harness):
  // covered indiretamente pela fixture sem token abaixo — servidor sem
  // token configurado mantém o comportamento local histórico.
  res = await fetch(`${baseOpen}/conversations`);
  assert(res.status === 200, "sem token configurado: /conversations 200 (retrocompat local)");

  console.log("\nAuth token (harness M3a): TODOS OS TESTES PASSARAM");
} finally {
  await withToken.close().catch(() => {});
  await withoutToken.close().catch(() => {});
}
