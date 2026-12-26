// Testes do núcleo de formatação (regras declaradas pela extensão).
// Corre com: node src/lib/formatting.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  applyTextFormat,
  getActiveTextFormats,
  hasTextFormatting,
  isTextFormatActive,
  isValidFormatRule,
  parseFormattedText,
  stripFormatting,
} from "./formatting.ts";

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

// Sintaxes de exemplo: WhatsApp (marcadores simples) e Signal (asteriscos
// duplicados para negrito e triplos para negrito + itálico).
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

function visible(text, formatting) {
  return stripFormatting(text, formatting);
}
function segmentsOf(text, formatting) {
  return parseFormattedText(text, formatting).map((segment) => ({
    text: segment.text,
    formats: segment.formats,
  }));
}
function apply(text, selected, format, formatting) {
  const start = text.indexOf(selected);
  assert.ok(start >= 0, `seleção presente: ${selected}`);
  const result = applyTextFormat(text, start, start + selected.length, format, formatting);
  return { ...result, selected: result.text.slice(result.selectionStart, result.selectionEnd) };
}

// --- Validação de regras ---------------------------------------------------
ok(hasTextFormatting(whatsapp), "formatação declarada é reconhecida");
ok(!hasTextFormatting(undefined) && !hasTextFormatting({}), "sem regras não há formatação");
for (const format of ["bold", "italic", "strikethrough", "code", "quote"]) {
  const isQuote = format === "quote";
  const valid = isQuote
    ? { type: "line", prefix: "> " }
    : { type: "wrap", start: "**", end: "**" };
  ok(isValidFormatRule(format, valid), `regra válida para ${format}`);
  ok(
    !isValidFormatRule(format, isQuote ? { type: "wrap", start: ">", end: ">" } : { type: "line", prefix: "> " }),
    `${format} rejeita tipo de regra trocado`,
  );
}
ok(!isValidFormatRule("bold", { type: "wrap", start: "", end: "" }), "marcador vazio rejeitado");
ok(!isValidFormatRule("bold", { type: "wrap", start: "a b", end: "c" }), "espaço no marcador inline rejeitado");
ok(!isValidFormatRule("bold", { type: "wrap", start: "12\n", end: "x" }), "quebra de linha no marcador rejeitada");
ok(!isValidFormatRule("quote", { type: "line", prefix: "   " }), "prefixo só com espaços rejeitado");
ok(!isValidFormatRule("quote", { type: "line", prefix: "a\nb" }), "quebra de linha no prefixo rejeitada");

// --- Parser -----------------------------------------------------------------
{
  const raw = "mensagem simples";
  eq(visible(raw, signal), raw, "sem marcadores o texto fica intacto");
  eq(segmentsOf(raw, signal), [{ text: raw, formats: [] }], "texto simples é um segmento sem formatos");
  eq(parseFormattedText("*negrito*", undefined), [{ text: "*negrito*", start: 0, end: 9, formats: [] }], "sem declaração os marcadores ficam literais");
}
{
  const out = parseFormattedText("olá *mundo*!", whatsapp);
  eq(out, [
    { text: "olá ", start: 0, end: 4, formats: [] },
    { text: "mundo", start: 5, end: 10, formats: ["bold"] },
    { text: "!", start: 11, end: 12, formats: [] },
  ], "WhatsApp: negrito com offsets no texto original");
  eq(visible("_itálico_ e ~riscado~ e ```código```", whatsapp), "itálico e riscado e código", "WhatsApp: itálico, riscado e código");
  eq(segmentsOf("_itálico_", whatsapp), [{ text: "itálico", formats: ["italic"] }], "WhatsApp: itálico");
  eq(segmentsOf("~riscado~", whatsapp), [{ text: "riscado", formats: ["strikethrough"] }], "WhatsApp: riscado");
  eq(segmentsOf("```código```", whatsapp), [{ text: "código", formats: ["code"] }], "WhatsApp: código");
}
{
  eq(segmentsOf("**negrito**", signal), [{ text: "negrito", formats: ["bold"] }], "Signal: negrito com **");
  eq(segmentsOf("*itálico*", signal), [{ text: "itálico", formats: ["italic"] }], "Signal: itálico com *");
  eq(segmentsOf("~~riscado~~", signal), [{ text: "riscado", formats: ["strikethrough"] }], "Signal: riscado com ~~");
  eq(segmentsOf("`código`", signal), [{ text: "código", formats: ["code"] }], "Signal: código com `");
  eq(segmentsOf("***ambos***", signal), [{ text: "ambos", formats: ["bold", "italic"] }], "Signal: *** combina negrito e itálico");
  eq(
    segmentsOf("*itálico **negrito** fim*", signal),
    [
      { text: "itálico ", formats: ["italic"] },
      { text: "negrito", formats: ["bold", "italic"] },
      { text: " fim", formats: ["italic"] },
    ],
    "Signal: negrito aninhado dentro de itálico",
  );
  eq(
    segmentsOf("**negrito *itálico* fim**", signal),
    [
      { text: "negrito ", formats: ["bold"] },
      { text: "itálico", formats: ["bold", "italic"] },
      { text: " fim", formats: ["bold"] },
    ],
    "Signal: itálico aninhado dentro de negrito",
  );
  eq(segmentsOf("**neg rito**", signal), [{ text: "neg rito", formats: ["bold"] }], "Signal: espaços internos continuam dentro do span");
}
{
  eq(segmentsOf("*aberto", signal).map((s) => s.text).join(""), "*aberto", "marcador sem fecho fica literal");
  ok(segmentsOf("*aberto", signal).every((s) => s.formats.length === 0), "marcador sem fecho não formata");
  eq(segmentsOf("2 * 3 * 4", signal).map((s) => s.text).join(""), "2 * 3 * 4", "asteriscos soltos ficam literais");
  eq(visible("_sem par", whatsapp), "_sem par", "marcador WhatsApp sem fecho fica literal");
  eq(visible("_a_", whatsapp), "a", "itálico simples WhatsApp");
}
{
  // Com só `*` declarado, cada asterisco do run consecutivo abre/fecha um nível.
  eq(segmentsOf("**negrito**", whatsapp), [
    { text: "negrito", formats: ["bold"] },
  ], "WhatsApp: run de asteriscos fecha o mesmo número de níveis que abre");
}
{
  // Sintaxe desconhecida pela extensão não é interpretada.
  const semQuote = { bold: whatsapp.bold };
  eq(visible("> citação", semQuote), "> citação", "extensão sem quote não interpreta prefixo");
  eq(visible("_itálico_", semQuote), "_itálico_", "extensão sem italic não interpreta _");
  eq(segmentsOf("```x```", semQuote), [{ text: "```x```", formats: [] }], "marcadores de formato não declarado ficam literais");
}
{
  const out = parseFormattedText("> *forte*\n> segunda\nnormal", whatsapp);
  eq(
    out.map((s) => ({ text: s.text, formats: s.formats })),
    [
      { text: "forte", formats: ["bold", "quote"] },
      { text: "\n", formats: ["quote"] },
      { text: "segunda", formats: ["quote"] },
      { text: "\n", formats: [] },
      { text: "normal", formats: [] },
    ],
    "quote: linhas consecutivas partilham o bloco; a linha seguinte fica fora",
  );
  const quoteSegment = out.find((s) => s.text === "forte");
  eq([quoteSegment.start, quoteSegment.end], [3, 8], "quote + inline mantém offsets originais");
  eq(visible("> citação\n> segunda", whatsapp), "citação\nsegunda", "prefixos de citação removidos");
  eq(visible("> citação\nnormal", whatsapp), "citação\nnormal", "citação de uma só linha");
  eq(visible("texto \\> seta", whatsapp), "texto \\> seta", "prefixo só no início da linha");
}
{
  // Regras gerais com marcadores distintos.
  const html = {
    bold: { type: "wrap", start: "<b>", end: "</b>" },
    italic: { type: "wrap", start: "<i>", end: "</i>" },
  };
  eq(visible("<b>forte <i>e itálico</i></b>", html), "forte e itálico", "marcadores distintos e aninhados");
  eq(segmentsOf("<b>forte <i>e itálico</i></b>", html), [
    { text: "forte ", formats: ["bold"] },
    { text: "e itálico", formats: ["bold", "italic"] },
  ], "marcadores distintos: formatos por segmento");
  eq(visible("<b>aberto", html), "<b>aberto", "marcador distinto sem fecho fica literal");
}

// --- Aplicar / toggle -------------------------------------------------------
{
  const r = apply("olá mundo", "mundo", "bold", whatsapp);
  eq(r.text, "olá *mundo*", "aplicar negrito WhatsApp");
  eq(r.selected, "mundo", "seleção fica no conteúdo, sem marcadores");
  ok(isTextFormatActive(r.text, r.selectionStart, r.selectionEnd, "bold", whatsapp), "negrito fica ativo");
  const back = applyTextFormat(r.text, r.selectionStart, r.selectionEnd, "bold", whatsapp);
  eq(back.text, "olá mundo", "toggle remove o negrito");
  eq(back.selectionStart, 4, "seleção preservada ao remover");
}
{
  const r = apply("olá mundo", "mundo", "bold", signal);
  eq(r.text, "olá **mundo**", "aplicar negrito Signal");
  const both = applyTextFormat(r.text, r.selectionStart, r.selectionEnd, "italic", signal);
  eq(both.text, "olá ***mundo***", "negrito + itálico Signal usa ***");
  eq(getActiveTextFormats(both.text, both.selectionStart, both.selectionEnd, signal), ["bold", "italic"], "ambos ativos");
  eq(segmentsOf(both.text, signal).find((s) => s.text === "mundo")?.formats, ["bold", "italic"], "parser reconhece ambos");
  const semBold = applyTextFormat(both.text, both.selectionStart, both.selectionEnd, "bold", signal);
  eq(semBold.text, "olá *mundo*", "toggle de negrito mantém itálico");
  const semItalic = applyTextFormat(semBold.text, semBold.selectionStart, semBold.selectionEnd, "italic", signal);
  eq(semItalic.text, "olá mundo", "toggle de itálico remove o último formato");
}
{
  const r1 = apply("olá mundo", "mundo", "bold", whatsapp);
  const r2 = applyTextFormat(r1.text, r1.selectionStart, r1.selectionEnd, "italic", whatsapp);
  eq(r2.text, "olá *_mundo_*", "negrito + itálico WhatsApp aninha marcadores");
  eq(r2.text.slice(r2.selectionStart, r2.selectionEnd), "mundo", "seleção continua no texto após combinar");
  eq(getActiveTextFormats(r2.text, r2.selectionStart, r2.selectionEnd, whatsapp), ["bold", "italic"], "ambos ativos WhatsApp");
  eq(visible(r2.text, whatsapp), "olá mundo", "texto visível sem marcadores");
  eq(segmentsOf(r2.text, whatsapp).find((s) => s.text === "mundo")?.formats, ["bold", "italic"], "parser reconhece aninhado WhatsApp");
  const r3 = applyTextFormat(r2.text, r2.selectionStart, r2.selectionEnd, "bold", whatsapp);
  eq(r3.text, "olá _mundo_", "toggle de negrito remove só o marcador externo");
  const r4 = applyTextFormat(r3.text, r3.selectionStart, r3.selectionEnd, "italic", whatsapp);
  eq(r4.text, "olá mundo", "toggle de itálico limpa o resto");
}
{
  const r = apply("olá mundo", "mundo", "bold", whatsapp);
  const r2 = applyTextFormat(r.text, r.selectionStart, r.selectionEnd, "italic", whatsapp);
  const r3 = applyTextFormat(r2.text, r2.selectionStart, r2.selectionEnd, "italic", whatsapp);
  eq(r3.text, "olá *mundo*", "remover itálico interno mantém negrito externo");
  eq(segmentsOf(r3.text, whatsapp).find((s) => s.text === "mundo")?.formats, ["bold"], "negrito continua no parser");
}
{
  const r = apply("  olá mundo  ", "  olá mundo  ", "bold", whatsapp);
  eq(r.text, "  *olá mundo*  ", "espaços nas pontas ficam fora dos marcadores");
  eq(r.selected, "olá mundo", "seleção cobre só o conteúdo");
}
{
  // Seleção inclui os próprios marcadores.
  const whole = applyTextFormat("*mundo*", 0, 7, "bold", whatsapp);
  eq(whole.text, "mundo", "selecionar *mundo* e aplicar negrito remove");
  eq(whole.text.slice(whole.selectionStart, whole.selectionEnd), "mundo", "seleção fica no conteúdo ao remover");
  const partial = applyTextFormat("*mundo*", 2, 5, "italic", whatsapp);
  eq(partial.text, "*m_und_o*", "formata apenas o texto visível selecionado");
  eq(segmentsOf(partial.text, whatsapp), [
    { text: "m", formats: ["bold"] },
    { text: "und", formats: ["bold", "italic"] },
    { text: "o", formats: ["bold"] },
  ], "seleção parcial mantém o negrito à volta");
}
{
  // Quote é por linhas: selecionar parte de uma linha cita a linha inteira.
  const r = apply("primeira linha\nsegunda linha", "linha\nsegunda", "quote", whatsapp);
  eq(r.text, "> primeira linha\n> segunda linha", "quote adiciona prefixo às linhas tocadas");
  eq(r.selected, "linha\n> segunda", "seleção após quote cobre o conteúdo das linhas");
  ok(isTextFormatActive(r.text, r.selectionStart, r.selectionEnd, "quote", whatsapp), "quote fica ativo");
  const back = applyTextFormat(r.text, r.selectionStart, r.selectionEnd, "quote", whatsapp);
  eq(back.text, "primeira linha\nsegunda linha", "toggle de quote remove os prefixos");
  eq(segmentsOf("> *forte*", whatsapp)[0].formats, ["bold", "quote"], "quote combina com inline");
}
{
  // Várias linhas com wrap: cada linha ganha o seu par de marcadores.
  const r = apply("um\ndois", "um\ndois", "bold", whatsapp);
  eq(r.text, "*um*\n*dois*", "negrito em várias linhas formata linha a linha");
  eq(r.selected, "um*\n*dois", "seleção cobre o conteúdo formatado entre linhas");
  ok(getActiveTextFormats(r.text, r.selectionStart, r.selectionEnd, whatsapp).includes("bold"), "negrito multi-linha ativo");
  const both = applyTextFormat(r.text, r.selectionStart, r.selectionEnd, "italic", whatsapp);
  eq(both.text, "*_um_*\n*_dois_*", "combinar itálico em várias linhas mantém negrito");
  eq(getActiveTextFormats(both.text, both.selectionStart, both.selectionEnd, whatsapp).sort(), ["bold", "italic"], "ambos ativos em várias linhas");
  eq(visible(both.text, whatsapp), "um\ndois", "texto visível multi-linha");
  const semBold = applyTextFormat(both.text, both.selectionStart, both.selectionEnd, "bold", whatsapp);
  eq(semBold.text, "_um_\n_dois_", "toggle de negrito em várias linhas");
  const back = applyTextFormat(semBold.text, semBold.selectionStart, semBold.selectionEnd, "italic", whatsapp);
  eq(back.text, "um\ndois", "toggle de itálico em várias linhas");
}
{
  // Formatos não declarados ou formatos iguais com marcadores diferentes.
  const base = "texto";
  eq(applyTextFormat(base, 0, 5, "quote", signal), { text: base, selectionStart: 0, selectionEnd: 5 }, "formato ausente no manifesto é no-op");
  eq(applyTextFormat(base, 0, 0, "bold", whatsapp), { text: base, selectionStart: 0, selectionEnd: 0 }, "seleção vazia é no-op");
  eq(applyTextFormat("   ", 0, 3, "bold", whatsapp).text, "   ", "seleção só com espaços é no-op");
  const code = apply("use x", "x", "code", whatsapp);
  eq(code.text, "use ```x```", "código WhatsApp com três crases");
  eq(segmentsOf(code.text, whatsapp).at(-1).formats, ["code"], "código reconhecido");
}
{
  // Seleção parcial dentro de um span formatado: o toggle remove o span inteiro.
  const partial = applyTextFormat("*mundo*", 2, 4, "bold", whatsapp);
  eq(partial.text, "mundo", "toggle com seleção parcial remove o span formatado");
  eq(partial.text.slice(partial.selectionStart, partial.selectionEnd), "mundo", "seleção expande para o conteúdo do span");
  const add = applyTextFormat("um texto grande", 3, 8, "bold", whatsapp);
  eq(add.text, "um *texto* grande", "seleção parcial em texto simples envolve só a seleção");
}
{
  // Regras gerais (marcadores distintos) também fazem toggle e combinam.
  const html = {
    bold: { type: "wrap", start: "<b>", end: "</b>" },
    italic: { type: "wrap", start: "<i>", end: "</i>" },
  };
  const r = apply("olá mundo", "mundo", "bold", html);
  eq(r.text, "olá <b>mundo</b>", "aplicar marcador geral");
  const r2 = applyTextFormat(r.text, r.selectionStart, r.selectionEnd, "italic", html);
  eq(r2.text, "olá <b><i>mundo</i></b>", "aninhar marcadores gerais");
  eq(visible(r2.text, html), "olá mundo", "texto visível de marcadores gerais");
  eq(getActiveTextFormats(r2.text, r2.selectionStart, r2.selectionEnd, html), ["bold", "italic"], "ambos ativos com marcadores gerais");
  const r3 = applyTextFormat(r2.text, r2.selectionStart, r2.selectionEnd, "bold", html);
  eq(r3.text, "olá <i>mundo</i>", "toggle de marcador geral externo");
}

console.log(`\n${n} asserções OK`);
