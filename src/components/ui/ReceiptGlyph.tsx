import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import type { MessageStatus } from "../../lib/providers/types";
import {
  releaseAuroraBloom,
  requestAuroraBloom,
  useActiveAuroraBloom,
} from "../../lib/auroraBloom";
import {
  MOTION,
  reducedTransition,
  type MessageLiveEvent,
} from "../../lib/messageMotion";
import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

/** Gradiente dos checks de leitura — definido UMA vez no App (ReceiptDefs). */
export const RECEIPT_GRADIENT_ID = "strawberry-read-checks";

/** Defs SVG partilhadas pelos recibos (montadas uma vez no topo da app). */
export function ReceiptDefs() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="pointer-events-none absolute size-0 overflow-hidden"
    >
      <defs>
        <linearGradient id={RECEIPT_GRADIENT_ID} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#BF1E46" />
          <stop offset="100%" stopColor="#FF7A59" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function statusLabelKey(status: MessageStatus): TranslationKey | null {
  switch (status) {
    case "sending":
      return "chat.sending";
    case "sent":
    case "received":
      return "chat.statusSent";
    case "delivered":
      return "chat.statusDelivered";
    case "read":
      return "chat.statusRead";
    default:
      return null;
  }
}

/**
 * Glifo persistente de estado da última mensagem enviada — partilhado pelo
 * meta da mensagem no chat e pelo preview da sidebar.
 * - sending: arco a rodar como spinner até chegar o recibo;
 * - sent: um check desenha-se;
 * - delivered: o segundo check desenha-se;
 * - read: crossfade para o gradiente Aurora + uma soft bloom (controlador único).
 * Só transições live animam; histórico/mount mostra o estado final de imediato.
 * Bursts dentro de ~180 ms coalescem para o estado final.
 * Sem `messageKey` (ex.: preview da sidebar sem evento live) o glifo é estático.
 */
export function ReceiptGlyph({
  messageKey,
  status,
  liveEvent,
  mountSeq = 0,
  reduceMotion,
  size = "md",
  className,
}: {
  /** Chave estável da mensagem; ativa bloom e animação de transições live. */
  messageKey?: string;
  status: MessageStatus;
  liveEvent?: MessageLiveEvent;
  mountSeq?: number;
  reduceMotion?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const { t } = useI18n();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const still = reduceMotion ?? prefersReducedMotion;
  const [displayStatus, setDisplayStatus] = useState<MessageStatus>(status);
  const [quick, setQuick] = useState(false);
  const lastHandledSeqRef = useRef<number>(liveEvent?.seq ?? 0);
  const lastChangeAtRef = useRef(0);
  const liveSendMountRef = useRef(
    Boolean(
      liveEvent &&
        liveEvent.seq > mountSeq &&
        liveEvent.kind === "send" &&
        status === "sending",
    ),
  );
  const bloomKey = messageKey ? `${messageKey}:receipt` : "";
  const activeBloom = useActiveAuroraBloom(bloomKey, "receipt");
  const labelKey = statusLabelKey(displayStatus);
  const label = labelKey ? t(labelKey) : "";

  useEffect(() => {
    const seq = liveEvent?.seq ?? 0;
    const eventIsFresh = Boolean(
      liveEvent &&
        seq > mountSeq &&
        seq !== lastHandledSeqRef.current &&
        (liveEvent.kind === "receipt" ||
          liveEvent.kind === "send-failed" ||
          liveEvent.kind === "send"),
    );
    if (liveEvent) lastHandledSeqRef.current = seq;

    if (status === displayStatus) return;

    if (!eventIsFresh) {
      // Sync/histórico: salta direto para o estado final, sem animação.
      setDisplayStatus(status);
      return;
    }

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const rapid =
      lastChangeAtRef.current > 0 &&
      now - lastChangeAtRef.current < MOTION.receiptCoalesceMs;
    lastChangeAtRef.current = now;
    setQuick(rapid && !still);
    setDisplayStatus(status);

    if (status === "read" && !still && bloomKey) {
      // Uma única soft bloom; o controlador descarta blooms antigos.
      releaseAuroraBloom(bloomKey, "receipt");
      requestAuroraBloom({
        key: bloomKey,
        kind: "receipt",
        durationMs: MOTION.receiptBloomMs,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, liveEvent?.seq]);

  useEffect(
    () => () => {
      if (bloomKey) releaseAuroraBloom(bloomKey, "receipt");
    },
    [bloomKey],
  );

  if (status === "failed" || !labelKey) return null;

  const isSending = displayStatus === "sending";
  const showFirst = displayStatus === "sent" || displayStatus === "delivered" || displayStatus === "read";
  const showSecond = displayStatus === "delivered" || displayStatus === "read";
  const isRead = displayStatus === "read";
  const glyphSize = size === "sm" ? "size-3" : "size-3.5";

  const drawEase = [0.22, 1, 0.36, 1] as const;
  const checkTransition = still
    ? {
        opacity: reducedTransition(),
        pathLength: { duration: 0 },
      }
    : quick
      ? { duration: 0.01 }
      : {
          pathLength: { duration: MOTION.receipt, ease: drawEase },
          opacity: { duration: 0.16, ease: "easeOut" as const },
        };
  const check2Transition = still
    ? checkTransition
    : quick
      ? checkTransition
      : {
          pathLength: { duration: MOTION.receipt, delay: 0.06, ease: drawEase },
          opacity: { duration: 0.16, delay: 0.04, ease: "easeOut" as const },
        };

  return (
    <Tooltip content={label}>
      <span
        role="img"
        aria-label={label}
        className={cn(
          "receipt-glyph relative inline-flex items-center justify-center",
          isRead && "receipt-glyph--read",
          className,
        )}
      >
        {bloomKey && activeBloom && !still && (
          <span aria-hidden="true" className="receipt-bloom pointer-events-none absolute" />
        )}
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className={cn("relative overflow-visible", glyphSize)}
        >
          <g className={cn(isSending && !still && "receipt-spinner")}>
            <motion.circle
              cx="8"
              cy="8"
              r="5.2"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              transform="rotate(-90 8 8)"
              initial={liveSendMountRef.current ? { pathLength: 0.08 } : false}
              animate={{ pathLength: 0.72, opacity: isSending ? 1 : 0 }}
              transition={
                still
                  ? { opacity: reducedTransition(), pathLength: { duration: 0 } }
                  : {
                      pathLength: liveSendMountRef.current
                        ? { duration: MOTION.receipt, ease: "easeOut" }
                        : { duration: 0 },
                      opacity: { duration: 0.16, ease: "easeOut" },
                    }
              }
            />
          </g>
          <motion.g
            initial={false}
            animate={{ opacity: isRead ? 0 : 1 }}
            transition={{
              duration: still ? MOTION.reducedFade : MOTION.receiptRead,
              ease: "easeOut",
            }}
          >
            <motion.path
              d="M2.7 8.4 L6.3 12 L13.1 4.2"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={false}
              animate={{
                pathLength: showFirst ? 1 : 0,
                opacity: showFirst ? 1 : 0,
              }}
              transition={checkTransition}
            />
            <motion.path
              d="M7.8 11.6 L9.2 12.9 L14.8 6.4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={false}
              animate={{
                pathLength: showSecond ? 1 : 0,
                opacity: showSecond ? 1 : 0,
              }}
              transition={check2Transition}
            />
          </motion.g>
          <motion.g
            initial={false}
            animate={{ opacity: isRead ? 1 : 0 }}
            transition={{
              duration: still ? MOTION.reducedFade : MOTION.receiptRead,
              ease: "easeOut",
            }}
          >
            <path
              d="M2.7 8.4 L6.3 12 L13.1 4.2"
              stroke={`url(#${RECEIPT_GRADIENT_ID})`}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M7.8 11.6 L9.2 12.9 L14.8 6.4"
              stroke={`url(#${RECEIPT_GRADIENT_ID})`}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </motion.g>
        </svg>
      </span>
    </Tooltip>
  );
}
