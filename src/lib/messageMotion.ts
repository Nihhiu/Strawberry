import type { Transition } from "motion/react";
import type { Message, MessageStatus } from "./providers/types";

/** Chave estável de uma mensagem para React keys, eventos de motion e bloom.
 *  O id otimista muda para o id da bridge; o clientId mantém a identidade. */
export function messageMotionKey(
  message: Pick<Message, "id" | "clientId">,
): string {
  return message.clientId ?? message.id;
}

export type LiveMotionKind =
  | "send"
  | "receive"
  | "edit-commit"
  | "edit-failed"
  | "remote-delete"
  | "restore"
  | "send-failed"
  | "receipt";

/** Evento efémero de movimento (nunca persistido). Vive na store com um `seq`
 *  monótono: quem monta a conversa guarda o seq atual e só anima eventos
 *  posteriores ao mount (chegadas/transições live; histórico/sync não). */
export interface MessageLiveEvent {
  seq: number;
  kind: LiveMotionKind;
  key: string;
  conversationId: string;
  at: number;
  /** Posição num burst de mensagens recebidas (0 = primeira, gesto completo). */
  burst?: number;
  status?: MessageStatus;
  error?: string;
  previousText?: string;
  attemptedText?: string;
}

export const MOTION = {
  micro: 0.16,
  /** Send birth/settle (springs below) e momento de vidro/bloom. */
  sendExpand: 0.56,
  sendGlassMs: 380,
  sendContentDelay: 0.12,
  sendContentDuration: 0.22,
  /** Receive (spring abaixo) + dew rim; bursts seguintes. */
  receive: 0.44,
  receiveDew: 0.44,
  receiveNext: 0.28,
  /** Edit commit: ghost antigo, entrada do texto novo, sweep, squash/bloom. */
  editOldOut: 0.17,
  editNewDelay: 0.1,
  editNewDuration: 0.3,
  editSweep: 0.47,
  editSquash: 0.48,
  editBloomMs: 380,
  editFailure: 0.18,
  /** Delete local: dissolve do bubble + colapso da row. */
  deleteBubble: 0.3,
  deleteCollapse: 0.32,
  /** Tombstone (saída do bubble, pill settle + extinção do rim) e restore. */
  tombstoneExit: 0.18,
  tombstone: 0.4,
  tombstoneRim: 0.44,
  restore: 0.26,
  /** Recibos: desenho do arco/checks, gradiente read e bloom. */
  receipt: 0.31,
  receiptRead: 0.36,
  receiptCoalesceMs: 180,
  receiptBloomMs: 365,
  typingDelayMs: 280,
  typingCycleMs: 1400,
  typingCalmMs: 6000,
  reflow: 0.48,
  reducedFade: 0.12,
} as const;

export const SPRINGS = {
  /** Expansão do droplet de envio (spatial overshoot permitido). */
  sendOpen: { type: "spring", stiffness: 435, damping: 32, mass: 0.9 } as Transition,
  /** Assentamento após a pequena tensão horizontal (1.02 / 0.98 → 1). */
  sendSettle: { type: "spring", stiffness: 260, damping: 29, mass: 1 } as Transition,
  /** Receção: .935→1 com overshoot ≤ 1.5%, ~400–480 ms. */
  receive: { type: "spring", stiffness: 150, damping: 19, mass: 1.1 } as Transition,
  /** Reflow de layout: criticamente amortecido (~450–520 ms), sem bounce. */
  layout: { type: "spring", stiffness: 170, damping: 26, mass: 1 } as Transition,
  /** Colapso/expansão de altura (tombstone): criticamente amortecido (~400 ms). */
  collapse: { type: "spring", stiffness: 220, damping: 29, mass: 1 } as Transition,
  /** Squash de edição: (~1.018 / .97 → 1), assenta em ~480 ms. */
  editSquash: { type: "spring", stiffness: 140, damping: 20, mass: 1 } as Transition,
 } as const;

export function fadeTransition(duration: number, delay = 0): Transition {
  return { duration, delay, ease: "easeOut" };
}

export function reducedTransition(delay = 0): Transition {
  return { duration: MOTION.reducedFade, delay, ease: "easeOut" };
}

/** Duração/transição de opacidade para entradas de mensagem. */
export function opacityOnlyTransition(reduceMotion: boolean, delay = 0): Transition {
  return reduceMotion ? reducedTransition(delay) : fadeTransition(0.22, delay);
}
