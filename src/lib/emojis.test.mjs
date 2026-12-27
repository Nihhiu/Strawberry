// Testes das regras puras do picker de emojis (sem DOM/browser).
// Corre com: node src/lib/emojis.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  MAX_RECENT_EMOJIS,
  addRecentEmoji,
  buildEmojiSearchIndex,
  containsSkinToneModifier,
  loadRecentEmojis,
  matchesSearchQuery,
  normalizeSearchText,
  searchEmojiIndex,
} from "./emojis.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}
function eq(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

// --- Normalização ------------------------------------------------------------
eq(normalizeSearchText("Coração"), "coracao", "remove diacríticos");
eq(normalizeSearchText("GRINNING Face"), "grinning face", "minusculas");

// --- Tons de pele ------------------------------------------------------------
ok(!containsSkinToneModifier("👍"), "base sem modificador");
ok(containsSkinToneModifier("👍🏽"), "variante com modificador");
ok(containsSkinToneModifier("🧑🏿‍💻"), "sequência ZWJ com modificador");

// --- Pesquisa ----------------------------------------------------------------
const entries = [
  { emoji: "😀", name: "rosto risonho", keywords: "feliz grin smile", group: "smileys" },
  { emoji: "👍", name: "polegar para cima", keywords: "thumbs up ok", group: "people" },
  { emoji: "👍🏽", name: "polegar para cima: tom medio", keywords: "thumbs up", group: "people" },
  { emoji: "🍓", name: "morango", keywords: "fruta strawberry", group: "food" },
];
const index = buildEmojiSearchIndex(entries);
eq(searchEmojiIndex(index, "feliz").map((e) => e.emoji), ["😀"], "token por keyword PT");
eq(searchEmojiIndex(index, "GRIN smile").map((e) => e.emoji), ["😀"], "token AND com EN");
eq(searchEmojiIndex(index, "polegar cima").map((e) => e.emoji), ["👍", "👍🏽"], "variante incluída na pesquisa");
eq(searchEmojiIndex(index, "👍🏽").map((e) => e.emoji), ["👍🏽"], "colar o emoji encontra exato");
eq(searchEmojiIndex(index, "inexistente"), [], "sem resultados");
eq(searchEmojiIndex(index, "  "), [], "query vazia");

ok(matchesSearchQuery("Gato fixe", "gato"), "sticker por nome");
ok(matchesSearchQuery("Gato fixe", "FIXE gato"), "sticker tokens AND");
ok(!matchesSearchQuery("Gato fixe", "cão"), "sticker sem match");
ok(matchesSearchQuery("qualquer", ""), "query vazia aceita tudo");

// --- Recentes ----------------------------------------------------------------
eq(loadRecentEmojis(), [], "sem localStorage (Node) devolve vazio");
eq(addRecentEmoji([], "🍓"), ["🍓"], "primeiro recente");
eq(addRecentEmoji(["🍓", "😀"], "😀"), ["😀", "🍓"], "dedupe para a cabeça");
const capped = addRecentEmoji(
  Array.from({ length: MAX_RECENT_EMOJIS }, (_, i) => `e${i}`),
  "novo",
);
eq(capped.length, MAX_RECENT_EMOJIS, "teto de recentes");
eq(capped[0], "novo", "novo à cabeça");

console.log(`\n${n} testes passaram`);
