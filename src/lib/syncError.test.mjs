// Testes da classificação de erros de sync por conta (sem DOM/browser).
// Corre com: node --test src/lib/syncError.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearSyncError,
  describeSyncError,
  recordSyncError,
  withoutSyncErrors,
} from "./syncError.ts";

const AT = 1_700_000_000_000;

// --- describeSyncError: formato por transporte ------------------------------

test("string SESSION_EXPIRED com status embutido é session_expired", () => {
  const err = describeSyncError(
    "SESSION_EXPIRED: sessão expirada (Bridge 502 em /conversations)",
    AT,
  );
  assert.equal(err.kind, "session_expired");
  assert.equal(err.code, "SESSION_EXPIRED");
  assert.equal(err.status, 502);
  assert.equal(err.at, AT);
  assert.match(err.message, /SESSION_EXPIRED/);
});

test("o 502 do Messenger (GraphQL 200 com erros) é sync_failed genérico, não sessão", () => {
  // Reprodução live (ws-live-diag): o upstream respondeu 200 com errors[]
  // e a bridge abortou com 502 genérico antes de qualquer thread. O «200»
  // do texto é o status upstream — não pode virar status da bridge nem
  // prova de sessão expirada.
  const err = describeSyncError("Messenger GraphQL 200: upstream rejected the sync request", AT);
  assert.equal(err.kind, "sync_failed");
  assert.equal(err.status, undefined);
  assert.equal(err.code, undefined);
});

test("Error HTTP «Bridge 502 em /conversations» extrai o status", () => {
  const err = describeSyncError(new Error("Bridge 502 em /conversations"), AT);
  assert.equal(err.kind, "sync_failed");
  assert.equal(err.status, 502);
});

test("detalhe da bridge com o status no fim («… (Bridge 502 em …)») é parseado", () => {
  const err = describeSyncError(
    new Error("Messenger GraphQL sync rejected (Bridge 502 em /conversations)"),
    AT,
  );
  assert.equal(err.status, 502);
  assert.equal(err.kind, "sync_failed");
});

test("objeto com status 403 é session_expired", () => {
  const err = describeSyncError({ status: 403, message: "Forbidden" }, AT);
  assert.equal(err.kind, "session_expired");
  assert.equal(err.status, 403);
  assert.equal(err.message, "Forbidden");
});

test("objecto com code SESSION_EXPIRED explícito é session_expired mesmo com 502", () => {
  const err = describeSyncError({ code: "SESSION_EXPIRED", status: 502, message: "gone" }, AT);
  assert.equal(err.kind, "session_expired");
  assert.equal(err.code, "SESSION_EXPIRED");
  assert.equal(err.status, 502);
});

test("Error com propriedade status 401 é session_expired", () => {
  const error = new Error("unauthorized");
  error.status = 401;
  const err = describeSyncError(error, AT);
  assert.equal(err.kind, "session_expired");
  assert.equal(err.status, 401);
});

test("palavras de checkpoint/login na mensagem classificam session_expired", () => {
  assert.equal(describeSyncError(new Error("checkpoint required"), AT).kind, "session_expired");
  assert.equal(describeSyncError(new Error("login required"), AT).kind, "session_expired");
  assert.equal(describeSyncError(new Error("sessão expirada"), AT).kind, "session_expired");
});

test("erro desconhecido cai para sync_failed com mensagem não-vazia", () => {
  for (const bad of [null, undefined, {}, 42, ""]) {
    const err = describeSyncError(bad, AT);
    assert.equal(err.kind, "sync_failed");
    assert.equal(typeof err.message, "string");
    assert.ok(err.message.length > 0);
    assert.equal(err.at, AT);
  }
});

test("mensagem é colapsada (espaços) e limitada a 300 caracteres", () => {
  const err = describeSyncError("linha1\n\n  linha2\t fim", AT);
  assert.equal(err.message, "linha1 linha2 fim");
  const long = describeSyncError("x".repeat(500), AT);
  assert.equal(long.message.length, 300);
  assert.ok(long.message.endsWith("…"));
});

test("status numérico fora de 100–599 é ignorado (não vira status)", () => {
  const err = describeSyncError({ status: 200, message: "ok-ish" }, AT);
  // 200 é um status válido estruturalmente; fica registado mas não classifica.
  assert.equal(err.status, 200);
  assert.equal(err.kind, "sync_failed");
  const bogus = describeSyncError({ status: 12345, message: "bogus" }, AT);
  assert.equal(bogus.status, undefined);
});

// --- recordSyncError / clearSyncError / withoutSyncErrors --------------------

test("recordSyncError guarda por conta sem tocar nas outras", () => {
  const record = { other: describeSyncError(new Error("Bridge 500 em /conversations"), AT) };
  const next = recordSyncError(record, "acc1", new Error("Bridge 502 em /conversations"), AT);
  assert.notEqual(next, record);
  assert.equal(next.other, record.other);
  assert.equal(next.acc1.status, 502);
  assert.equal(next.acc1.at, AT);
});

test("recordSyncError deduplica a mesma falha repetida pelo polling (mesma referência)", () => {
  const first = recordSyncError({}, "acc1", "Bridge 502 em /conversations", AT);
  // Poll seguinte, mesma mensagem, instante posterior: nada muda — o `at`
  // fica o da primeira ocorrência e o registo mantém a referência.
  const again = recordSyncError(first, "acc1", "Bridge 502 em /conversations", AT + 60_000);
  assert.equal(again, first);
  assert.equal(again.acc1.at, AT);
});

test("recordSyncError substitui quando a mensagem muda", () => {
  const first = recordSyncError({}, "acc1", "Bridge 502 em /conversations", AT);
  const next = recordSyncError(first, "acc1", "Bridge 503 em /conversations", AT + 1);
  assert.notEqual(next, first);
  assert.equal(next.acc1.status, 503);
  assert.equal(next.acc1.at, AT + 1);
});

test("clearSyncError remove só a conta alvo; ausente devolve a mesma referência", () => {
  const record = recordSyncError({}, "acc1", "boom", AT);
  const withOther = recordSyncError(record, "acc2", "boom2", AT);
  const cleared = clearSyncError(withOther, "acc1");
  assert.equal(cleared.acc1, undefined);
  assert.equal(cleared.acc2, withOther.acc2);
  assert.equal(clearSyncError(cleared, "acc1"), cleared);
  assert.equal(clearSyncError(cleared, "inexistente"), cleared);
});

test("withoutSyncErrors purga várias contas e é estável sem alvos", () => {
  let record = recordSyncError({}, "a", "x", AT);
  record = recordSyncError(record, "b", "y", AT);
  record = recordSyncError(record, "c", "z", AT);
  const purged = withoutSyncErrors(record, ["a", "c"]);
  assert.deepEqual(Object.keys(purged), ["b"]);
  assert.equal(withoutSyncErrors(purged, ["a", "c"]), purged);
});
