import type { Language } from "./profile";

/**
 * Regras puras de agendamento: interpretar a data/hora escrita pelo
 * utilizador (PT-PT e EN), formatar etiquetas localizadas e calcular as
 * sugestões rápidas. Sem React, sem store — testável em Node.
 */

export const SCHEDULE_GRACE_MS = 60 * 60 * 1000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type ScheduleParseError = "empty" | "invalid" | "past";

export type ParseScheduleResult =
  | { ok: true; at: number }
  | { ok: false; reason: ScheduleParseError };

export interface Clock {
  h: number;
  m: number;
}

const LOCALES: Record<Language, string> = { pt: "pt-PT", en: "en-GB" };

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function localDate(y: number, m: number, d: number, h = 0, min = 0): number {
  return new Date(y, m, d, h, min, 0, 0).getTime();
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0, 12).getDate();
}

function validClock(h: number, m: number): boolean {
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

function cut(text: string, match: RegExpExecArray): string {
  return `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
}

function calendarDayDiff(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ua - ub) / DAY);
}

/* -------------------------------------------------------------------------- */
/* Relativos (em 30 min, daqui a 2 horas, in half an hour…)                     */
/* -------------------------------------------------------------------------- */

const RELATIVE_RE =
  /\b(?:em|daqui a|dentro de|in)\s+(?:(meia hora|half an hour)|(\d+|um|uma|one|an?)\s*(minutos?|minutes?|mins?|min|m|horas?|hours?|hrs?|h|dias?|days?|d|semanas?|weeks?|w))\b/;

type RelativeUnit = "minute" | "hour" | "day" | "week";

function classifyUnit(unit: string): RelativeUnit | null {
  if (/^(m($|in)|minuto|minute)/.test(unit)) return "minute";
  if (/^(h($|r)|hora|hour)/.test(unit)) return "hour";
  if (/^(d($|ia)|day)/.test(unit)) return "day";
  if (/^(s($|emana)|w($|eek))/.test(unit)) return "week";
  return null;
}

function parseRelative(text: string, nowMs: number): ParseScheduleResult | null {
  const match = RELATIVE_RE.exec(text);
  if (!match) return null;
  const now = new Date(nowMs);

  let unit: RelativeUnit;
  let quantity: number;
  if (match[1]) {
    // "meia hora" / "half an hour"
    unit = "hour";
    quantity = 0.5;
  } else {
    const rawQty = match[2];
    quantity = /^\d+$/.test(rawQty) ? Number(rawQty) : 1;
    const classified = classifyUnit(match[3]);
    if (!classified) return { ok: false, reason: "invalid" };
    unit = classified;
  }
  if (!(quantity > 0)) return { ok: false, reason: "invalid" };

  if (unit === "minute" || unit === "hour") {
    const delta = Math.round(quantity * (unit === "minute" ? MINUTE : HOUR));
    const base = Math.floor(nowMs / MINUTE) * MINUTE;
    const at = base + delta;
    return at > nowMs ? { ok: true, at } : { ok: false, reason: "invalid" };
  }

  // Dias/semanas: preserva a hora atual, ou usa a hora explícita no texto.
  const rest = cut(text, match);
  const time = extractTime(rest);
  if (time.invalid) return { ok: false, reason: "invalid" };
  const clock = time.clock ?? { h: now.getHours(), m: now.getMinutes() };
  const totalDays = unit === "day" ? quantity : quantity * 7;
  const at = localDate(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + totalDays,
    clock.h,
    clock.m,
  );
  return at > nowMs ? { ok: true, at } : { ok: false, reason: "invalid" };
}

/* -------------------------------------------------------------------------- */
/* Relógio                                                                     */
/* -------------------------------------------------------------------------- */

export function parseClockInput(value: string): Clock | null {
  const match = /^(\d{1,2})(?::|h)\s*(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return validClock(h, m) ? { h, m } : null;
}

function extractTime(text: string): { clock: Clock | null; invalid: boolean } {
  // 1) am/pm — antes do padrão HH:MM para "9:30pm" não perder o meridiano.
  const ampm = /\b(\d{1,2})(?:\s*[:h]\s*(\d{2}))?\s*(am|pm)\b/.exec(text);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = ampm[2] ? Number(ampm[2]) : 0;
    if (h < 1 || h > 12 || m < 0 || m > 59) return { clock: null, invalid: true };
    h %= 12;
    if (ampm[3] === "pm") h += 12;
    return { clock: { h, m }, invalid: false };
  }

  // 2) meio-dia / meia-noite
  for (const [re, clock] of [
    [/\b(?:meio-dia|meiodia|midday|noon)\b/, { h: 12, m: 0 }],
    [/\b(?:meia-noite|meianoite|midnight)\b/, { h: 0, m: 0 }],
  ] as const) {
    if (re.test(text)) return { clock, invalid: false };
  }

  // 3) 18:30 / 18h30
  const colon = /\b(\d{1,2})\s*[:h]\s*(\d{2})\b/.exec(text);
  if (colon) {
    const h = Number(colon[1]);
    const m = Number(colon[2]);
    return validClock(h, m)
      ? { clock: { h, m }, invalid: false }
      : { clock: null, invalid: true };
  }

  // 4) 18h / 18 h
  const hourSuffix = /\b(\d{1,2})\s*h\b/.exec(text);
  if (hourSuffix) {
    const h = Number(hourSuffix[1]);
    return validClock(h, 0)
      ? { clock: { h, m: 0 }, invalid: false }
      : { clock: null, invalid: true };
  }

  // 5) às 9 / at 9
  const preposition = /\b(?:as|a|at)\s+(\d{1,2})\b/.exec(text);
  if (preposition) {
    const h = Number(preposition[1]);
    return validClock(h, 0)
      ? { clock: { h, m: 0 }, invalid: false }
      : { clock: null, invalid: true };
  }

  // 6) partes do dia
  for (const [re, clock] of [
    [/\b(?:a noite|de noite|esta noite|tonight|this evening)\b/, { h: 20, m: 0 }],
    [/\b(?:a tarde|de tarde|esta tarde|this afternoon)\b/, { h: 14, m: 0 }],
    [/\b(?:de manha|esta manha|this morning)\b/, { h: 9, m: 0 }],
  ] as const) {
    if (re.test(text)) return { clock, invalid: false };
  }

  return { clock: null, invalid: false };
}

/* -------------------------------------------------------------------------- */
/* Datas                                                                       */
/* -------------------------------------------------------------------------- */

const MONTH_WORD =
  "(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|january|february|march|april|may|june|july|august|september|october|november|december|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|feb|apr|sept|sep|oct|dec)";

const DAY_MONTH_RE = new RegExp(
  `\\b(\\d{1,2})(?:\\s+de)?\\s+(${MONTH_WORD})(?:\\s+(?:de\\s+)?(\\d{2,4}))?\\b`,
);
const MONTH_DAY_RE = new RegExp(
  `\\b(${MONTH_WORD})\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?\\b`,
);

const WEEKDAY_RE =
  /\b(domingo|segunda(?:[ -]feira)?|terca(?:[ -]feira)?|quarta(?:[ -]feira)?|quinta(?:[ -]feira)?|sexta(?:[ -]feira)?|sabado|sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:r|rs)?|fri|sat|seg|ter|qua|qui|sex|sab|dom)\b/;

function monthFromWord(word: string): number | null {
  const w = normalize(word);
  if (w.startsWith("jan")) return 0;
  if (w.startsWith("fev") || w.startsWith("feb")) return 1;
  if (w.startsWith("mar")) return 2;
  if (w.startsWith("abr") || w.startsWith("apr")) return 3;
  if (w.startsWith("mai") || w.startsWith("may")) return 4;
  if (w.startsWith("jun")) return 5;
  if (w.startsWith("jul")) return 6;
  if (w.startsWith("ago") || w.startsWith("aug")) return 7;
  if (w.startsWith("set") || w.startsWith("sep")) return 8;
  if (w.startsWith("out") || w.startsWith("oct")) return 9;
  if (w.startsWith("nov")) return 10;
  if (w.startsWith("dez") || w.startsWith("dec")) return 11;
  return null;
}

function weekdayFromWord(word: string): number | null {
  const w = normalize(word);
  if (w.startsWith("dom") || w.startsWith("sun")) return 0;
  if (w.startsWith("seg") || w.startsWith("mon")) return 1;
  if (w.startsWith("ter") || w.startsWith("tue")) return 2;
  if (w.startsWith("qua") || w.startsWith("wed")) return 3;
  if (w.startsWith("qui") || w.startsWith("thu")) return 4;
  if (w.startsWith("sex") || w.startsWith("fri")) return 5;
  if (w.startsWith("sab") || w.startsWith("sat")) return 6;
  return null;
}

function normalizeYear(raw: string): number {
  const n = Number(raw);
  return n < 100 ? 2000 + n : n;
}

/** Dia válido no mês, aceitando 29/02 (o ano é resolvido depois). */
function validDayMonth(day: number, monthZeroBased: number): boolean {
  if (monthZeroBased < 0 || monthZeroBased > 11 || day < 1) return false;
  const max = monthZeroBased === 1 ? 29 : daysInMonth(2024, monthZeroBased);
  return day <= max;
}

type DateSpec =
  | { type: "offset"; days: number }
  | { type: "weekday"; weekday: number }
  | { type: "dayOfMonth"; day: number }
  | { type: "explicit"; day: number; month: number; year?: number };

function extractDate(text: string): { spec: DateSpec | null; rest: string; invalid: boolean } {
  let match = /\b(?:depois de amanha|day after tomorrow)\b/.exec(text);
  if (match) return { spec: { type: "offset", days: 2 }, rest: cut(text, match), invalid: false };

  match = /\b(?:hoje|today)\b/.exec(text);
  if (match) return { spec: { type: "offset", days: 0 }, rest: cut(text, match), invalid: false };

  match = /\b(?:amanha|tomorrow)\b/.exec(text);
  if (match) return { spec: { type: "offset", days: 1 }, rest: cut(text, match), invalid: false };

  match = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(text);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]) - 1;
    const rest = cut(text, match);
    if (!validDayMonth(day, month)) return { spec: null, rest, invalid: true };
    const year = match[3] ? normalizeYear(match[3]) : undefined;
    return { spec: { type: "explicit", day, month, year }, rest, invalid: false };
  }

  match = DAY_MONTH_RE.exec(text);
  if (match) {
    const rest = cut(text, match);
    const day = Number(match[1]);
    const month = monthFromWord(match[2]);
    if (month == null || !validDayMonth(day, month)) return { spec: null, rest, invalid: true };
    const year = match[3] ? normalizeYear(match[3]) : undefined;
    return { spec: { type: "explicit", day, month, year }, rest, invalid: false };
  }

  match = MONTH_DAY_RE.exec(text);
  if (match) {
    const rest = cut(text, match);
    const month = monthFromWord(match[1]);
    const day = Number(match[2]);
    if (month == null || !validDayMonth(day, month)) return { spec: null, rest, invalid: true };
    const year = match[3] ? normalizeYear(match[3]) : undefined;
    return { spec: { type: "explicit", day, month, year }, rest, invalid: false };
  }

  match = /\bdia\s+(\d{1,2})\b/.exec(text);
  if (match) {
    const day = Number(match[1]);
    const rest = cut(text, match);
    if (day < 1 || day > 31) return { spec: null, rest, invalid: true };
    return { spec: { type: "dayOfMonth", day }, rest, invalid: false };
  }

  match = WEEKDAY_RE.exec(text);
  if (match) {
    const weekday = weekdayFromWord(match[1]);
    const rest = cut(text, match);
    if (weekday == null) return { spec: null, rest, invalid: true };
    return { spec: { type: "weekday", weekday }, rest, invalid: false };
  }

  return { spec: null, rest: text, invalid: false };
}

/* -------------------------------------------------------------------------- */
/* Parser principal                                                            */
/* -------------------------------------------------------------------------- */

export function parseScheduleInput(
  input: string,
  nowMs: number = Date.now(),
): ParseScheduleResult {
  const text = normalize(input);
  if (!text) return { ok: false, reason: "empty" };

  const now = new Date(nowMs);

  const relative = parseRelative(text, nowMs);
  if (relative) return relative;

  const date = extractDate(text);
  if (date.invalid) return { ok: false, reason: "invalid" };
  const time = extractTime(date.rest);
  if (time.invalid) return { ok: false, reason: "invalid" };
  const clock = time.clock;

  if (!date.spec && !clock) return { ok: false, reason: "invalid" };

  if (!date.spec && clock) {
    let at = localDate(now.getFullYear(), now.getMonth(), now.getDate(), clock.h, clock.m);
    if (at <= nowMs) {
      at = localDate(now.getFullYear(), now.getMonth(), now.getDate() + 1, clock.h, clock.m);
    }
    return { ok: true, at };
  }

  const h = clock?.h ?? 9;
  const m = clock?.m ?? 0;
  const spec = date.spec!;

  if (spec.type === "offset") {
    const at = localDate(now.getFullYear(), now.getMonth(), now.getDate() + spec.days, h, m);
    return at > nowMs ? { ok: true, at } : { ok: false, reason: "past" };
  }

  if (spec.type === "weekday") {
    const delta = (spec.weekday - now.getDay() + 7) % 7;
    let at = localDate(now.getFullYear(), now.getMonth(), now.getDate() + delta, h, m);
    if (at <= nowMs) {
      at = localDate(now.getFullYear(), now.getMonth(), now.getDate() + delta + 7, h, m);
    }
    return { ok: true, at };
  }

  if (spec.type === "dayOfMonth") {
    for (let offset = 0; offset < 24; offset += 1) {
      const probe = new Date(now.getFullYear(), now.getMonth() + offset, 1, 12);
      const y = probe.getFullYear();
      const month = probe.getMonth();
      if (spec.day > daysInMonth(y, month)) continue;
      const at = localDate(y, month, spec.day, h, m);
      if (at > nowMs) return { ok: true, at };
    }
    return { ok: false, reason: "invalid" };
  }

  // Data explícita (dia/mês, eventualmente com ano).
  if (spec.year != null) {
    if (spec.day > daysInMonth(spec.year, spec.month)) return { ok: false, reason: "invalid" };
    const candidate = new Date(spec.year, spec.month, spec.day, h, m, 0, 0);
    if (
      candidate.getFullYear() !== spec.year ||
      candidate.getMonth() !== spec.month ||
      candidate.getDate() !== spec.day ||
      candidate.getHours() !== h ||
      candidate.getMinutes() !== m
    ) {
      return { ok: false, reason: "invalid" };
    }
    return candidate.getTime() > nowMs
      ? { ok: true, at: candidate.getTime() }
      : { ok: false, reason: "past" };
  }

  // Sem ano: este ano se ainda der, senão o próximo ano válido (ex.: 29/02).
  for (let add = 0; add <= 8; add += 1) {
    const year = now.getFullYear() + add;
    if (spec.day > daysInMonth(year, spec.month)) continue;
    const candidate = new Date(year, spec.month, spec.day, h, m, 0, 0);
    if (
      candidate.getFullYear() !== year ||
      candidate.getMonth() !== spec.month ||
      candidate.getDate() !== spec.day ||
      candidate.getHours() !== h ||
      candidate.getMinutes() !== m
    ) {
      continue;
    }
    if (candidate.getTime() > nowMs) return { ok: true, at: candidate.getTime() };
  }
  return { ok: false, reason: "invalid" };
}

/* -------------------------------------------------------------------------- */
/* Formatação localizada                                                       */
/* -------------------------------------------------------------------------- */

function localeFor(language: Language): string {
  return LOCALES[language];
}

function intlParts(
  date: Date,
  language: Language,
  options: Intl.DateTimeFormatOptions,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat(localeFor(language), options).formatToParts(date)) {
    if (part.type !== "literal") out[part.type] = part.value;
  }
  return out;
}

function cleanWord(value: string | undefined): string {
  return (value ?? "").replace(/\./g, "").trim();
}

function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function formatClock(date: Date, language: Language): string {
  const parts = intlParts(date, language, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `${(parts.hour ?? "").padStart(2, "0")}:${(parts.minute ?? "").padStart(2, "0")}`;
}

function weekdayShort(date: Date, language: Language): string {
  return cleanWord(intlParts(date, language, { weekday: "short" }).weekday);
}

function monthShort(date: Date, language: Language): string {
  return cleanWord(intlParts(date, language, { month: "short" }).month);
}

function relativeFormatter(language: Language): Intl.RelativeTimeFormat {
  return new Intl.RelativeTimeFormat(localeFor(language), { numeric: "auto" });
}

/** "sex, 26 dez · 09:00" (com ano quando não é o ano corrente). */
export function formatScheduleAbsolute(
  at: number,
  nowMs: number,
  language: Language,
): string {
  const date = new Date(at);
  const now = new Date(nowMs);
  const sameYear = date.getFullYear() === now.getFullYear();
  const weekday = weekdayShort(date, language);
  const month = monthShort(date, language);
  const year = sameYear ? "" : ` ${date.getFullYear()}`;
  return `${weekday}, ${date.getDate()} ${month}${year} · ${formatClock(date, language)}`;
}

/** "amanhã" / "daqui a 2 horas" / "em 3 dias" (Intl, com idioma). */
export function formatScheduleRelative(
  at: number,
  nowMs: number,
  language: Language,
): string {
  const diff = at - nowMs;
  const abs = Math.abs(diff);
  const rtf = relativeFormatter(language);
  if (abs < MINUTE) return rtf.format(diff >= 0 ? 1 : -1, "minute");
  if (abs < HOUR) return rtf.format(Math.round(diff / MINUTE), "minute");
  if (abs < DAY) return rtf.format(Math.round(diff / HOUR), "hour");
  return rtf.format(Math.round(diff / DAY), "day");
}

/**
 * Etiqueta compacta para a strip/sidebar: "Hoje, 17:30", "Amanhã, 09:00",
 * "Sex, 18:00", "26 dez, 09:00".
 */
export function formatScheduleLabel(
  at: number,
  nowMs: number,
  language: Language,
): string {
  const date = new Date(at);
  const now = new Date(nowMs);
  const dayDiff = calendarDayDiff(date, now);
  const time = formatClock(date, language);
  if (dayDiff >= -1 && dayDiff <= 1) {
    const word = capitalize(relativeFormatter(language).format(dayDiff, "day"));
    return `${word}, ${time}`;
  }
  if (dayDiff >= 2 && dayDiff <= 6) {
    return `${capitalize(weekdayShort(date, language))}, ${time}`;
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  const month = monthShort(date, language);
  return `${date.getDate()} ${month}${sameYear ? "" : ` ${date.getFullYear()}`}, ${time}`;
}

/** Ainda mais curta para a linha da sidebar: "17:30", "Amanhã", "Sex", "26 dez". */
export function formatScheduleCompact(
  at: number,
  nowMs: number,
  language: Language,
): string {
  const date = new Date(at);
  const now = new Date(nowMs);
  const dayDiff = calendarDayDiff(date, now);
  if (dayDiff === 0) return formatClock(date, language);
  const rtf = relativeFormatter(language);
  if (dayDiff === 1 || dayDiff === -1) return capitalize(rtf.format(dayDiff, "day"));
  if (dayDiff >= 2 && dayDiff <= 6) return capitalize(weekdayShort(date, language));
  const sameYear = date.getFullYear() === now.getFullYear();
  const month = monthShort(date, language);
  return `${date.getDate()} ${month}${sameYear ? "" : ` ${date.getFullYear()}`}`;
}

/* -------------------------------------------------------------------------- */
/* Sugestões rápidas & tolerância                                              */
/* -------------------------------------------------------------------------- */

export type SchedulePresetId =
  | "in1h"
  | "todayEvening"
  | "tomorrowMorning"
  | "mondayMorning";

export interface SchedulePreset {
  id: SchedulePresetId;
  at: number;
}

const PRESET_STEP_MS = 5 * MINUTE;

/** Presets contextuais: nunca devolvem horas no passado. */
export function quickSchedulePresets(nowMs: number = Date.now()): SchedulePreset[] {
  const now = new Date(nowMs);
  const presets: SchedulePreset[] = [];

  const in1h = Math.ceil((nowMs + HOUR) / PRESET_STEP_MS) * PRESET_STEP_MS;
  presets.push({ id: "in1h", at: in1h });

  const evening = localDate(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0);
  if (evening > nowMs) presets.push({ id: "todayEvening", at: evening });

  const tomorrow = localDate(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0);
  if (!presets.some((p) => p.at === tomorrow)) {
    presets.push({ id: "tomorrowMorning", at: tomorrow });
  }

  const delta = (1 - now.getDay() + 7) % 7;
  let monday = localDate(now.getFullYear(), now.getMonth(), now.getDate() + delta, 9, 0);
  if (monday <= nowMs) {
    monday = localDate(now.getFullYear(), now.getMonth(), now.getDate() + delta + 7, 9, 0);
  }
  if (!presets.some((p) => p.at === monday)) {
    presets.push({ id: "mondayMorning", at: monday });
  }

  return presets;
}

/** Agendamento atrasado além da janela de tolerância (fica à espera do utilizador). */
export function isScheduleOverdue(at: number, nowMs: number): boolean {
  return nowMs - at > SCHEDULE_GRACE_MS;
}

/** Dentro da janela [sendAt, sendAt + 60 min]: pode ser enviado automaticamente. */
export function isWithinScheduleGrace(at: number, nowMs: number): boolean {
  return at <= nowMs && nowMs - at <= SCHEDULE_GRACE_MS;
}
