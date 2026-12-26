// Testes das regras puras de leitura local (supressão de notificações sem
// recibos ao servidor). Corre com: node --test src/lib/readState.test.mjs
import assert from "node:assert/strict";
import {
  bumpReadCutoff,
  isAlreadyReadLocally,
  isCoveredByReadCutoff,
  maxMessageTs,
  sameNumberRecord,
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
