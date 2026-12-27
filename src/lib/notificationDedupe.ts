/**
 * Dedupe de notificações de mensagens novas.
 *
 * Uma mensagem reemitida pela bridge (SSE/stdout replayed após reconexão,
 * sync que apaga e volta a trazer o mesmo evento, ou o mesmo envio entregue
 * com um id normalizado diferente) não pode voltar a notificar. Regras:
 *  1. O mesmo `(conversa, messageId)` nunca notifica duas vezes (o id é
 *     guardado em memória, com teto, para toda a sessão).
 *  2. O mesmo texto com o mesmo timestamp (ao segundo) da mensagem nunca
 *     notifica duas vezes, mesmo que a reemissão venha com outra conversa,
 *     outro id ou outro título — acontece quando a bridge muda o addressing
 *     ao resolver contactos (ex.: JID LID vs número) ou repõe o evento num
 *     sync muito depois. Mensagens genuinamente novas têm outro timestamp.
 *  3. Notificações com exatamente o mesmo texto na mesma conversa dentro de
 *     uma janela curta são tratadas como o mesmo evento — apanha reemissões
 *     com ids diferentes (ex.: bridge que muda o id ao resolver contactos).
 *  4. O mesmo `(título, texto)` dentro de uma janela mais longa também é o
 *     mesmo evento, mesmo noutra conversa — apanha reemissões cujo
 *     timestamp muda ou não existe.
 */
export const NOTIFICATION_DUPLICATE_WINDOW_MS = 8_000;
export const NOTIFICATION_SIGNATURE_WINDOW_MS = 60_000;
export const NOTIFIED_MESSAGE_KEYS_MAX = 2048;

export interface NotificationDedupeInput {
  conversationId: string;
  messageId?: string;
  /** Título da conversa (nome da pessoa/grupo), quando conhecido. */
  title?: string;
  /** Timestamp epoch-ms da mensagem (envio), quando a bridge o fornece. */
  messageTs?: number;
  preview: string;
}

/** Assinatura comparável: sem espaços repetidos nem diferença de caixa. */
function normalizeForSignature(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export interface NotificationDeduper {
  /** true = deve notificar; false = duplicado (silenciar). */
  shouldNotify: (input: NotificationDedupeInput) => boolean;
}

export function createNotificationDeduper(
  now: () => number = Date.now,
): NotificationDeduper {
  const seenMessages = new Set<string>();
  const seenSignatures = new Set<string>();
  const recentContent = new Map<string, number>();
  const recentSignatures = new Map<string, number>();

  const remember = (set: Set<string>, key: string) => {
    set.add(key);
    while (set.size > NOTIFIED_MESSAGE_KEYS_MAX) {
      const oldest = set.values().next().value;
      if (oldest === undefined) break;
      set.delete(oldest);
    }
  };

  // Ordenado por inserção (re-inserimos em cada atualização): basta remover
  // a cabeça até encontrar a primeira entrada ainda válida.
  const prune = (map: Map<string, number>, windowMs: number, at: number) => {
    for (const [key, stamp] of map) {
      if (at - stamp < windowMs) break;
      map.delete(key);
    }
  };

  return {
    shouldNotify(input) {
      const at = now();
      prune(recentContent, NOTIFICATION_DUPLICATE_WINDOW_MS, at);
      prune(recentSignatures, NOTIFICATION_SIGNATURE_WINDOW_MS, at);

      if (input.messageId) {
        const messageKey = `${input.conversationId}\u0000${input.messageId}`;
        if (seenMessages.has(messageKey)) return false;
        remember(seenMessages, messageKey);
      }

      // Sem texto visível (ex.: anexo sem nome) não há assinatura de
      // conteúdo fiável: a regra 1 continua a proteger o mesmo id.
      if (!input.preview.trim()) return true;

      // Regra 2: mesmo texto + mesmo segundo de envio = a mesma mensagem,
      // qualquer que seja a conversa/id/título da reemissão. O bucket ao
      // segundo absorve bridges que dão o timestamp em segundos vs ms.
      const messageTs = input.messageTs;
      if (typeof messageTs === "number" && Number.isFinite(messageTs) && messageTs > 0) {
        const signatureKey = `${normalizeForSignature(input.preview)}\u0000${Math.floor(messageTs / 1000)}`;
        if (seenSignatures.has(signatureKey)) return false;
        remember(seenSignatures, signatureKey);
      }

      const contentKey = `${input.conversationId}\u0000${input.preview}`;
      const last = recentContent.get(contentKey);
      if (last !== undefined && at - last < NOTIFICATION_DUPLICATE_WINDOW_MS) return false;
      recentContent.delete(contentKey);
      recentContent.set(contentKey, at);

      // Regra 4: (título, texto) repetido dentro da janela longa é a mesma
      // reemissão, mesmo noutra conversa (timestamp instável ou ausente). O
      // carimbo só avança quando notifica: repetições suprimidas não
      // prolongam a janela indefinidamente.
      const title = input.title ? normalizeForSignature(input.title) : "";
      if (title) {
        const signatureKey = `${title}\u0000${normalizeForSignature(input.preview)}`;
        const lastSignature = recentSignatures.get(signatureKey);
        if (
          lastSignature !== undefined &&
          at - lastSignature < NOTIFICATION_SIGNATURE_WINDOW_MS
        ) {
          return false;
        }
        recentSignatures.delete(signatureKey);
        recentSignatures.set(signatureKey, at);
      }
      return true;
    },
  };
}

/** Instância de processo usada por `notifyNewMessage`. */
export const notificationDeduper = createNotificationDeduper();
