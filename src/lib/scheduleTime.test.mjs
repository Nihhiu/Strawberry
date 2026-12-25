// Testes das regras puras de agendamento (sem DOM/browser).
// Corre com: node src/lib/scheduleTime.test.mjs   (Node >= 23 corre o .ts direto)
import assert from "node:assert/strict";
import {
  SCHEDULE_GRACE_MS,
  formatScheduleAbsolute,
  formatScheduleCompact,
  formatScheduleLabel,
  formatScheduleRelative,
  isScheduleOverdue,
  isWithinScheduleGrace,
  parseClockInput,
  parseScheduleInput,
  quickSchedulePresets,
} from "./scheduleTime.ts";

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
function local(y, m, d, h = 0, min = 0) {
  return new Date(y, m - 1, d, h, min, 0, 0).getTime();
}
/** Atalho: parse e devolve o timestamp resolvido (ou o reason em erro). */
function parse(input, nowMs) {
  const result = parseScheduleInput(input, nowMs);
  return result.ok ? result.at : `error:${result.reason}`;
}

// Sexta-feira, 25 de dezembro de 2026, 10:00 (hora local).
const NOW = local(2026, 12, 25, 10, 0);

// --- Relativos ---------------------------------------------------------------
eq(parse("em 30 min", NOW), local(2026, 12, 25, 10, 30), "em 30 min");
eq(parse("daqui a 2 horas", NOW), local(2026, 12, 25, 12, 0), "daqui a 2 horas");
eq(parse("em 2h", NOW), local(2026, 12, 25, 12, 0), "em 2h");
eq(parse("em meia hora", NOW), local(2026, 12, 25, 10, 30), "em meia hora");
eq(parse("in half an hour", NOW), local(2026, 12, 25, 10, 30), "in half an hour");
eq(parse("em 2 dias", NOW), local(2026, 12, 27, 10, 0), "em 2 dias preserva a hora");
eq(parse("em 2 dias às 9h", NOW), local(2026, 12, 27, 9, 0), "em 2 dias às 9h");
eq(parse("em 1 semana", NOW), local(2027, 1, 1, 10, 0), "em 1 semana");
eq(parse("em 2 horas", NOW + 30_000), local(2026, 12, 25, 12, 0), "relativo arredonda segundos");
eq(parse("em 0 min", NOW), "error:invalid", "em 0 min é inválido");

// --- Dias e horas ------------------------------------------------------------
eq(parse("amanhã às 9h", NOW), local(2026, 12, 26, 9, 0), "amanhã às 9h");
eq(parse("amanha 9:30", NOW), local(2026, 12, 26, 9, 30), "amanha 9:30");
eq(parse("amanhã", NOW), local(2026, 12, 26, 9, 0), "data sem hora → 09:00");
eq(parse("hoje às 18h", NOW), local(2026, 12, 25, 18, 0), "hoje às 18h");
eq(parse("hoje às 9h", NOW), "error:past", "hoje às 9h já passou");
eq(parse("hoje à noite", NOW), local(2026, 12, 25, 20, 0), "hoje à noite → 20:00");
eq(parse("amanhã à tarde", NOW), local(2026, 12, 26, 14, 0), "amanhã à tarde → 14:00");
eq(parse("depois de amanhã", NOW), local(2026, 12, 27, 9, 0), "depois de amanhã");
eq(parse("18:30", NOW), local(2026, 12, 25, 18, 30), "hora sem data → hoje se futuro");
eq(parse("09:00", NOW), local(2026, 12, 26, 9, 0), "hora sem data → amanhã se já passou");
eq(parse("meio-dia", NOW), local(2026, 12, 25, 12, 0), "meio-dia");
eq(parse("9am", NOW), local(2026, 12, 26, 9, 0), "9am");
eq(parse("9:30pm", NOW), local(2026, 12, 25, 21, 30), "9:30pm");
eq(parse("18h", NOW), local(2026, 12, 25, 18, 0), "18h");
eq(parse("às 18", NOW), local(2026, 12, 25, 18, 0), "às 18");
eq(parse("25:00", NOW), "error:invalid", "25:00 é inválido");
eq(parse("13pm", NOW), "error:invalid", "13pm é inválido");

// --- Dias da semana ----------------------------------------------------------
eq(parse("sexta 18:00", NOW), local(2026, 12, 25, 18, 0), "sexta 18:00 ainda é hoje");
eq(parse("sexta", NOW), local(2027, 1, 1, 9, 0), "sexta sem hora (09:00 já passou) → próxima sexta");
eq(parse("próxima segunda 09:00", NOW), local(2026, 12, 28, 9, 0), "próxima segunda 09:00");
eq(parse("segunda-feira 14:00", NOW), local(2026, 12, 28, 14, 0), "segunda-feira 14:00");
eq(parse("next monday 9am", NOW), local(2026, 12, 28, 9, 0), "next monday 9am");

// --- Datas -------------------------------------------------------------------
eq(parse("25/12 09:00", NOW), local(2027, 12, 25, 9, 0), "25/12 já passou → próximo ano");
eq(parse("25/12 09:00", local(2026, 12, 25, 8, 0)), local(2026, 12, 25, 9, 0), "25/12 ainda é hoje");
eq(parse("26/12 09:00", NOW), local(2026, 12, 26, 9, 0), "26/12 09:00");
eq(parse("25/12/2027 10:30", NOW), local(2027, 12, 25, 10, 30), "data com ano explícito");
eq(parse("25 dez", NOW), local(2027, 12, 25, 9, 0), "25 dez");
eq(parse("25 de dezembro de 2027", NOW), local(2027, 12, 25, 9, 0), "25 de dezembro de 2027");
eq(parse("Dec 25 2027", NOW), local(2027, 12, 25, 9, 0), "Dec 25 2027");
eq(parse("dia 5 às 9h", NOW), local(2027, 1, 5, 9, 0), "dia 5 às 9h → mês seguinte");
eq(parse("dia 31", NOW), local(2026, 12, 31, 9, 0), "dia 31 → ainda este mês");
eq(parse("dia 1", NOW), local(2027, 1, 1, 9, 0), "dia 1 → mês seguinte");
eq(parse("31/02 09:00", NOW), "error:invalid", "31/02 é inválido");
eq(parse("29/02", NOW), local(2028, 2, 29, 9, 0), "29/02 → próximo ano bissexto");
eq(parse("25/12/2020 09:00", NOW), "error:past", "data explícita no passado");
eq(parse("", NOW), "error:empty", "vazio");
eq(parse("qualquer coisa", NOW), "error:invalid", "texto sem data");

// --- parseClockInput ---------------------------------------------------------
eq(parseClockInput("09:30"), { h: 9, m: 30 }, "parseClockInput 09:30");
eq(parseClockInput("9:30"), { h: 9, m: 30 }, "parseClockInput 9:30");
eq(parseClockInput("18h"), null, "parseClockInput exige minutos HH:MM");
eq(parseClockInput("24:00"), null, "parseClockInput rejeita 24:00");

// --- Presets -----------------------------------------------------------------
{
  const presets = quickSchedulePresets(NOW);
  eq(
    presets.map((p) => [p.id, p.at]),
    [
      ["in1h", local(2026, 12, 25, 11, 0)],
      ["todayEvening", local(2026, 12, 25, 20, 0)],
      ["tomorrowMorning", local(2026, 12, 26, 9, 0)],
      ["mondayMorning", local(2026, 12, 28, 9, 0)],
    ],
    "presets de sexta às 10:00",
  );
  const late = quickSchedulePresets(local(2026, 12, 25, 21, 0));
  ok(!late.some((p) => p.id === "todayEvening"), "sem preset 'Hoje 20:00' depois das 20h");
  const mondayEarly = quickSchedulePresets(local(2026, 12, 28, 8, 10));
  ok(
    mondayEarly.some((p) => p.id === "mondayMorning" && p.at === local(2026, 12, 28, 9, 0)),
    "segunda às 08:10 → segunda é hoje",
  );
  const mondayDedup = quickSchedulePresets(local(2026, 12, 28, 8, 0));
  ok(
    mondayDedup.filter((p) => p.at === local(2026, 12, 28, 9, 0)).length === 1,
    "presets nunca repetem a mesma hora",
  );
  const mondayLate = quickSchedulePresets(local(2026, 12, 28, 10, 0));
  ok(
    mondayLate.some((p) => p.id === "mondayMorning" && p.at === local(2027, 1, 4, 9, 0)),
    "segunda às 10:00 → segunda seguinte",
  );
  const in1hRounded = quickSchedulePresets(local(2026, 12, 25, 10, 2));
  eq(in1hRounded[0].at, local(2026, 12, 25, 11, 5), "em 1 hora arredonda aos 5 min");
}

// --- Tolerância --------------------------------------------------------------
ok(isWithinScheduleGrace(NOW, NOW + SCHEDULE_GRACE_MS), "exatamente 60 min ainda dentro");
ok(!isWithinScheduleGrace(NOW, NOW + SCHEDULE_GRACE_MS + 1), "60 min + 1 ms já atrasado");
ok(isScheduleOverdue(NOW, NOW + SCHEDULE_GRACE_MS + 1), "isScheduleOverdue");
ok(!isScheduleOverdue(NOW, NOW + SCHEDULE_GRACE_MS), "no limite ainda não é overdue");
ok(!isWithinScheduleGrace(NOW + 1000, NOW), "antes da hora não é due");

// --- Formatação --------------------------------------------------------------
ok(
  formatScheduleLabel(local(2026, 12, 25, 17, 30), NOW, "pt").includes("17:30"),
  "label de hoje contém a hora",
);
ok(
  /^(Hoje|Today)/.test(formatScheduleLabel(local(2026, 12, 25, 17, 30), NOW, "pt")),
  "label de hoje começa por Hoje",
);
ok(
  /^(Hoje|Today)/.test(formatScheduleLabel(local(2026, 12, 25, 17, 30), NOW, "en")),
  "label de hoje começa por Today (en)",
);
ok(
  formatScheduleLabel(local(2026, 12, 26, 9, 0), NOW, "pt").startsWith("Amanhã"),
  "label de amanhã",
);
ok(
  formatScheduleAbsolute(local(2026, 12, 26, 9, 0), NOW, "pt").includes("09:00"),
  "absoluto contém a hora",
);
ok(
  formatScheduleAbsolute(local(2027, 1, 5, 9, 0), NOW, "pt").includes("2027"),
  "absoluto inclui o ano quando é outro",
);
ok(
  formatScheduleRelative(local(2026, 12, 26, 9, 0), NOW, "pt").length > 0,
  "relativo não é vazio",
);
eq(
  formatScheduleCompact(local(2026, 12, 25, 17, 30), NOW, "pt"),
  "17:30",
  "compact de hoje é a hora",
);
ok(
  formatScheduleCompact(local(2026, 12, 26, 9, 0), NOW, "pt").startsWith("Amanhã"),
  "compact de amanhã",
);
ok(
  formatScheduleCompact(local(2026, 12, 28, 9, 0), NOW, "pt").toLowerCase().startsWith("seg"),
  "compact de segunda é o dia da semana",
);

console.log(`\n${n} testes passaram.`);
