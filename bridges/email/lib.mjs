// Strawberry — Email Bridge: normalização pura (testável sem servidor).
// Converte um email parsed (mailparser) para Conversation/Message do
// contrato Strawberry. A conversa é agrupada por correspondente: o
// outro endereço (remetente nas recebidas, destinatário nas enviadas).

import { buildMessage, formatAttachmentMeta } from "../common/normalize.mjs";

/** Endereços de um campo do mailparser ({value:[{address,name}]} ou lista simples). */
export function addressesOf(field) {
  if (!field) return [];
  const list = Array.isArray(field.value) ? field.value : Array.isArray(field) ? field : [field];
  return list
    .filter((a) => a?.address)
    .map((a) => ({ address: a.address.toLowerCase(), name: a.name || a.text || a.address }));
}

export function addressOf(addr) {
  return addressesOf(addr)[0] ?? null;
}

export function counterpartOf(parsed, accountAddress) {
  const account = accountAddress?.toLowerCase();
  const from = addressOf(parsed.from);
  if (from && from.address !== account) return from;
  const toList = addressesOf(parsed.to);
  return toList.find((t) => t.address !== account) ?? from ?? toList[0] ?? null;
}

export function cleanSubject(subject) {
  return String(subject ?? "")
    .replace(/^(\s*(re|fw|enc)\s*:\s*)+/i, "")
    .trim();
}

export function threadSubject(subject) {
  const clean = cleanSubject(subject);
  return clean ? `Re: ${clean}` : "Re: (sem assunto)";
}

function bodyText(parsed) {
  const text = (parsed.text ?? "").trim();
  if (text) return text;
  // Fallback: extrai texto do HTML grosseiramente.
  const html = parsed.html ? String(parsed.html) : "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * @param parsed  resultado de mailparser.simpleParser
 * @param opts { uid, seen, accountAddress, providerId }
 * @returns {{ externalId, title, side, message, messageIdHeader, subject } | null}
 */
export function normalizeEmail(parsed, { uid, seen = true, accountAddress, providerId }) {
  const counterpart = counterpartOf(parsed, accountAddress);
  if (!counterpart) return null;

  const from = addressOf(parsed.from);
  const outgoing = from?.address === accountAddress?.toLowerCase();
  const side = outgoing ? "out" : "in";
  const ts = (parsed.date ? new Date(parsed.date) : new Date()).getTime();
  const attachments = (parsed.attachments ?? []).map((a) => ({
    name: a.filename ?? "anexo",
    meta: formatAttachmentMeta(a.contentType, a.size),
  }));

  const message = buildMessage({
    id: `email-uid-${uid}`,
    conversationId: `${providerId}:${counterpart.address}`,
    side,
    authorName: outgoing ? "Marina Silva" : from?.name ?? counterpart.name,
    text: bodyText(parsed),
    ts,
    platformName: "Email",
    status: outgoing ? "delivered" : "received",
    attachments: attachments.length ? attachments : undefined,
  });

  return {
    externalId: counterpart.address,
    title: counterpart.name && counterpart.name !== counterpart.address ? counterpart.name : counterpart.address,
    side,
    seen,
    ts,
    preview: message.text,
    subject: cleanSubject(parsed.subject),
    messageIdHeader: parsed.messageId ?? null,
    message,
  };
}
