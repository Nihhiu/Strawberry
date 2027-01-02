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

/**
 * Teto por conversa da fila persistida de recibos pendentes. Igual ao padrão
 * de `readMessageIds` na store (2000 ids/conversa): travam crescimento
 * indefinido sem tocar no fluxo normal (a fila esvazia a cada sucesso).
 */
export const MAX_PENDING_READ_RECEIPTS_PER_CONVERSATION = 2000;

/**
 * Watermark de notificação (persistido junto de `readCutoffs`): uma mensagem
 * com `ts <= lastNotifiedTs[conversa]` já foi notificada, lida localmente ou
 * estava no snapshot de primeiro sync — reemiti-la (mesmo noutra sessão, já
 * sem o dedupe em memória) nunca notifica outra vez. Sem watermark ou sem
 * `ts` válido não suprime (a decisão volta ao dedupe/guarda de arranque).
 */
export function isNotificationSuppressedByWatermark(
  lastNotifiedTs: Record<string, number> | undefined,
  conversationId: string,
  messageTs: number | undefined,
): boolean {
  const watermark = lastNotifiedTs?.[conversationId];
  return (
    typeof watermark === "number" &&
    Number.isFinite(watermark) &&
    typeof messageTs === "number" &&
    Number.isFinite(messageTs) &&
    messageTs <= watermark
  );
}

/** Avança o watermark só monotonicamente; mesma referência se inalterado. */
export function bumpLastNotifiedTs(
  record: Record<string, number> | undefined,
  conversationId: string,
  value: number,
): Record<string, number> {
  return bumpReadCutoff(record, conversationId, value);
}

/**
 * Semente de primeiro sync: se a conversa ainda não tem watermark, semeia-o
 * com o maior `ts` incoming presente no snapshot (por omissão: `side === "in"`
 * não apagadas). Conversa que já tem watermark nunca é movida pela semente —
 * avanços seguintes só por notificação emitida ou leitura local. Sem incoming
 * no snapshot não cria entrada (a semente fica adiada para o primeiro sync
 * com incoming visível).
 */
export function seedLastNotifiedTsFromSnapshot(
  record: Record<string, number> | undefined,
  conversationId: string,
  messages: Message[] | undefined,
  isIncomingMessage?: (message: Message) => boolean,
): Record<string, number> {
  if (record && Object.prototype.hasOwnProperty.call(record, conversationId)) {
    return record;
  }
  const predicate = isIncomingMessage ?? ((m: Message) => m.side === "in" && !m.deleted);
  return bumpLastNotifiedTs(record, conversationId, maxMessageTs(messages, predicate));
}

/**
 * Acrescenta ids à fila de recibos pendentes (dedupe por conversa, ordem de
 * chegada, teto = últimos N). Mesma referência se nada muda.
 */
export function enqueuePendingReadReceipts(
  queue: Record<string, string[]> | undefined,
  conversationId: string,
  messageIds: readonly string[],
  maxPerConversation: number = MAX_PENDING_READ_RECEIPTS_PER_CONVERSATION,
): Record<string, string[]> {
  const clean = messageIds.filter((id) => typeof id === "string" && id.length > 0);
  if (!clean.length || !(maxPerConversation > 0)) return queue ?? {};
  const existing = queue?.[conversationId] ?? [];
  const seen = new Set(existing);
  const merged = [...existing];
  for (const id of clean) {
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  const capped =
    merged.length > maxPerConversation
      ? merged.slice(merged.length - maxPerConversation)
      : merged;
  const unchanged =
    capped.length === existing.length && capped.every((id, idx) => id === existing[idx]);
  if (unchanged) return queue ?? {};
  return { ...(queue ?? {}), [conversationId]: capped };
}

/**
 * Remove da fila apenas os ids confirmados como entregues. A store só chama
 * isto DEPOIS de `markConversationRead` resolver — em falha os ids ficam na
 * fila para o próximo flush. Apaga a chave quando a lista esvazia; mesma
 * referência se nada é removido.
 */
export function removePendingReadReceipts(
  queue: Record<string, string[]> | undefined,
  conversationId: string,
  messageIds: readonly string[],
): Record<string, string[]> {
  const existing = queue?.[conversationId];
  if (!existing?.length || !messageIds.length) return queue ?? {};
  const remove = new Set(messageIds);
  const nextList = existing.filter((id) => !remove.has(id));
  if (nextList.length === existing.length) return queue ?? {};
  const next = { ...(queue ?? {}) };
  if (nextList.length > 0) next[conversationId] = nextList;
  else delete next[conversationId];
  return next;
}

/**
 * Semente monotónica do cutoff local a partir de `lastOutboundTs` da bridge
 * (epoch ms da nossa saída mais recente conhecida): `max(existente, valor)`,
 * só para valores finite > 0. Ausente/inválido mantém o cutoff antigo.
 */
export function seedReadCutoffFromLastOutboundTs(
  cutoffs: Record<string, number> | undefined,
  conversationId: string,
  lastOutboundTs: number | undefined,
): Record<string, number> {
  return bumpReadCutoff(cutoffs, conversationId, lastOutboundTs ?? 0);
}

export interface UnloadedConversationUnreadInput {
  /** Não-lidas devolvidas pela bridge (antes de qualquer regra local). */
  remoteUnread: number;
  /** `sortKey` da conversa da bridge (epoch ms da última atividade conhecida). */
  sortKey: number;
  /** Última saída nossa conhecida (epoch ms), quando a bridge a conhece. */
  lastOutboundTs?: number;
  /** Override manual de não-lida do utilizador (`unreadConversationIds`). */
  manuallyUnread: boolean;
  /** Conversa selecionada com a janela focada (vista agora mesmo). */
  seenSelected: boolean;
}

/**
 * Não-lidas de conversa NÃO carregada no sync. Se a última atividade é uma
 * saída nossa (`lastOutboundTs >= sortKey > 0`) nada incoming posterior fica
 * por ler ⇒ 0 automático — mas o override manual de não-lida tem precedência
 * sobre esse zero (1), como hoje. Vista agora (selecionada+focada) ⇒ 0, como
 * hoje. Ignora `lastOutboundTs` inválido/ausente e `sortKey <= 0`.
 */
export function computeUnloadedConversationUnread(
  input: UnloadedConversationUnreadInput,
): number {
  if (input.seenSelected) return 0;
  const remoteUnread =
    typeof input.remoteUnread === "number" && Number.isFinite(input.remoteUnread)
      ? Math.max(0, input.remoteUnread)
      : 0;
  const outbound =
    typeof input.lastOutboundTs === "number" &&
    Number.isFinite(input.lastOutboundTs) &&
    input.lastOutboundTs > 0
      ? input.lastOutboundTs
      : undefined;
  const outboundIsLastActivity =
    outbound !== undefined &&
    typeof input.sortKey === "number" &&
    Number.isFinite(input.sortKey) &&
    input.sortKey > 0 &&
    outbound >= input.sortKey;
  if (outboundIsLastActivity) return input.manuallyUnread ? 1 : 0;
  return remoteUnread === 0 && input.manuallyUnread ? 1 : remoteUnread;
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
