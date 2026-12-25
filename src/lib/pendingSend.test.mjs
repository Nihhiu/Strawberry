import assert from "node:assert/strict";
import {
  JOIN_SEND_HOLD_MS,
  JOIN_SHORT_MAX_CHARS,
  isJoinShortCandidate,
  isPendingDue,
  isPendingHeld,
  isPendingPaused,
  joinPendingText,
  pendingProgress,
  pendingRemainingMs,
  pendingRemainingSeconds,
} from "./pendingSend.ts";

const base = {
  sendAt: 10_000,
  delayMs: 5_000,
  pausedAt: undefined,
  pausedRemainingMs: undefined,
};

// Contagem e progresso normais.
assert.equal(pendingRemainingMs(base, 7_000), 3_000);
assert.equal(pendingRemainingMs(base, 12_000), 0);
assert.equal(pendingRemainingSeconds(base, 7_100), 3);
assert.equal(pendingRemainingSeconds(base, 10_000), 0);
assert.equal(pendingProgress(base, 5_000), 0);
assert.equal(pendingProgress(base, 7_500), 0.5);
assert.equal(pendingProgress(base, 9_000), 0.8);
assert.equal(pendingProgress(base, 20_000), 1);
assert.equal(isPendingDue(base, 9_999), false);
assert.equal(isPendingDue(base, 10_000), true);
assert.equal(isPendingDue({ ...base, sendAt: 0, delayMs: 0 }, 0), true);

// Pausa congela a contagem e nunca dispara.
const paused = { ...base, pausedAt: 7_000, pausedRemainingMs: 3_000 };
assert.equal(isPendingPaused(paused), true);
assert.equal(isPendingDue(paused, 99_000), false);
assert.equal(pendingRemainingMs(paused, 99_000), 3_000);
assert.equal(pendingProgress(paused, 99_000), 0.4);

// "Juntar envio": janela e elegibilidade das linhas curtas.
assert.equal(JOIN_SEND_HOLD_MS, 3_000);
assert.equal(JOIN_SHORT_MAX_CHARS, 120);

const shortLine = {
  text: "olá",
  attachmentCount: 0,
  hasReply: false,
  hasSchedule: false,
  editing: false,
};
assert.equal(isJoinShortCandidate(shortLine), true);
assert.equal(isJoinShortCandidate({ ...shortLine, text: "a".repeat(120) }), true);
assert.equal(isJoinShortCandidate({ ...shortLine, text: "a".repeat(121) }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, text: "   " }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, text: "linha 1\nlinha 2" }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, text: "linha 1\rlinha 2" }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, attachmentCount: 1 }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, hasReply: true }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, hasSchedule: true }), false);
assert.equal(isJoinShortCandidate({ ...shortLine, editing: true }), false);

assert.equal(joinPendingText("Olá", "tudo bem?"), "Olá\n\ntudo bem?");
assert.equal(joinPendingText("  Olá  ", "  segunda linha  "), "Olá\n\nsegunda linha");
assert.equal(joinPendingText("Olá", "   "), "Olá");
assert.equal(joinPendingText("   ", "Olá"), "Olá");
assert.equal(joinPendingText("", ""), "");

// "Juntar envio": com texto por confirmar no composer a contagem espera e
// nunca dispara (heldByDraft). O progresso fica em 0.
const held = { ...base, delayMs: 3_000, heldByDraft: true };
assert.equal(isPendingHeld(held), true);
assert.equal(isPendingHeld(base), false);
assert.equal(isPendingDue(held, 99_000), false);
assert.equal(pendingRemainingMs(held, 7_000), 3_000);
assert.equal(pendingRemainingSeconds(held, 7_000), 3);
assert.equal(pendingProgress(held, 7_000), 0);
assert.equal(isPendingHeld(paused), false);
assert.equal(isPendingDue({ ...paused, heldByDraft: true }, 99_000), false);
assert.equal(pendingRemainingMs({ ...paused, heldByDraft: true }, 99_000), 3_000);

console.log("pendingSend: todos os testes passaram");
