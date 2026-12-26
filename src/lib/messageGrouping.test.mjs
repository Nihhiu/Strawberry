// Testes das regras de agrupamento temporal das mensagens.
// Corre com: node --test src/lib/messageGrouping.test.mjs
import assert from "node:assert/strict";
import {
  MESSAGE_GROUP_GAP_MS,
  formatMessageClock,
  formatMessageTimestamp,
  messageGapMs,
  messageTimestamp,
  messagesGrouped,
} from "./messageGrouping.ts";

const at = 1_767_000_000_000; // instante fixo
const msg = (overrides = {}) => ({
  id: "m1",
  conversationId: "acc:c1",
  side: "out",
  authorName: "Gabriel",
  text: "olá",
  atLabel: "10:00",
  status: "sent",
  ...overrides,
});

// Sem dados de tempo, agrupa por autor como antes.
assert.equal(messagesGrouped(msg(), msg({ id: "m2" })), true);
assert.equal(messageTimestamp(msg()), undefined);

// Mensagens próximas da mesma pessoa agrupam.
{
  const prev = msg({ sentAt: at });
  const current = msg({ id: "m2", sentAt: at + 4 * 60_000 });
  assert.equal(messagesGrouped(prev, current), true);
  assert.equal(messageGapMs(prev, current), undefined);
}

// Intervalo ≥ 5 min quebra o grupo e devolve o intervalo para o separador.
{
  const prev = msg({ sentAt: at });
  const current = msg({ id: "m2", sentAt: at + MESSAGE_GROUP_GAP_MS + 1 });
  assert.equal(messagesGrouped(prev, current), false);
  assert.equal(messageGapMs(prev, current), MESSAGE_GROUP_GAP_MS + 1);
  // A última mensagem do grupo anterior também deixa de ser "última" visual.
  assert.equal(messagesGrouped(current, prev), false);
}

// Autores ou lados diferentes nunca agrupam, mesmo sem tempo.
assert.equal(messagesGrouped(msg(), msg({ authorName: "Ana" })), false);
assert.equal(messagesGrouped(msg(), msg({ side: "in" })), false);

// Apagadas não agrupam.
assert.equal(messagesGrouped(msg({ deleted: true }), msg()), false);
assert.equal(messagesGrouped(msg(), msg({ deleted: true })), false);

// `ts` da bridge serve de fallback quando não há `sentAt`.
assert.equal(messageTimestamp(msg({ ts: at })), at);
assert.equal(messagesGrouped(msg({ ts: at }), msg({ ts: at + 6 * 60_000 })), false);

// Formatação de instantes para detalhes e separadores.
assert.ok(formatMessageTimestamp(at, "pt"));
assert.ok(formatMessageTimestamp(at, "en"));
assert.match(formatMessageClock(at, "pt"), /^\d{2}:\d{2}$/);
assert.equal(formatMessageTimestamp(undefined, "en"), null);
