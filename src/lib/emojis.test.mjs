// Testes das regras puras do picker de emojis (sem DOM/browser).
// Corre com: node src/lib/emojis.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  EMOJI_GRID_COLUMNS,
  EMOJI_GRID_ROW_HEIGHT,
  MAX_RECENT_EMOJIS,
  addRecentEmoji,
  buildEmojiSearchIndex,
  containsSkinToneModifier,
  getEmojiGridWindow,
  loadRecentEmojis,
  matchesSearchQuery,
  normalizeSearchText,
  parseEmojiData,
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

// --- Parse adiado do catálogo (regressão APP2: sem parse no module-eval) ---
eq(
  parseEmojiData(JSON.stringify(entries)),
  entries,
  "parseEmojiData devolve as entradas do JSON cru",
);
assert.throws(() => parseEmojiData('{"emoji":"😀"}'), /array/);
n++;
console.log(`ok ${n} - parseEmojiData rejeita JSON não-array`);
assert.throws(() => parseEmojiData("não-json"));
n++;
console.log(`ok ${n} - parseEmojiData rejeita JSON inválido`);

// --- Janela virtual da grelha (regressão APP2: só visíveis + overscan) ------
const emptyWindow = getEmojiGridWindow({ count: 0, scrollTop: 0, viewportHeight: 248 });
eq(
  emptyWindow,
  { startIndex: 0, endIndex: 0, startRow: 0, endRow: 0, offsetTop: 0, totalHeight: 0, totalRows: 0 },
  "grelha vazia não renderiza nada",
);

eq(EMOJI_GRID_COLUMNS, 8, "grelha de 8 colunas");
eq(EMOJI_GRID_ROW_HEIGHT, 36, "linha = 34px + gap 2px");

const topWindow = getEmojiGridWindow({ count: 200, scrollTop: 0, viewportHeight: 248 });
// 248px = 7 linhas visíveis (ceil 248/36) + 2 de overscan abaixo = 9 linhas.
eq(topWindow.totalRows, 25, "200 emojis em 8 colunas = 25 linhas");
eq(topWindow.totalHeight, 25 * 36 - 2, "espaçador com altura total");
eq(topWindow.startIndex, 0, "topo: primeira linha renderizada é a 0");
eq(topWindow.endRow, 9, "topo: visíveis + overscan de 2 linhas");
eq(topWindow.endIndex, 72, "topo: só 72 botões montados de 200");
eq(topWindow.offsetTop, 0, "topo: sem deslocamento");
ok(topWindow.endIndex - topWindow.startIndex < 200, "janela limitada, não a lista toda");

const midWindow = getEmojiGridWindow({ count: 200, scrollTop: 360, viewportHeight: 248 });
// scrollTop 360 = linha 10; janela = 10-2 .. ceil(608/36)+2 = 8..19.
eq(midWindow.startRow, 8, "meio: overscan de 2 linhas acima");
eq(midWindow.startIndex, 64, "meio: início alinhado à linha");
eq(midWindow.offsetTop, 288, "meio: deslocamento = startRow * 36");
eq(midWindow.endRow, 19, "meio: overscan de 2 linhas abaixo");
eq(midWindow.endIndex, 152, "meio: fim alinhado à linha");

const partialWindow = getEmojiGridWindow({ count: 10, scrollTop: 0, viewportHeight: 248 });
eq(partialWindow.totalRows, 2, "última linha parcial conta como linha");
eq(partialWindow.endIndex, 10, "fim truncado na contagem real, não na grelha");

const staleWindow = getEmojiGridWindow({
  count: 200,
  scrollTop: 999_999,
  viewportHeight: 248,
});
ok(staleWindow.endIndex === 200, "scrollTop stale não produz janela vazia");
ok(staleWindow.startIndex < staleWindow.endIndex, "janela do fim não-vazia");

const noOverscan = getEmojiGridWindow({
  count: 200,
  scrollTop: 0,
  viewportHeight: 248,
  overscanRows: 0,
});
eq(noOverscan.endIndex, 56, "overscan 0 = só as 7 linhas visíveis");

console.log(`\n${n} testes passaram`);
