// Testes do dedupe de notificações (o mesmo evento reemitido não notifica 2x).
// Corre com: node --test src/lib/notificationDedupe.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NOTIFICATION_DUPLICATE_WINDOW_MS,
  NOTIFICATION_SIGNATURE_WINDOW_MS,
  createNotificationDeduper,
} from "./notificationDedupe.ts";
import { isNotificationSuppressedByWatermark } from "./readState.ts";

function withClock(start = 1_000) {
  let current = start;
  const deduper = createNotificationDeduper(() => current);
  return {
    deduper,
    advance: (ms) => {
      current += ms;
    },
  };
}

const base = { conversationId: "acc:conv1", messageId: "acc:conv1:100", preview: "que nice" };

// Mesmo id nunca notifica duas vezes, mesmo muito depois.
{
  const { deduper, advance } = withClock();
  assert.equal(deduper.shouldNotify(base), true);
  assert.equal(deduper.shouldNotify(base), false);
  advance(NOTIFICATION_DUPLICATE_WINDOW_MS * 10);
  assert.equal(deduper.shouldNotify(base), false);
}

// Id diferente com o mesmo texto na mesma conversa dentro da janela: silencia.
{
  const { deduper, advance } = withClock();
  assert.equal(deduper.shouldNotify(base), true);
  advance(1_500);
  assert.equal(
    deduper.shouldNotify({ ...base, messageId: "acc:conv1:200" }),
    false,
  );
}

// Passada a janela, o mesmo texto pode notificar outra vez (nova mensagem).
{
  const { deduper, advance } = withClock();
  assert.equal(deduper.shouldNotify(base), true);
  advance(NOTIFICATION_DUPLICATE_WINDOW_MS + 1);
  assert.equal(
    deduper.shouldNotify({ ...base, messageId: "acc:conv1:300" }),
    true,
  );
}

// Texto diferente na mesma conversa notifica sempre.
{
  const { deduper } = withClock();
  assert.equal(deduper.shouldNotify(base), true);
  assert.equal(
    deduper.shouldNotify({ ...base, messageId: "acc:conv1:101", preview: "olá" }),
    true,
  );
}

// Mesmo texto e id noutra conversa: é outra pessoa, notifica.
{
  const { deduper } = withClock();
  assert.equal(deduper.shouldNotify(base), true);
  assert.equal(
    deduper.shouldNotify({ ...base, conversationId: "acc:conv2" }),
    true,
  );
}

// Sem messageId continua a haver dedupe por conteúdo dentro da janela.
{
  const { deduper, advance } = withClock();
  const noId = { conversationId: "acc:conv1", preview: "que nice" };
  assert.equal(deduper.shouldNotify(noId), true);
  advance(2_000);
  assert.equal(deduper.shouldNotify(noId), false);
  advance(NOTIFICATION_DUPLICATE_WINDOW_MS);
  assert.equal(deduper.shouldNotify(noId), true);
}

// Mesmo texto e timestamp noutra conversa/id/título: é a mesma mensagem
// reemitida (ex.: addressing LID vs número) — nunca notifica outra vez,
// mesmo muito depois.
{
  const { deduper, advance } = withClock();
  const first = {
    conversationId: "acc:lid-conv",
    messageId: "acc:lid-conv:100",
    title: "Sofia Sousa ♥",
    messageTs: 1_700_000_100_000,
    preview: "que fixe",
  };
  assert.equal(deduper.shouldNotify(first), true);
  advance(NOTIFICATION_SIGNATURE_WINDOW_MS * 10);
  assert.equal(
    deduper.shouldNotify({
      ...first,
      conversationId: "acc:pn-conv",
      messageId: "acc:pn-conv:999",
      title: "351912345678",
    }),
    false,
  );
}

// O bucket ao segundo absorve timestamps em segundos vs ms e arredondamentos.
{
  const { deduper, advance } = withClock();
  const withTs = (messageTs, conversationId, messageId) => ({
    conversationId,
    messageId,
    title: "Sofia Sousa ♥",
    messageTs,
    preview: "que fixe",
  });
  assert.equal(deduper.shouldNotify(withTs(1_700_000_100_123, "acc:c1", "m1")), true);
  assert.equal(deduper.shouldNotify(withTs(1_700_000_100_890, "acc:c2", "m2")), false);
  advance(NOTIFICATION_SIGNATURE_WINDOW_MS + 1);
  assert.equal(deduper.shouldNotify(withTs(1_700_000_101_000, "acc:c2", "m3")), true);
}

// Mesmo texto de uma mensagem genuinamente nova (outro timestamp) notifica.
{
  const { deduper, advance } = withClock();
  const first = { ...base, title: "Sofia Sousa ♥", messageTs: 1_700_000_100_000 };
  assert.equal(deduper.shouldNotify(first), true);
  advance(60_000);
  assert.equal(
    deduper.shouldNotify({ ...first, messageId: "acc:conv1:101", messageTs: 1_700_000_160_000 }),
    true,
  );
}

// Sem timestamp, (título, texto) repetido noutra conversa dentro da janela
// longa silencia; passada a janela volta a notificar.
{
  const { deduper, advance } = withClock();
  const first = { ...base, title: "Sofia Sousa ♥" };
  assert.equal(deduper.shouldNotify(first), true);
  advance(30_000);
  assert.equal(
    deduper.shouldNotify({ ...first, conversationId: "acc:conv2", messageId: "acc:conv2:9" }),
    false,
  );
  advance(NOTIFICATION_SIGNATURE_WINDOW_MS);
  assert.equal(
    deduper.shouldNotify({ ...first, conversationId: "acc:conv2", messageId: "acc:conv2:10" }),
    true,
  );
}

// Sem preview, ids diferentes notificam (não há assinatura de conteúdo).
{
  const { deduper } = withClock();
  assert.equal(deduper.shouldNotify({ ...base, preview: "" }), true);
  assert.equal(
    deduper.shouldNotify({ ...base, messageId: "acc:conv1:999", preview: "   " }),
    true,
  );
}

console.log("notificationDedupe: OK");

// --- Watermark persistido vs dedupe em memória (CONTRACT §2.1) -------------
// O dedupe vive só na sessão; o watermark persistido é a guarda cross-session
// que a store consulta antes de chamar notifyNewMessage. notificationDedupe.ts
// fica intacto: esta secção só compõe os dois na ordem em que a store os usa.
test("watermark persistido suprime re-emissão cross-session que o dedupe já esqueceu", () => {
  const lastNotifiedTs = { "acc:conv1": 1_700_000_100_000 };
  // Nova sessão: dedupe novo (memória vazia) notificaría a re-emissão…
  const freshDeduper = createNotificationDeduper(() => 1_000).shouldNotify;
  const replay = { ...base, messageTs: 1_700_000_100_000 };
  assert.equal(freshDeduper(replay), true);
  // …mas a store suprime antes pelo watermark (ts <= lastNotifiedTs).
  assert.equal(
    isNotificationSuppressedByWatermark(lastNotifiedTs, "acc:conv1", replay.messageTs),
    true,
  );
  // Mensagem nova (ts maior) não é suprimida pelo watermark.
  assert.equal(
    isNotificationSuppressedByWatermark(lastNotifiedTs, "acc:conv1", 1_700_000_100_001),
    false,
  );
});
