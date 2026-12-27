import type { Message } from "./providers/types";

/** A partir deste intervalo, mensagens da mesma pessoa já não são agrupadas. */
export const MESSAGE_GROUP_GAP_MS = 5 * 60 * 1000;

/** Hora epoch-ms conhecida localmente para a mensagem (enviada ou recebida). */
export function messageTimestamp(message: Message | undefined): number | undefined {
  const at = message?.sentAt ?? message?.ts;
  return typeof at === "number" && Number.isFinite(at) && at > 0 ? at : undefined;
}

/** Regras puras de agrupamento visual: mesma pessoa, sem apagadas e sem
 *  intervalo longo entre mensagens (≥ 5 min separa o grupo). */
export function messagesGrouped(prev: Message | undefined, message: Message): boolean {
  if (!prev || prev.deleted || message.deleted) return false;
  if (prev.side !== message.side || prev.authorName !== message.authorName) return false;
  // Grupos: dois membros com o mesmo nome de exibição não são a mesma pessoa.
  if (prev.authorId && message.authorId && prev.authorId !== message.authorId) return false;
  const prevAt = messageTimestamp(prev);
  const at = messageTimestamp(message);
  // Sem relógio local fiável (mensagens antigas da bridge), mantém o
  // agrupamento por autor para não partir grupos sem evidência temporal.
  if (prevAt === undefined || at === undefined) return true;
  const gap = at - prevAt;
  return gap >= 0 && gap <= MESSAGE_GROUP_GAP_MS;
}

/** Intervalo que justifica um separador de tempo entre duas mensagens. */
export function messageGapMs(prev: Message | undefined, message: Message): number | undefined {
  const prevAt = messageTimestamp(prev);
  const at = messageTimestamp(message);
  if (prevAt === undefined || at === undefined) return undefined;
  const gap = at - prevAt;
  return gap > MESSAGE_GROUP_GAP_MS ? gap : undefined;
}

function localeFor(language: string) {
  return language === "pt" ? "pt-PT" : "en-GB";
}

/** Data + hora completa para o painel de detalhes. */
export function formatMessageTimestamp(at: number | undefined, language: string): string | null {
  if (at === undefined) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(localeFor(language), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/** Data numérica + hora ("19/12/2026 23:22"), para o cabeçalho estilo Discord. */
export function formatMessageDateTime(at: number | undefined, language: string): string | null {
  if (at === undefined) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(localeFor(language), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(", ", " ");
}

/** Só horas:minutos, para separadores de tempo e listas de eventos. */
export function formatMessageClock(at: number | undefined, language: string): string | null {
  if (at === undefined) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(localeFor(language), {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
