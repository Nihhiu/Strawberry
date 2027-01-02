// Testes das regras puras de leitura local (supressão de notificações sem
// recibos ao servidor). Corre com: node --test src/lib/readState.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bumpLastNotifiedTs,
  bumpReadCutoff,
  computeUnloadedConversationUnread,
  enqueuePendingReadReceipts,
  isAlreadyReadLocally,
  isCoveredByReadCutoff,
  isNotificationSuppressedByWatermark,
  maxMessageTs,
  removePendingReadReceipts,
  sameNumberRecord,
  seedLastNotifiedTsFromSnapshot,
  seedReadCutoffFromLastOutboundTs,
} from "./readState.ts";

const msg = (overrides = {}) => ({
  id: "m1",
  conversationId: "acc:c1",
  side: "in",
  authorName: "Ana",
  text: "olá",
  atLabel: "10:00",
  status: "received",
  ...overrides,
});

// id já lido é reconhecido mesmo sem ts
assert.equal(isAlreadyReadLocally({ readMessageIds: { "acc:c1": ["m1"] } }, "acc:c1", msg()), true);

// cutoff local suprime replay de mensagem antiga (mesmo sem id lido)
{
  const state = { readCutoffs: { "acc:c1": 2000 } };
  assert.equal(isAlreadyReadLocally(state, "acc:c1", msg({ ts: 1500 })), true);
  assert.equal(isAlreadyReadLocally(state, "acc:c1", msg({ ts: 2000 })), true);
}

// resposta própria posterior prova leitura das mensagens anteriores
{
  const state = { messages: { "acc:c1": [msg({ id: "out1", side: "out", ts: 3000 })] } };
  assert.equal(isAlreadyReadLocally(state, "acc:c1", msg({ id: "in1", ts: 2500 })), true);
}

// mensagem recebida depois da última resposta e do cutoff continua nova
{
  const state = {
    readCutoffs: { "acc:c1": 2000 },
    messages: { "acc:c1": [msg({ id: "out1", side: "out", ts: 3000 })] },
  };
  assert.equal(isAlreadyReadLocally(state, "acc:c1", msg({ id: "in2", ts: 3500 })), false);
}

// sem ts e sem id lido não assume leitura
assert.equal(isAlreadyReadLocally({}, "acc:c1", msg()), false);
assert.equal(isCoveredByReadCutoff(2000, msg()), false);
assert.equal(isCoveredByReadCutoff(Number.NaN, msg({ ts: 1000 })), false);
assert.equal(isCoveredByReadCutoff(undefined, msg({ ts: 1000 })), false);

// bumpReadCutoff só avança e preserva a referência quando inalterado
{
  const initial = { "acc:c1": 2000 };
  assert.equal(bumpReadCutoff(initial, "acc:c1", 1500), initial);
  assert.equal(bumpReadCutoff(initial, "acc:c1", 2000), initial);
  assert.deepEqual(bumpReadCutoff(initial, "acc:c1", 3000), { "acc:c1": 3000 });
  assert.deepEqual(bumpReadCutoff(undefined, "acc:c1", Number.NaN), {});
}

// maxMessageTs e sameNumberRecord
{
  const list = [
    msg({ id: "a", side: "in", ts: 100 }),
    msg({ id: "b", side: "out", ts: 500 }),
    msg({ id: "c", side: "in", ts: 900 }),
  ];
  assert.equal(maxMessageTs(list), 900);
  assert.equal(maxMessageTs(list, (m) => m.side === "out"), 500);
  assert.equal(maxMessageTs(undefined), 0);
  assert.equal(sameNumberRecord({ a: 1 }, { a: 1 }), true);
  assert.equal(sameNumberRecord({ a: 1 }, { a: 2 }), false);
  assert.equal(sameNumberRecord({ a: 1 }, { a: 1, b: 2 }), false);
}

// --- Watermark de notificação (CONTRACT §2.1) ------------------------------

test("watermark suprime <= lastNotifiedTs e não suprime >", () => {
  const record = { "acc:c1": 2000 };
  assert.equal(isNotificationSuppressedByWatermark(record, "acc:c1", 1999), true);
  assert.equal(isNotificationSuppressedByWatermark(record, "acc:c1", 2000), true);
  assert.equal(isNotificationSuppressedByWatermark(record, "acc:c1", 2001), false);
});

test("watermark não suprime sem registo ou sem ts válido", () => {
  assert.equal(isNotificationSuppressedByWatermark({ "acc:c1": 2000 }, "acc:c2", 1000), false);
  assert.equal(isNotificationSuppressedByWatermark(undefined, "acc:c1", 1000), false);
  assert.equal(isNotificationSuppressedByWatermark({ "acc:c1": 2000 }, "acc:c1", undefined), false);
  assert.equal(
    isNotificationSuppressedByWatermark({ "acc:c1": 2000 }, "acc:c1", Number.NaN),
    false,
  );
  assert.equal(isNotificationSuppressedByWatermark({ "acc:c1": Number.NaN }, "acc:c1", 1000), false);
});

test("bumpLastNotifiedTs avança só monotonicamente", () => {
  const initial = { "acc:c1": 2000 };
  assert.equal(bumpLastNotifiedTs(initial, "acc:c1", 1500), initial);
  assert.equal(bumpLastNotifiedTs(initial, "acc:c1", 2000), initial);
  assert.deepEqual(bumpLastNotifiedTs(initial, "acc:c1", 3000), { "acc:c1": 3000 });
  assert.deepEqual(bumpLastNotifiedTs(initial, "acc:c1", Number.NaN), initial);
  assert.deepEqual(bumpLastNotifiedTs(undefined, "acc:c1", 0), {});
});

test("semente do snapshot cobre re-emissão das mensagens do primeiro sync", () => {
  const list = [
    msg({ id: "in1", ts: 1000 }),
    msg({ id: "out1", side: "out", ts: 5000 }),
    msg({ id: "in2", ts: 3000 }),
    msg({ id: "in3", ts: 2000, deleted: true }),
  ];
  const seeded = seedLastNotifiedTsFromSnapshot({}, "acc:c1", list);
  assert.deepEqual(seeded, { "acc:c1": 3000 });
  // Re-emissão (outra sessão, dedupe em memória vazio) das do snapshot: suprimida.
  assert.equal(isNotificationSuppressedByWatermark(seeded, "acc:c1", 1000), true);
  assert.equal(isNotificationSuppressedByWatermark(seeded, "acc:c1", 3000), true);
  // Mensagem genuinamente nova depois da semente: notifica.
  assert.equal(isNotificationSuppressedByWatermark(seeded, "acc:c1", 3001), false);
});

test("semente do snapshot não move watermark existente nem cria entrada sem incoming", () => {
  const existing = { "acc:c1": 2000 };
  const list = [msg({ id: "in1", ts: 9000 })];
  assert.equal(seedLastNotifiedTsFromSnapshot(existing, "acc:c1", list), existing);
  assert.deepEqual(
    seedLastNotifiedTsFromSnapshot({}, "acc:c1", [msg({ id: "out1", side: "out", ts: 9000 })]),
    {},
  );
  assert.deepEqual(seedLastNotifiedTsFromSnapshot(undefined, "acc:c1", undefined), {});
});

// --- Fila de recibos pendentes (CONTRACT §2.3) -----------------------------

test("fila pendente faz dedupe e preserva a ordem de chegada", () => {
  const empty = enqueuePendingReadReceipts(undefined, "acc:c1", ["m1", "m2", "m1", ""]);
  assert.deepEqual(empty, { "acc:c1": ["m1", "m2"] });
  const again = enqueuePendingReadReceipts(empty, "acc:c1", ["m2", "m3"]);
  assert.deepEqual(again, { "acc:c1": ["m1", "m2", "m3"] });
  // Sem ids novos: mesma referência (nada para reescrever/persistir).
  assert.equal(enqueuePendingReadReceipts(again, "acc:c1", ["m1", "m3"]), again);
  assert.equal(enqueuePendingReadReceipts(again, "acc:c1", []), again);
});

test("fila pendente respeita o teto por conversa (últimos N)", () => {
  const queue = enqueuePendingReadReceipts(undefined, "acc:c1", ["m1", "m2", "m3", "m4"], 3);
  assert.deepEqual(queue, { "acc:c1": ["m2", "m3", "m4"] });
  const more = enqueuePendingReadReceipts(queue, "acc:c1", ["m5"], 3);
  assert.deepEqual(more, { "acc:c1": ["m3", "m4", "m5"] });
  // Outras conversas não são afetadas pelo teto desta.
  const other = enqueuePendingReadReceipts(more, "acc:c2", ["x1"], 3);
  assert.deepEqual(other["acc:c1"], ["m3", "m4", "m5"]);
});

test("remoção da fila só após sucesso: falha mantém, sucesso remove só os entregues", () => {
  const queued = enqueuePendingReadReceipts(undefined, "acc:c1", ["m1", "m2", "m3"]);
  // Antes de qualquer sucesso (ex.: markConversationRead rejeitou) nada sai.
  assert.deepEqual(queued["acc:c1"], ["m1", "m2", "m3"]);
  const partial = removePendingReadReceipts(queued, "acc:c1", ["m1"]);
  assert.deepEqual(partial, { "acc:c1": ["m2", "m3"] });
  assert.equal(removePendingReadReceipts(partial, "acc:c1", ["mX"]), partial);
  assert.equal(removePendingReadReceipts(partial, "acc:c2", ["m2"]), partial);
  const done = removePendingReadReceipts(partial, "acc:c1", ["m2", "m3"]);
  assert.deepEqual(done, {});
});

// --- Semente lastOutboundTs (CONTRACT §1) ---------------------------------

test("semente lastOutboundTs no cutoff é monotónica", () => {
  const initial = { "acc:c1": 2000 };
  assert.equal(seedReadCutoffFromLastOutboundTs(initial, "acc:c1", 1500), initial);
  assert.equal(seedReadCutoffFromLastOutboundTs(initial, "acc:c1", 2000), initial);
  assert.deepEqual(seedReadCutoffFromLastOutboundTs(initial, "acc:c1", 3000), { "acc:c1": 3000 });
  assert.equal(seedReadCutoffFromLastOutboundTs(initial, "acc:c1", undefined), initial);
  assert.equal(seedReadCutoffFromLastOutboundTs(initial, "acc:c1", Number.NaN), initial);
  assert.equal(seedReadCutoffFromLastOutboundTs(initial, "acc:c1", 0), initial);
  assert.deepEqual(seedReadCutoffFromLastOutboundTs(undefined, "acc:c1", 3000), { "acc:c1": 3000 });
});

test("não-carregada: lastOutboundTs >= sortKey > 0 zera o unread automático", () => {
  const base = { remoteUnread: 5, manuallyUnread: false, seenSelected: false };
  assert.equal(
    computeUnloadedConversationUnread({ ...base, sortKey: 3000, lastOutboundTs: 3000 }),
    0,
  );
  assert.equal(
    computeUnloadedConversationUnread({ ...base, sortKey: 3000, lastOutboundTs: 4000 }),
    0,
  );
  assert.equal(
    computeUnloadedConversationUnread({ ...base, sortKey: 3000, lastOutboundTs: 2999 }),
    5,
  );
});

test("não-carregada: sem lastOutboundTs válido ou sortKey 0 mantém o unread da bridge", () => {
  const base = { remoteUnread: 5, manuallyUnread: false, seenSelected: false, sortKey: 3000 };
  assert.equal(computeUnloadedConversationUnread({ ...base, lastOutboundTs: undefined }), 5);
  assert.equal(computeUnloadedConversationUnread({ ...base, lastOutboundTs: Number.NaN }), 5);
  assert.equal(computeUnloadedConversationUnread({ ...base, lastOutboundTs: 0 }), 5);
  assert.equal(
    computeUnloadedConversationUnread({ ...base, sortKey: 0, lastOutboundTs: 9999 }),
    5,
  );
});

test("não-carregada: override manual de não-lida tem precedência sobre o zero automático", () => {
  const base = { remoteUnread: 5, manuallyUnread: true, seenSelected: false, sortKey: 3000 };
  assert.equal(computeUnloadedConversationUnread({ ...base, lastOutboundTs: 3000 }), 1);
  // Comportamento atual sem outbound: manual força 1 quando a bridge dá 0.
  assert.equal(
    computeUnloadedConversationUnread({ ...base, remoteUnread: 0, lastOutboundTs: undefined }),
    1,
  );
});

test("não-carregada: selecionada e focada zera mesmo com override manual", () => {
  assert.equal(
    computeUnloadedConversationUnread({
      remoteUnread: 5,
      sortKey: 3000,
      lastOutboundTs: 1000,
      manuallyUnread: true,
      seenSelected: true,
    }),
    0,
  );
});
