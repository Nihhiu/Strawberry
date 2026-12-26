// Strawberry — Email Bridge (IMAP a ler, SMTP a enviar)
//
// Corre com:
//   npm --prefix bridges/email install
//   IMAP_HOST=imap.exemplo.pt IMAP_USER=maria@exemplo.pt IMAP_PASS=... \
//   node bridges/email/server.mjs
// Porta 8790. Na app: Extensões → "Email (IMAP)" → Ligar.
//
// Variáveis:
//   IMAP_HOST (obrigatório)            ex.: imap.gmail.com
//   IMAP_PORT (default 993, IMAPS)
//   IMAP_USER (obrigatório)            endereço completo da conta
//   IMAP_PASS (obrigatório)            password / app-password do fornecedor
//   IMAP_BOX (default INBOX)
//   SMTP_HOST (default = IMAP_HOST)    SMTP_PORT (default 587), SMTP_SECURE=true p/ 465
//   SMTP_USER/SMTP_PASS (default = IMAP_*)
//   EMAIL_FETCH_LIMIT (default 30) mensagens recentes sincronizadas
//   EMAIL_POLL_MS (default 60000) intervalo de novas mensagens (SSE)
//   PORT (default 8790)
//
// Âmbito MVP: lê a caixa de entrada principal, agrupa por correspondente
// e envia com threading (In-Reply-To/References) quando respondes.

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { BridgeError, createBridgeServer } from "../common/bridge-server.mjs";
import { buildConversation, buildMessage } from "../common/normalize.mjs";
import { normalizeEmail, threadSubject } from "./lib.mjs";

const PROVIDER_ID = "com.strawberry.email";
const PORT = process.env.PORT ? Number(process.env.PORT) : 8790;
const CAPABILITIES = ["sendText", "media", "reply"];

const config = {
  imapHost: process.env.IMAP_HOST ?? "",
  imapPort: Number(process.env.IMAP_PORT ?? 993),
  imapUser: process.env.IMAP_USER ?? "",
  imapPass: process.env.IMAP_PASS ?? "",
  box: process.env.IMAP_BOX ?? "INBOX",
  smtpHost: process.env.SMTP_HOST ?? process.env.IMAP_HOST ?? "",
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER ?? process.env.IMAP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? process.env.IMAP_PASS ?? "",
  fetchLimit: Number(process.env.EMAIL_FETCH_LIMIT ?? 30),
  pollMs: Number(process.env.EMAIL_POLL_MS ?? 60000),
};

if (!config.imapHost || !config.imapUser || !config.imapPass) {
  console.error(
    "Em falta IMAP_HOST / IMAP_USER / IMAP_PASS. Ex.: IMAP_HOST=imap.gmail.com IMAP_USER=voce@gmail.com IMAP_PASS=<app-password>",
  );
  process.exit(1);
}

const conversations = new Map(); // externalId(address) -> {title, ts, preview, unread}
const messagesByConv = new Map(); // externalId -> Message[]
const headersByMsg = new Map(); // normalized message id -> {messageId, subject}
let firstSyncDone = false;
let syncing = null;
let smtpTransport = null;

function getTransport() {
  if (!smtpTransport) {
    smtpTransport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: { user: config.smtpUser, pass: config.smtpPass },
    });
  }
  return smtpTransport;
}

async function fetchRecent() {
  const client = new ImapFlow({
    host: config.imapHost,
    port: config.imapPort,
    secure: true,
    auth: { user: config.imapUser, pass: config.imapPass },
    logger: false,
  });
  const results = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock(config.box);
    try {
      const exists = client.mailbox.exists;
      if (exists > 0) {
        const start = Math.max(1, exists - config.fetchLimit + 1);
        for await (const msg of client.fetch(`${start}:*`, { uid: true, flags: true, source: true })) {
          const parsed = await simpleParser(msg.source);
          const normalized = normalizeEmail(parsed, {
            uid: msg.uid,
            seen: msg.flags?.has("\\Seen") ?? false,
            accountAddress: config.imapUser,
            providerId: PROVIDER_ID,
          });
          if (normalized) results.push(normalized);
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return results;
}

function trimMessages(externalId, list) {
  if (list.length <= 100) {
    messagesByConv.set(externalId, list);
    return list;
  }
  const dropped = list.slice(0, list.length - 100);
  const kept = list.slice(-100);
  messagesByConv.set(externalId, kept);
  for (const m of dropped) headersByMsg.delete(m.id);
  return kept;
}

async function syncNow() {
  if (syncing) return syncing;
  syncing = (async () => {
    const items = await fetchRecent();
    const newIncoming = [];
    for (const item of items) {
      const externalId = item.externalId;
      const list = messagesByConv.get(externalId) ?? [];
      const isNew = !list.some((m) => m.id === item.message.id);
      if (isNew) list.push(item.message); // fetch por intervalo já vem cronológico
      trimMessages(externalId, list);
      headersByMsg.set(item.message.id, {
        messageId: item.messageIdHeader,
        subject: item.subject,
      });

      const conv = conversations.get(externalId) ?? { title: item.title, ts: 0, preview: "", unread: 0 };
      conv.title = item.title;
      if (item.ts >= conv.ts) {
        conv.ts = item.ts;
        conv.preview = item.preview;
      }
      if (isNew && !item.seen && item.side === "in") conv.unread += 1;
      conversations.set(externalId, conv);

      if (isNew && item.side === "in" && firstSyncDone) newIncoming.push({ externalId, message: item.message });
    }
    firstSyncDone = true;
    for (const { externalId, message } of newIncoming) {
      bridge.broadcast({ type: "message.created", conversationId: externalId, message });
    }
    return items;
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

function sendError(message) {
  return new BridgeError(message, 502);
}

const bridge = createBridgeServer({
  port: PORT,
  capabilities: CAPABILITIES,
  onListen: (p) => console.log(`Strawberry Email Bridge em http://127.0.0.1:${p} (IMAP ${config.imapHost}/${config.box})`),
  handlers: {
    async conversations() {
      try {
        await syncNow();
      } catch (err) {
        throw sendError(`IMAP inacessível (${config.imapHost}): ${err.message}`);
      }
      return [...conversations.entries()].map(([externalId, c]) =>
        buildConversation({
          providerId: PROVIDER_ID,
          externalId,
          platformId: "email",
          platformName: "Email",
          title: c.title,
          subtitle: "Email",
          unread: c.unread,
          ts: c.ts || Date.now(),
          preview: c.preview,
          encryptionNote: "Via IMAP/SMTP",
        }),
      );
    },
    async messages(externalId) {
      if (!messagesByConv.has(externalId)) {
        try {
          await syncNow();
        } catch {
          /* devolve o que houver em cache */
        }
      }
      return messagesByConv.get(externalId) ?? [];
    },
    async send(body) {
      const to = String(body.conversationId ?? "").trim();
      const text = String(body.text ?? "").trim();
      if (!to || !text) throw new BridgeError("Destinatário ou texto vazio.", 400);

      // Threading: encontra o email respondido pelo texto/autor.
      let subject = "Strawberry";
      const headers = {};
      if (body.replyTo) {
        const list = messagesByConv.get(to) ?? [];
        const target = [...list]
          .reverse()
          .find((m) => m.text === body.replyTo.text && m.authorName === body.replyTo.author);
        const meta = target ? headersByMsg.get(target.id) : undefined;
        if (meta?.subject) subject = threadSubject(meta.subject);
        if (meta?.messageId) {
          headers["In-Reply-To"] = meta.messageId;
          headers.References = meta.messageId;
        }
      }

      let info;
      try {
        info = await getTransport().sendMail({
          from: { name: "Marina Silva", address: config.imapUser },
          to,
          subject,
          text,
          headers,
        });
      } catch (err) {
        throw sendError(`SMTP falhou: ${err.message}`);
      }

      const message = buildMessage({
        id: `email-out-${Date.now()}`,
        conversationId: `${PROVIDER_ID}:${to}`,
        side: "out",
        authorName: "Marina Silva",
        text,
        ts: Date.now(),
        platformName: "Email",
        replyTo: body.replyTo,
      });
      headersByMsg.set(message.id, { messageId: info.messageId ?? null, subject });
      const list = messagesByConv.get(to) ?? [];
      list.push(message);
      trimMessages(to, list);
      const conv = conversations.get(to) ?? { title: to, ts: 0, preview: "", unread: 0 };
      conv.ts = Date.now();
      conv.preview = text;
      conversations.set(to, conv);
      return message;
    },
    async edit() {
      throw new BridgeError("Email não suporta editar mensagens enviadas.", 501);
    },
    async react() {
      throw new BridgeError("Email não suporta reações.", 501);
    },
  },
});

await bridge.listen();

// Polling de novas mensagens → SSE para a app.
setInterval(() => {
  if (!firstSyncDone) return;
  void syncNow().catch((err) => console.error("[email] polling IMAP falhou:", err.message));
}, config.pollMs);
