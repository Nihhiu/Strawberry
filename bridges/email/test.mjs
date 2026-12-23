// Teste da normalização da Email Bridge (sem servidor IMAP/SMTP).
// Corre com: npm --prefix bridges/email install && node bridges/email/test.mjs

import { simpleParser } from "mailparser";
import { normalizeEmail, threadSubject } from "./lib.mjs";

const PROVIDER_ID = "com.strawberry.email";
const ACCOUNT = "marina@exemplo.pt";

function assert(cond, label) {
  if (!cond) throw new Error(`FALHOU: ${label}`);
  console.log(`ok - ${label}`);
}

const rawIncoming = Buffer.from(
  [
    "From: Ana Martins <ana@exemplo.pt>",
    "To: marina@exemplo.pt",
    "Subject: Re: Proposta de design",
    "Date: Mon, 01 Jan 2024 10:00:00 +0000",
    "Message-ID: <abc123@exemplo.pt>",
    "Content-Type: multipart/mixed; boundary=\"b1\"",
    "",
    "--b1",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Olá Marina, segue a proposta em anexo.",
    "--b1",
    "Content-Type: text/plain; name=\"proposta.txt\"",
    "Content-Disposition: attachment; filename=\"proposta.txt\"",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from("conteúdo da proposta").toString("base64"),
    "--b1--",
    "",
  ].join("\r\n"),
);

const parsed = await simpleParser(rawIncoming);
const normalized = normalizeEmail(parsed, {
  uid: 77,
  seen: false,
  accountAddress: ACCOUNT,
  providerId: PROVIDER_ID,
});

assert(normalized !== null, "email normalizado");
assert(normalized.externalId === "ana@exemplo.pt", "conversa agrupada pelo remetente");
assert(normalized.side === "in" && normalized.seen === false, "lado recebido + não lido");
assert(normalized.title === "Ana Martins", "título com nome do remetente");
assert(normalized.subject === "Proposta de design", "assunto limpo do Re:");
assert(normalized.message.text.includes("segue a proposta"), "corpo extraído");
assert(
  normalized.message.attachments?.some((a) => a.name === "proposta.txt"),
  "anexo.listado como AttachmentRef",
);
assert(normalized.message.conversationId === `${PROVIDER_ID}:ana@exemplo.pt`, "conversationId namespaced");
assert(normalized.messageIdHeader === "<abc123@exemplo.pt>", "Message-ID guardado p/ threading");

const rawOutgoing = Buffer.from(
  [
    "From: marina@exemplo.pt",
    "To: Ana Martins <ana@exemplo.pt>",
    "Subject: Re: Proposta de design",
    "Date: Mon, 01 Jan 2024 11:00:00 +0000",
    "Message-ID: <def456@exemplo.pt>",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Recebido, obrigado!",
    "",
  ].join("\r\n"),
);
const parsedOut = await simpleParser(rawOutgoing);
const normalizedOut = normalizeEmail(parsedOut, {
  uid: 78,
  seen: true,
  accountAddress: ACCOUNT,
  providerId: PROVIDER_ID,
});
assert(normalizedOut?.side === "out", "email da própria conta vira mensagem de saída");
assert(normalizedOut?.externalId === "ana@exemplo.pt", "saída agrupa pelo destinatário");
assert(threadSubject("Proposta de design") === "Re: Proposta de design", "threadSubject prefixa Re:");
assert(threadSubject("Re: Proposta") === "Re: Proposta", "threadSubject não duplica Re:");

console.log("\nEmail bridge (normalização): TODOS OS TESTES PASSARAM");
