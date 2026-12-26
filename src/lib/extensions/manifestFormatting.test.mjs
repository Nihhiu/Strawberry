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
  ok(errors.length === 0, "formatting WhatsApp válido (forma antiga)");
  ok(manifest.formatting?.rules?.bold?.type === "wrap" && manifest.formatting.rules.bold.start === "*", "bold preservado e normalizado para rules");
  ok(manifest.formatting?.rules?.quote?.type === "line" && manifest.formatting.rules.quote.prefix === "> ", "quote preservado");
  ok(manifest.formatting?.rules?.italic !== undefined, "italic preservado");
}
{
  const { manifest, errors } = validateManifest({ ...base, formatting: signal });
  ok(errors.length === 0 && manifest.formatting?.rules?.bold?.start === "**", "formatting Signal válido");
  ok(manifest.formatting?.rules?.quote === undefined, "formatos omitidos continuam ausentes");
}
{
  const { manifest, errors } = validateManifest({ ...base, formatting: { bold: { type: "wrap", start: "<b>", end: "</b>" } } });
  ok(errors.length === 0 && manifest.formatting?.rules?.bold?.start === "<b>" && manifest.formatting.rules.bold.end === "</b>", "marcadores distintos são aceites");
}
{
  const { manifest, errors } = validateManifest({
    ...base,
    formatting: {
      rules: whatsapp,
      escape: "\\",
      combinations: [["bold", "italic"], ["code", "bold"]],
    },
  });
  ok(errors.length === 0, "formatting na forma nova é válido");
  ok(manifest.formatting?.escape === "\\", "escape preservado");
  ok(JSON.stringify(manifest.formatting?.combinations) === JSON.stringify([["bold", "italic"], ["code", "bold"]]), "combinations válidas preservadas");
}
{
  const { manifest, errors } = validateManifest({
    ...base,
    formatting: { rules: whatsapp, combinations: [] },
  });
  ok(errors.length === 0 && Array.isArray(manifest.formatting?.combinations) && manifest.formatting.combinations.length === 0, "combinations vazia (nenhuma combinação) é aceite");
}
for (const bad of [
  { rules: whatsapp, escape: "" },
  { rules: whatsapp, escape: "ab" },
  { rules: whatsapp, escape: " " },
  { rules: whatsapp, combinations: "bold" },
  { rules: whatsapp, combinations: [["bold"]] },
  { rules: whatsapp, combinations: [["bold", "nope"]] },
  { rules: whatsapp, combinations: [["bold", "bold"]] },
  { rules: whatsapp, combinations: [["bold", "italic", "italic"]] },
  { rules: whatsapp, escape: "\\", extra: true },
  { rules: "bold" },
]) {
  const { manifest, errors } = validateManifest({ ...base, formatting: bad });
  ok(manifest === null && errors.length > 0, `formatting novo inválido rejeitado: ${JSON.stringify(bad)}`);
}
{
  const { manifest, errors } = validateManifest({ ...base, formatting: { rules: { bold: whatsapp.bold, nope: {} } } });
  ok(manifest === null && errors.some((e) => e.includes("formatting.rules.nope")), "formato desconhecido em rules é rejeitado");
}
{
  const { manifest, errors } = validateManifest({ ...base, formatting: { rules: {}, escape: "\\" } });
  ok(errors.length === 0 && manifest.formatting === undefined, "rules vazias omitem formatting");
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
