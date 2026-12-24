// Strawberry — normalização signal-cli -> contrato Bridge v1.
// Funções PURAS sobre o envelope que o signal-cli emite em notificações
// "receive" do modo jsonRpc. Formas aceites:
//   { envelope: {...} }                       (automático)
//   { subscription, result: { envelope } }    (manual, multi-conta)
// opts: { names: Map<id,string>, groups: Map<id,string|{name}>, myNumber?, myName? }
import { buildMessage, formatAttachmentMeta } from "../common/normalize.mjs";

export const PROVIDER_ID = "com.strawberry.signal";
export const PLATFORM_NAME = "Signal";
export const CAPABILITIES = ["sendText", "media", "reactions", "reply", "edit", "delete", "typing", "groups", "readReceipts"];

/** signal-cli: contactos [{number|uuid, name|profileName}], grupos [{id,name|title,members}] */
export function contactName(contact, fallback) {
  return contact?.name ?? contact?.profileName ?? contact?.displayName ?? fallback ?? contact?.number ?? contact?.uuid ?? "Signal";
}

export function contactIdOf(contact) {
  return contact?.number ?? contact?.uuid ?? contact?.aci ?? null;
}

export function groupNameOf(groups, groupId) {
  const g = groups?.get?.(groupId);
  if (typeof g === "string") return g;
  return g?.name ?? g?.title ?? null;
}

export function envelopeOf(params) {
  if (!params || typeof params !== "object") return {};
  if (params.envelope && typeof params.envelope === "object") return params.envelope;
  if (params.result?.envelope && typeof params.result.envelope === "object") return params.result.envelope;
  return params;
}

/** Contactos vindos numa syncMessage (após um link novo, o telemóvel envia-os). */
export function syncContactsOf(params) {
  const list = envelopeOf(params)?.syncMessage?.contacts;
  return Array.isArray(list) ? list : [];
}

/** Grupos vindos numa syncMessage. */
export function syncGroupsOf(params) {
  const list = envelopeOf(params)?.syncMessage?.groups;
  return Array.isArray(list) ? list : [];
}

/**
 * Normaliza um envelope de mensagem. Devolve null para typing/receipts puros
 * (tratados à parte). Mensagens só de reação ou só de delete passam com
 * `reaction`/`remoteDelete` preenchidos e texto vazio — é o servidor que
 * decide aplicá-las à mensagem alvo em vez de criar uma nova.
 */
/**
 * Resolve um IDENTIFICADOR de autor (número/UUID do quote.author) para nome
 * de exibição: os meus ids viram o meu nome; os outros passam pelos contactos
 * (com aliases número<->UUID). Se já for um nome, devolve-o tal qual.
 */
export function displayNameOf(id, { names = new Map(), aliases = new Map(), myNumber = null, myIds = [], myName = null } = {}) {
  if (!id) return "";
  const myIdSet = new Set([myNumber, ...myIds].filter(Boolean));
  if (myIdSet.has(id)) return myName ?? "Eu";
  const canonical = aliases.get(id) ?? id;
  if (myIdSet.has(canonical)) return myName ?? "Eu";
  return names.get(id) ?? names.get(canonical) ?? String(id);
}

/**
 * O identificador é meu? (mesma regra de displayNameOf, sem resolver nome).
 * A bridge marca as citações próprias com `authorIsYou` e a UI mostra o nome
 * local do utilizador ("You"/"Eu" ou o nome da app), não o nome do perfil.
 */
export function isSelfId(id, { aliases = new Map(), myNumber = null, myIds = [] } = {}) {
  if (!id) return false;
  const myIdSet = new Set([myNumber, ...myIds].filter(Boolean));
  return myIdSet.has(id) || myIdSet.has(aliases.get(id) ?? id);
}

export function normalizeEnvelope(params, { names = new Map(), groups = new Map(), myNumber = null, myName = null, aliases = new Map(), myIds = [] } = {}) {
  const env = envelopeOf(params);
  const sent = env.syncMessage?.sentMessage ?? null; // mensagem que EU enviei pelo telemóvel
  const data = sent ?? env.dataMessage;
  if (!data) return null;

  const groupId = data.groupInfo?.groupId ?? sent?.groupInfo?.groupId ?? null;
  const externalId =
    groupId ??
    (sent
      ? sent.destinationNumber ?? sent.destinationUuid ?? sent.destination ?? null
      : env.sourceNumber ?? env.sourceUuid ?? env.source ?? null);
  if (!externalId) return null;

  const ts = Number(data.timestamp ?? sent?.timestamp ?? env.timestamp ?? Date.now());
  const authorId = sent
    ? (myNumber ?? null)
    : (env.sourceNumber ?? env.sourceUuid ?? env.source ?? null);
  const authorName = sent
    ? (myName ?? "Eu")
    : (names.get(authorId) ?? names.get(env.source) ?? env.sourceName ?? authorId ?? "Signal");
  // quote.author é um IDENTIFICADOR (número/UUID), nunca um nome: resolve-o
  // pelos contactos (com aliases número<->UUID) e mapear-me a mim para o meu
  // nome de utilizador/perfil.
  const resolveDisplayName = (id) => displayNameOf(id, { names, aliases, myNumber, myIds, myName });

  const rawAttachments = Array.isArray(data.attachments) ? data.attachments : [];
  // Todos os anexos (não só o primeiro), com campos estruturados + url para
  // a bridge servir os bytes em GET /media/:id (download preguiçoso).
  const attachments = rawAttachments.map((a) => {
    const mimeType = a.contentType ?? a.mimeType ?? undefined;
    const sizeBytes = a.size ?? a.sizeBytes ?? undefined;
    const mediaId = a.id ?? a.mediaId ?? undefined;
    return {
      name: a.fileName ?? a.filename ?? a.name ?? "anexo Signal",
      meta: formatAttachmentMeta(mimeType, sizeBytes),
      ...(mimeType?.startsWith("image/") ? { kind: "image" } : { kind: "file" }),
      ...(mimeType ? { mimeType } : {}),
      ...(sizeBytes != null ? { sizeBytes: Number(sizeBytes) } : {}),
      ...(a.width != null ? { width: Number(a.width) } : {}),
      ...(a.height != null ? { height: Number(a.height) } : {}),
      ...(mediaId != null ? { id: String(mediaId) } : {}),
      ...(a.url ?? (mediaId != null ? `/media/${encodeURIComponent(mediaId)}` : null) ? { url: a.url ?? `/media/${encodeURIComponent(mediaId)}` } : {}),
    };
  });
  const quote = data.quote ?? null;
  // Fotos do Signal chegam com body "" e a legenda no anexo: primeiro o
  // texto não-vazio, senão a primeira caption não-vazia dos anexos.
  const body = typeof data.message === "string" && data.message.trim() ? data.message : null;
  const caption = rawAttachments.find((a) => typeof a.caption === "string" && a.caption.trim())?.caption ?? null;
  const text = body ?? caption ?? data.message ?? null;
  const reaction = data.reaction
    ? {
        emoji: data.reaction.emoji ?? "",
        targetAuthor: data.reaction.targetAuthor ?? null,
        targetTimestamp: data.reaction.targetTimestamp ?? null,
      }
    : null;
  const targetTimestamp = data.delete?.targetTimestamp ?? data.delete?.timestamp ?? null;
  const remoteDelete = Boolean(data.delete);
  // Edição recebida: dataMessage.editMessage {targetSentTimestamp, message}
  // (é daqui que o signal-cli imprime "Edit: Target message timestamp").
  // O servidor aplica o texto novo à mensagem alvo, como reaction/remoteDelete.
  const editRaw = data.editMessage ?? null;
  const editTargetTimestamp = editRaw ? Number(editRaw.targetSentTimestamp ?? editRaw.timestamp ?? null) || null : null;
  const edit =
    editTargetTimestamp && typeof editRaw?.message === "string"
      ? { targetTimestamp: editTargetTimestamp, text: editRaw.message }
      : null;
  if (text == null && !quote && !reaction && !remoteDelete && !edit && !attachments.length) return null;

  // JsonQuote (0.14): {id: ts da citada, authorNumber, authorUuid, author, text}.
  const quoteTs = Number(quote?.id ?? quote?.timestamp ?? NaN) || null;
  const quoteAuthorId = quote?.authorNumber ?? quote?.authorUuid ?? quote?.author ?? "";
  const message = buildMessage({
    id: `${externalId}:${ts}`,
    conversationId: `${PROVIDER_ID}:${externalId}`,
    side: sent ? "out" : "in",
    authorName,
    text: text ?? "",
    ts,
    platformName: PLATFORM_NAME,
    status: sent ? "sent" : undefined,
    replyTo: quote
      ? {
          ...(quoteTs ? { id: `${externalId}:${quoteTs}` } : {}),
          author: resolveDisplayName(quoteAuthorId),
          ...(isSelfId(quoteAuthorId, { aliases, myNumber, myIds }) ? { authorIsYou: true } : {}),
          text: quote.text ?? "",
        }
      : undefined,
    attachments: attachments.length ? attachments : undefined,
  });

  return {
    externalId,
    title: groupId ? (groupNameOf(groups, groupId) ?? "Grupo Signal") : (names.get(externalId) ?? authorName),
    isGroup: Boolean(groupId),
    isOutgoing: Boolean(sent),
    authorId,
    authorNumber: authorId,
    message,
    reaction,
    remoteDelete,
    edit,
    targetTimestamp,
  };
}

/** Envelope de typing (START_TYPING/STOP_TYPING) -> evento typing ou null. */
export function typingOf(params) {
  const env = envelopeOf(params);
  const typing = env.typingMessage;
  if (!typing) return null;
  const externalId = typing.groupId ?? env.sourceNumber ?? env.source ?? null;
  if (!externalId) return null;
  return { externalId, typing: typing.action === "START_TYPING" };
}

/**
 * Envelope de recibo (receiptMessage) -> {status, timestamps, sourceId} | null.
 * signal-cli 0.14 jsonRpc: {when, isDelivery, isRead, isViewed, timestamps[]}
 * — timestamps são os ts das MINHAS mensagens confirmadas; source é quem leu.
 * Aceita também a forma antiga type: DELIVERY|READ|VIEWED (signald).
 */
export function receiptOf(params) {
  const env = envelopeOf(params);
  const receipt = env.receiptMessage;
  if (!receipt || typeof receipt !== "object") return null;
  const type = typeof receipt.type === "string" ? receipt.type.toUpperCase() : null;
  const status =
    receipt.isRead || receipt.isViewed || type === "READ" || type === "VIEWED"
      ? "read"
      : receipt.isDelivery || type === "DELIVERY"
        ? "delivered"
        : null;
  if (!status) return null;
  const raw = Array.isArray(receipt.timestamps) ? receipt.timestamps : receipt.timestamp != null ? [receipt.timestamp] : [];
  const timestamps = raw.map((t) => Number(t)).filter((t) => Number.isFinite(t) && t > 0);
  if (!timestamps.length) return null;
  return {
    status,
    timestamps,
    sourceId: env.sourceNumber ?? env.sourceUuid ?? env.source ?? null,
  };
}

/**
 * Recibos de sync (syncMessage.readMessages[{sender,senderNumber,senderUuid,
 * timestamp}] — JsonSyncMessage 0.14) -> lista de {status:"read", timestamps,
 * sourceId}. via DEFENSIVA: as entradas são as leituras feitas noutro
 * dispositivo; o servidor só as aplica a mensagens OUT, pelo que entradas
 * sobre mensagens recebidas são inofensivamente ignoradas.
 */
export function syncReceiptsOf(params) {
  const sync = envelopeOf(params)?.syncMessage;
  if (!sync || typeof sync !== "object") return [];
  const out = [];
  for (const list of [sync.readMessages, sync.viewedMessages, sync.viewed]) {
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (!e || typeof e !== "object") continue;
      const ts = Number(e.timestamp ?? e.ts ?? e.sentTimestamp);
      if (!Number.isFinite(ts) || ts <= 0) continue;
      out.push({
        status: "read",
        timestamps: [ts],
        sourceId: e.senderNumber ?? e.senderUuid ?? e.sender ?? null,
      });
    }
  }
  return out;
}

/** Extrai um URI de aprovisionamento (QR) de texto/RPC do `signal-cli link`/`startLink`. */
export function provisioningUriOf(text = "") {
  const match = String(text).match(/(sgnl:\/\/[^\s\"']+|tsdevice:[^\s\"']+)/i);
  return match ? match[1].replace(/[,\]}]+$/, "") : null;
}
