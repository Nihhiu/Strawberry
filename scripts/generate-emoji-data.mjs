/**
 * Gera `src/lib/emojiData.generated.ts` com TODOS os emojis fully-qualified
 * do Unicode (emoji-test.txt) enriquecidos com as anotações CLDR PT+EN
 * (nome + palavras-chave) para a pesquisa do picker ser bilingue.
 *
 * Uso: node scripts/generate-emoji-data.mjs
 * Requer rede. Se o CLDR falhar, continua só com os nomes do emoji-test.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EMOJI_TEST_URL =
  "https://www.unicode.org/Public/emoji/latest/emoji-test.txt";
const CLDR_URLS = {
  pt: "https://raw.githubusercontent.com/unicode-org/cldr/main/common/annotations/pt.xml",
  en: "https://raw.githubusercontent.com/unicode-org/cldr/main/common/annotations/en.xml",
};

const GROUP_IDS = {
  "Smileys & Emotion": "smileys",
  "People & Body": "people",
  "Animals & Nature": "animals",
  "Food & Drink": "food",
  "Travel & Places": "travel",
  Activities: "activities",
  Objects: "objects",
  Symbols: "symbols",
  Flags: "flags",
};

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return res.text();
}

function decodeXml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&");
}

/** `<annotation cp="😀">kw1 | kw2</annotation>` e `type="tts"` (nome falado). */
function parseCldrXml(xml) {
  const annotations = {};
  const pattern = /<annotation\s+cp="([^"]*)"(?:\s+type="tts")?\s*>([\s\S]*?)<\/annotation>/g;
  for (const match of xml.matchAll(pattern)) {
    const cp = decodeXml(match[1]);
    const value = decodeXml(match[2]).trim();
    const slot = (annotations[cp] ??= {});
    if (/type="tts"/.test(match[0])) slot.tts = value;
    else slot.default = value.split("|").map((part) => part.trim()).filter(Boolean);
  }
  return annotations;
}

async function fetchCldrAnnotations(url) {
  return parseCldrXml(await fetchText(url));
}

function parseEmojiTest(text) {
  const entries = [];
  let groupName = null;
  for (const line of text.split(/\r?\n/)) {
    const groupMatch = line.match(/^#\s+group:\s*(.+)$/);
    if (groupMatch) {
      groupName = groupMatch[1].trim();
      continue;
    }
    // Linha de emoji: "<códigos> ; fully-qualified # <emoji> E<x.y> <nome>"
    const match = line.match(/;\s*fully-qualified\s+#\s+(\S+)\s+E[\d.]+\s+(.+)$/);
    if (!match || !groupName || groupName === "Component") continue;
    const group = GROUP_IDS[groupName];
    if (!group) throw new Error(`Grupo Unicode desconhecido: ${groupName}`);
    entries.push({ emoji: match[1], unicodeName: match[2].trim(), group });
  }
  return entries;
}

const emojiTestText = await fetchText(EMOJI_TEST_URL);
const parsed = parseEmojiTest(emojiTestText);

let pt = {};
let en = {};
const [ptResult, enResult] = await Promise.allSettled([
  fetchCldrAnnotations(CLDR_URLS.pt),
  fetchCldrAnnotations(CLDR_URLS.en),
]);
if (ptResult.status === "fulfilled") pt = ptResult.value;
else console.warn(`Aviso: CLDR pt falhou (${ptResult.reason?.message}).`);
if (enResult.status === "fulfilled") en = enResult.value;
else console.warn(`Aviso: CLDR en falhou (${enResult.reason?.message}).`);
console.log(`CLDR: ${Object.keys(pt).length} pt, ${Object.keys(en).length} en`);

const entries = parsed.map(({ emoji, unicodeName, group }) => {
  const keywords = new Set([
    ...(pt[emoji]?.default ?? []),
    ...(en[emoji]?.default ?? []),
  ]);
  return {
    emoji,
    name: pt[emoji]?.tts ?? en[emoji]?.tts ?? unicodeName,
    keywords: [...keywords].join(" "),
    group,
  };
});

const counts = {};
for (const entry of entries) counts[entry.group] = (counts[entry.group] ?? 0) + 1;

const outPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "lib",
  "emojiData.generated.ts",
);
// JSON.parse em vez de literal: 4k objetos literais excedem o limite de
// união do TS (TS2590) e pesam no typecheck.
const json = JSON.stringify(entries);
writeFileSync(
  outPath,
  `// GERADO por scripts/generate-emoji-data.mjs — não editar à mão.\n` +
    `// Fonte: Unicode emoji-test.txt (fully-qualified) + anotações CLDR PT/EN.\n` +
    `// Importado sob demanda (dynamic import) pelo ConversationComposer; exporta\n` +
    `// a string crua e o parse fica adiado para depois do import (ver ./emojis).\n\n` +
    `export const EMOJI_JSON = ${JSON.stringify(json)};\n\n` +
    `// Sem parse no module-eval (APP2): o composer faz o parse do EMOJI_JSON\n` +
    `// acima só depois de o dynamic import resolver — ver parseEmojiData em ./emojis.\n`,
  "utf8",
);
console.log(`Gerados ${entries.length} emojis em ${outPath}`);
console.log("Por grupo:", counts);
