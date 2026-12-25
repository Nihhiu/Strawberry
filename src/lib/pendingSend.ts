import type { AttachmentRef, SendInput } from "./providers/types";

/** Janela de espera do "Juntar envio": tempo para escrever a próxima linha. */
export const JOIN_SEND_HOLD_MS = 3_000;

/** Limite de caracteres de uma linha para poder entrar no "Juntar envio". */
export const JOIN_SHORT_MAX_CHARS = 120;

export type PendingSendSource = "undo" | "join";

/**
 * Envio pendente (efémero, em memória). Existe um por conversa:
 * - `undo`: criado ao premir Enviar; o composer fica em espera e permite editar/anular.
 * - `join`: mensagem curta guardada à espera da próxima linha; o composer fica
 *   livre para escrever e cada Enter junta mais um parágrafo à mesma mensagem.
 */
export interface PendingSend {
  id: string;
  conversationId: string;
  text: string;
  createdAt: number;
  /** Epoch ms em que a mensagem sai, se não for pausada/alterada. */
  sendAt: number;
  delayMs: number;
  source: PendingSendSource;
  replyTo?: SendInput["replyTo"];
  attachments?: AttachmentRef[];
  pausedAt?: number;
  pausedRemainingMs?: number;
  /**
   * "Juntar envio": há texto por confirmar no composer. A contagem fica à
   * espera (não dispara) até a linha ser juntada com Enter ou o draft esvaziar.
   */
  heldByDraft?: boolean;
}

export interface QueuePendingSendInput {
  text: string;
  delayMs: number;
  source: PendingSendSource;
  replyTo?: PendingSend["replyTo"];
  attachments?: AttachmentRef[];
  now?: number;
}

export function isPendingPaused(entry: Pick<PendingSend, "pausedAt">): boolean {
  return entry.pausedAt != null;
}

export function isPendingHeld(entry: Pick<PendingSend, "heldByDraft">): boolean {
  return entry.heldByDraft === true;
}

export function pendingRemainingMs(
  entry: Pick<PendingSend, "sendAt" | "delayMs" | "pausedAt" | "pausedRemainingMs" | "heldByDraft">,
  now: number,
): number {
  if (isPendingPaused(entry)) return Math.max(0, entry.pausedRemainingMs ?? 0);
  if (isPendingHeld(entry)) return Math.max(0, entry.delayMs);
  return Math.max(0, entry.sendAt - now);
}

export function pendingRemainingSeconds(
  entry: Pick<PendingSend, "sendAt" | "delayMs" | "pausedAt" | "pausedRemainingMs" | "heldByDraft">,
  now: number,
): number {
  return Math.ceil(pendingRemainingMs(entry, now) / 1000);
}

/** Progresso decorrido (0 = acabou de entrar, 1 = pronto a sair). */
export function pendingProgress(
  entry: Pick<
    PendingSend,
    "sendAt" | "delayMs" | "pausedAt" | "pausedRemainingMs" | "heldByDraft"
  >,
  now: number,
): number {
  if (entry.delayMs <= 0) return 1;
  const elapsed = entry.delayMs - pendingRemainingMs(entry, now);
  return Math.min(1, Math.max(0, elapsed / entry.delayMs));
}

export function isPendingDue(
  entry: Pick<
    PendingSend,
    "sendAt" | "delayMs" | "pausedAt" | "pausedRemainingMs" | "heldByDraft"
  >,
  now: number,
): boolean {
  return !isPendingPaused(entry) && !isPendingHeld(entry) && entry.sendAt <= now;
}

export interface JoinShortInput {
  text: string;
  attachmentCount: number;
  hasReply: boolean;
  hasSchedule: boolean;
  editing: boolean;
}

/**
 * Uma linha curta e isolada é elegível para "Juntar envio": texto simples,
 * sem anexos, resposta, agendamento ou edição em curso.
 */
export function isJoinShortCandidate(input: JoinShortInput): boolean {
  const text = input.text.trim();
  return (
    !input.editing &&
    !input.hasReply &&
    !input.hasSchedule &&
    input.attachmentCount === 0 &&
    text.length > 0 &&
    text.length <= JOIN_SHORT_MAX_CHARS &&
    !/[\r\n]/.test(text)
  );
}

/** Junta duas linhas como parágrafos da mesma mensagem (linha em branco entre elas). */
export function joinPendingText(existing: string, addition: string): string {
  const base = existing.trim();
  const next = addition.trim();
  if (!base) return next;
  if (!next) return base;
  return `${base}\n\n${next}`;
}
