// Testes da validação de `formatting` no manifesto de extensão.
// Corre com: node src/lib/extensions/manifestFormatting.test.mjs
import assert from "node:assert/strict";
import { validateManifest } from "./manifest.ts";

let n = 0;
function ok(cond, label) {
  assert.ok(cond, label);
  n++;
  console.log(`ok ${n} - ${label}`);
}

const base = {
  id: "com.example.test",
  name: "Test",
  version: "1.0.0",
  platform: { name: "Test", color: "#123456" },
  transport: "bridge",
  endpoint: "http://127.0.0.1:8787",
  capabilities: ["sendText"],
  auth: { type: "none", fields: [] },
  permissions: [],
};

const whatsapp = {
  bold: { type: "wrap", start: "*", end: "*" },
  italic: { type: "wrap", start: "_", end: "_" },
  strikethrough: { type: "wrap", start: "~", end: "~" },
  code: { type: "wrap", start: "```", end: "```" },
  quote: { type: "line", prefix: "> " },
};

const signal = {
  bold: { type: "wrap", start: "**", end: "**" },
  italic: { type: "wrap", start: "*", end: "*" },
  strikethrough: { type: "wrap", start: "~~", end: "~~" },
  code: { type: "wrap", start: "`", end: "`" },
};

ok(validateManifest(base).manifest.formatting === undefined, "sem formatting o campo fica ausente");
ok(validateManifest({ ...base, formatting: {} }).manifest.formatting === undefined, "formatting vazio fica ausente");
{
  const { manifest, errors } = validateManifest({ ...base, formatting: whatsapp });
  ok(errors.length === 0, "formatting WhatsApp válido");
  ok(manifest.formatting?.bold?.type === "wrap" && manifest.formatting.bold.start === "*", "bold preservado");
  ok(manifest.formatting?.quote?.type === "line" && manifest.formatting.quote.prefix === "> ", "quote preservado");
  ok(manifest.formatting?.italic !== undefined, "italic preservado");
}
{
  const { manifest, errors } = validateManifest({ ...base, formatting: signal });
  ok(errors.length === 0 && manifest.formatting?.bold?.start === "**", "formatting Signal válido");
  ok(manifest.formatting?.quote === undefined, "formatos omitidos continuam ausentes");
}
{
  const { manifest, errors } = validateManifest({ ...base, formatting: { bold: { type: "wrap", start: "<b>", end: "</b>" } } });
  ok(errors.length === 0 && manifest.formatting?.bold?.start === "<b>" && manifest.formatting.bold.end === "</b>", "marcadores distintos são aceites");
}

for (const bad of [
  "bold",
  null,
  [],
  { unknown: { type: "wrap", start: "*", end: "*" } },
  { bold: null },
  { bold: "*" },
  { bold: { type: "line", prefix: "> " } },
  { bold: { type: "wrap", start: "", end: "" } },
  { bold: { type: "wrap", start: "*", end: "" } },
  { bold: { type: "wrap", start: " ", end: " " } },
  { bold: { type: "wrap", start: "*\n", end: "*" } },
  { bold: { type: "wrap", start: "x".repeat(17), end: "x".repeat(17) } },
  { quote: { type: "wrap", start: ">", end: ">" } },
  { quote: { type: "line", prefix: "" } },
  { quote: { type: "line", prefix: "   " } },
  { quote: { type: "line", prefix: ">\n" } },
  { quote: { type: "line", prefix: ">".repeat(17) } },
]) {
  const { manifest, errors } = validateManifest({ ...base, formatting: bad });
  ok(manifest === null && errors.length > 0, `formatting inválido rejeitado: ${JSON.stringify(bad)}`);
}
{
  const { manifest, errors } = validateManifest({
    ...base,
    formatting: { bold: { type: "wrap", start: "*", end: "*" }, nope: { type: "wrap", start: "_", end: "_" } },
  });
  ok(manifest === null && errors.some((e) => e.includes("formatting.nope")), "formato desconhecido é rejeitado");
}

console.log(`\n${n} asserções OK`);
