import type { Message } from "./providers/types";

/**
 * Regras puras de leitura LOCAL. Nunca consultam o servidor nem enviam recibos:
 * a privacidade de não mostrar leitura à outra pessoa fica inteiramente a cargo
 * de `sendReadReceipt` (store.ts), que é a única porta de saída.
 */

export interface LocalReadState {
  readMessageIds?: Record<string, string[]>;
  readCutoffs?: Record<string, number>;
  messages?: Record<string, Message[]>;
}

/** Uma mensagem com `ts` anterior/igual ao cutoff local já foi lida aqui. */
export function isCoveredByReadCutoff(
  cutoff: number | undefined,
  message: Message | undefined,
): boolean {
  return (
    typeof cutoff === "number" &&
    Number.isFinite(cutoff) &&
    typeof message?.ts === "number" &&
    Number.isFinite(message.ts) &&
    message.ts <= cutoff
  );
}

/** Maior timestamp numérico numa lista de mensagens (0 se nenhum). */
export function maxMessageTs(
  list: Message[] | undefined,
  predicate?: (m: Message) => boolean,
): number {
  let max = 0;
  for (const m of list ?? []) {
    if (predicate && !predicate(m)) continue;
    if (typeof m.ts === "number" && Number.isFinite(m.ts) && m.ts > max) max = m.ts;
  }
  return max;
}

/** Só avança o cutoff (nunca recua); devolve a mesma referência se inalterado. */
export function bumpReadCutoff(
  cutoffs: Record<string, number> | undefined,
  conversationId: string,
  value: number,
): Record<string, number> {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return cutoffs ?? {};
  const prev = cutoffs?.[conversationId];
  if (typeof prev === "number" && prev >= value) return cutoffs ?? {};
  return { ...(cutoffs ?? {}), [conversationId]: value };
}

export function sameNumberRecord(
  a: Record<string, number> | undefined,
  b: Record<string, number>,
): boolean {
  const left = a ?? {};
  const aKeys = Object.keys(left);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return bKeys.every((key) => left[key] === b[key]);
}

/**
 * Leitura LOCAL de uma mensagem recebida: id já visto, cutoff temporal ou uma
 * resposta nossa posterior na mesma conversa. Não consulta o servidor (que
 * fica desatualizado quando os recibos estão desligados) e nunca envia recibos.
 */
export function isAlreadyReadLocally(
  state: LocalReadState,
  conversationId: string,
  message: Message,
): boolean {
  if (state.readMessageIds?.[conversationId]?.includes(message.id)) return true;
  const ts = message.ts;
  if (typeof ts !== "number" || !Number.isFinite(ts)) return false;
  if (isCoveredByReadCutoff(state.readCutoffs?.[conversationId], message)) return true;
  return maxMessageTs(state.messages?.[conversationId], (m) => m.side === "out") >= ts;
}
