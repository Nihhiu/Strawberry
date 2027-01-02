import assert from "node:assert/strict";
import {
  conversationLastReceipt,
  conversationPreview,
  conversationSubtitle,
  filterMembers,
  findDirectConversation,
  firstName,
  groupMembers,
  groupPreviewText,
  groupReaders,
  memberInitials,
  orderedMembers,
  readWatermarks,
  receiptStatusFor,
  resolveAuthor,
  visibleMessageText,
} from "./groupChat.ts";

const members = [
  { id: "marina", name: "Marina Silva", role: "owner", isSelf: true, tone: "peach" },
  { id: "sofia", name: "Sofia Ribeiro", role: "admin", tone: "mint" },
  { id: "tiago", name: "Tiago Almeida", tone: "sky" },
  { id: "marta", name: "Marta Lopes", tone: "berry" },
  { id: "ines", name: "Inês Costa" },
];

const group = {
  id: "simulator:design-team",
  providerId: "simulator",
  externalId: "design-team",
  platformId: "slack",
  platformName: "Slack",
  title: "Design Team",
  initials: "DT",
  kind: "group",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: "",
  lastAtLabel: "10:12",
  sortKey: 80,
  capabilities: [],
  members,
  subtitle: "Slack · group",
};

const dm = (externalId, extra = {}) => ({
  id: `simulator:${externalId}`,
  providerId: "simulator",
  externalId,
  platformId: "signal",
  platformName: "Signal",
  title: externalId,
  initials: "XX",
  kind: "dm",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: "",
  lastAtLabel: "",
  sortKey: 1,
  capabilities: [],
  ...extra,
});

const msg = (id, side, extra = {}) => ({
  id,
  conversationId: "simulator:design-team",
  side,
  authorName: side === "out" ? "Marina Silva" : "Sofia Ribeiro",
  text: `text ${id}`,
  atLabel: "10:00",
  status: side === "out" ? "delivered" : "received",
  ...extra,
});

// --- Identidade do remetente ---------------------------------------------
const normalized = groupMembers(group);
assert.equal(normalized.length, 5);
assert.equal(normalized[0].isSelf, true);
assert.equal(normalized[2].initials, "TA");
const normalizedLocal = groupMembers(group, "Sérgio Gabriel");
assert.equal(normalizedLocal[0].name, "Sérgio Gabriel", "self usa o nome local");
assert.equal(normalizedLocal[0].initials, "SG");
assert.equal(normalizedLocal[1].name, "Sofia Ribeiro", "outros membros ficam iguais");
assert.ok(normalized.every((m) => typeof m.tone === "string"));
assert.equal(groupMembers({ members: undefined }).length, 0);
assert.equal(memberInitials("Sofia Ribeiro"), "SR");
assert.equal(memberInitials("Marina"), "MA");
assert.equal(firstName("Sofia Ribeiro"), "Sofia");

// Resolve por authorId, depois por nome, depois sintetiza.
assert.equal(resolveAuthor({ authorId: "tiago", authorName: "Outro" }, normalized).id, "tiago");
assert.equal(resolveAuthor({ authorName: "Sofia Ribeiro" }, normalized).id, "sofia");
assert.equal(resolveAuthor({ authorName: "Inês Costa" }, normalized).id, "ines");
const synthetic = resolveAuthor({ authorName: "Rui Melo" }, normalized);
assert.equal(synthetic.name, "Rui Melo");
assert.equal(synthetic.initials, "RM");
assert.equal(synthetic.isSelf, false);

// --- Preview da sidebar ----------------------------------------------------
assert.equal(
  groupPreviewText(msg("d3", "in", { text: "tokens v1.0 are live" }), normalized),
  "Sofia: tokens v1.0 are live",
);
assert.equal(
  groupPreviewText(msg("d4", "in", { authorId: "tiago", authorName: "Tiago Almeida" }), normalized),
  "Tiago: text d4",
);
assert.equal(groupPreviewText(msg("d2", "out"), normalized), "text d2");
assert.equal(
  groupPreviewText(
    msg("d5", "in", { text: "", attachments: [{ name: "tokens.fig", meta: "FIG" }] }),
    normalized,
  ),
  "Sofia: 📎 tokens.fig",
);
assert.equal(groupPreviewText(msg("d6", "in", { deleted: true }), normalized), undefined);

const conversationMessages = [
  msg("d1", "in"),
  msg("d2", "out", { text: "Agreed." }),
  msg("d3", "in", { text: "tokens v1.0 are live" }),
  msg("d4", "in", { deleted: true, text: "[mensagem apagada]" }),
];
assert.equal(
  conversationPreview(conversationMessages, group),
  "Sofia: tokens v1.0 are live",
);
assert.equal(
  conversationPreview(conversationMessages, group, ["d3"]),
  "Agreed.",
);
assert.equal(conversationPreview([], group), undefined);
// DM mantém o comportamento: sem prefixo.
const dmConv = dm("sofia");
assert.equal(
  conversationPreview([msg("s1", "in", { text: "Olá" })], dmConv),
  "Olá",
);

// --- Checks da sidebar (última mensagem visível enviada pelo utilizador) ---
assert.deepEqual(
  conversationLastReceipt(
    [msg("s1", "in", { text: "Olá" }), msg("s2", "out", { status: "read", clientId: "c2" })],
    dmConv,
  ),
  { messageKey: "c2", status: "read" },
);
// Última mensagem de outra pessoa → sem checks.
assert.equal(
  conversationLastReceipt([msg("s1", "out", { status: "read" }), msg("s2", "in")], dmConv),
  undefined,
);
// Mensagens apagadas e ocultas são ignoradas, tal como no preview.
assert.deepEqual(
  conversationLastReceipt(
    [
      msg("s1", "out", { status: "sent", clientId: "c1" }),
      msg("s2", "in", { deleted: true, text: "[mensagem apagada]" }),
      msg("s3", "out", { status: "delivered", clientId: "c3" }),
    ],
    dmConv,
    ["s3"],
  ),
  { messageKey: "c1", status: "sent" },
);
// Em grupo, read sem leitores confirmados fica delivered; com leitores é read.
assert.deepEqual(
  conversationLastReceipt([msg("g1", "out", { status: "read", readBy: ["sofia"] })], group),
  { messageKey: "g1", status: "read" },
);
assert.deepEqual(
  conversationLastReceipt([msg("g2", "out", { status: "read" })], group),
  { messageKey: "g2", status: "delivered" },
);
// Falhada ou sem mensagens carregadas → sem checks.
assert.equal(conversationLastReceipt([msg("f1", "out", { status: "failed" })], dmConv), undefined);
assert.equal(conversationLastReceipt(undefined, dmConv), undefined);

// --- Leitores por membro / watermark --------------------------------------
const readBySelf = msg("o1", "out", { status: "read", readBy: ["marina"] });
assert.equal(groupReaders(readBySelf, normalized).length, 0);
assert.equal(receiptStatusFor(readBySelf, normalized), "delivered");

const withoutReaders = msg("o2", "out", { status: "read" });
assert.equal(receiptStatusFor(withoutReaders, normalized), "delivered");

const list = [
  msg("m1", "out", { status: "read", readBy: ["sofia", "tiago"] }),
  msg("m2", "in"),
  msg("m3", "out", { status: "read", readBy: ["marta", "Sofia Ribeiro"] }),
  msg("m4", "out", { status: "delivered" }),
];
assert.equal(receiptStatusFor(list[0], normalized), "read");
// Ordem dos leitores = ordem dos membros (Sofia antes de Tiago).
assert.deepEqual(
  groupReaders(list[0], normalized).map((m) => m.id),
  ["sofia", "tiago"],
);
// Sofia leu m3; o watermark dela fica em m3, não em m1. Marta em m3.
const marks = readWatermarks(list, normalized);
assert.deepEqual(marks.get("m1")?.map((m) => m.id), ["tiago"]);
assert.deepEqual(marks.get("m3")?.map((m) => m.id), ["sofia", "marta"]);
assert.equal(marks.get("m2"), undefined);
assert.equal(marks.get("m4"), undefined);
// Ninguém leu nada → sem watermarks.
assert.equal(readWatermarks([msg("x", "out")], normalized).size, 0);
// Nome desconhecido em readBy fica como chip pelo nome cru.
assert.deepEqual(
  groupReaders(msg("x", "out", { readBy: ["Rui Melo"] }), normalized).map((m) => m.name),
  ["Rui Melo"],
);

// --- Membros: ordem e pesquisa ---------------------------------------------
assert.deepEqual(
  orderedMembers(normalized).map((m) => m.id),
  ["marina", "sofia", "ines", "marta", "tiago"],
);
assert.deepEqual(
  filterMembers(normalized, "ines").map((m) => m.id),
  ["ines"],
);
assert.deepEqual(
  filterMembers(normalized, "silva").map((m) => m.id),
  ["marina"],
);
assert.equal(filterMembers(normalized, "").length, 5);
assert.equal(filterMembers(normalized, "zzz").length, 0);

// --- Salto para a DM do membro ---------------------------------------------
const conversations = [
  dm("sofia"),
  dm("tiago", { platformId: "slack", platformName: "Slack" }),
  dm("marta", { archived: true }),
  dm("sofia", { id: "other-account:sofia", accountId: "other", platformId: "slack" }),
];
assert.equal(findDirectConversation(normalized[1], group, conversations)?.id, "simulator:sofia");
// Prefere a mesma plataforma (slack) quando há mais do que uma.
const tiagoDms = [dm("tiago"), dm("tiago", { id: "simulator:tiago:slack", platformId: "slack", platformName: "Slack" })];
assert.equal(
  findDirectConversation(normalized[2], group, tiagoDms)?.id,
  "simulator:tiago:slack",
);
// Membro sem DM → undefined.
assert.equal(findDirectConversation(normalized[4], group, conversations), undefined);
// DM escondida localmente não conta.
assert.equal(
  findDirectConversation(normalized[1], group, conversations, ["simulator:sofia"]),
  undefined,
);
// Outra conta não conta.
const onlyOtherAccount = [dm("sofia", { id: "other:sofia", accountId: "other" })];
assert.equal(findDirectConversation(normalized[1], group, onlyOtherAccount), undefined);

// --- Subtítulo do grupo ------------------------------------------------------
assert.equal(conversationSubtitle(group, "Grupo", (n) => `${n} membros`), "Grupo · 5 membros");
assert.equal(
  conversationSubtitle({ ...group, subtitle: "Design system" }, "Grupo", (n) => `${n} membros`),
  "Grupo · 5 membros",
);
assert.equal(
  conversationSubtitle({ ...group, members: undefined }, "Grupo", (n) => `${n} membros`),
  "Grupo",
);
assert.equal(
  conversationSubtitle({ ...group, members: undefined, subtitle: "Slack · group" }, "Grupo", (n) => `${n} membros`),
  "Grupo",
);

// --- nameSource / aliases (WhatsApp PN/LID) ---------------------------------
const waMembers = groupMembers({
  members: [
    {
      id: "351900000001@s.whatsapp.net",
      name: "Ana",
      nameSource: "profile",
      aliases: [
        " 97371337810077@lid ",
        "",
        "97371337810077@lid",
        "351900000001@s.whatsapp.net",
        42,
      ],
    },
    {
      id: "351900000002@s.whatsapp.net",
      name: "Bruno",
      nameSource: "contact",
    },
    {
      id: "self@s.whatsapp.net",
      name: "Eu",
      isSelf: true,
      nameSource: "turbo",
      aliases: [],
    },
  ],
});
assert.equal(waMembers[0].nameSource, "profile");
assert.deepEqual(waMembers[0].aliases, [
  "351900000001@s.whatsapp.net",
  "97371337810077@lid",
]);
assert.equal(waMembers[1].nameSource, "contact");
assert.equal(waMembers[1].aliases, undefined);
assert.equal(waMembers[2].nameSource, undefined);
assert.equal(waMembers[2].aliases, undefined);

// Autor por alias LID/JID (com sufixo de dispositivo), nome canónico.
assert.equal(
  resolveAuthor({ authorId: "97371337810077@lid", authorName: "?" }, waMembers).name,
  "Ana",
);
assert.equal(
  resolveAuthor({ authorId: "351900000001:3@s.whatsapp.net", authorName: "?" }, waMembers).name,
  "Ana",
);
assert.equal(
  resolveAuthor({ authorId: "351900000002@s.whatsapp.net", authorName: "?" }, waMembers).name,
  "Bruno",
);
// Pesquisa de membros encontra pelo alias.
assert.deepEqual(
  filterMembers(waMembers, "97371337810077").map((m) => m.id),
  ["351900000001@s.whatsapp.net"],
);
// DM por alias: conversa guardada com o LID encontra o membro canónico PN.
assert.equal(
  findDirectConversation(waMembers[0], group, [dm("97371337810077@lid")])?.id,
  "simulator:97371337810077@lid",
);

// --- Placeholders antigos de anexo no texto --------------------------------
assert.equal(
  visibleMessageText({ text: "CIOP.gp", attachments: [{ name: "CIOP.gp" }] }),
  "📎 CIOP.gp",
);
assert.equal(
  visibleMessageText({ text: "  [ciop.gp]  ", attachments: [{ name: "CIOP.gp" }] }),
  "📎 CIOP.gp",
);
assert.equal(
  visibleMessageText({
    text: "segue em anexo",
    attachments: [{ name: "CIOP.gp" }],
  }),
  "segue em anexo",
);
assert.equal(visibleMessageText({ text: "[CIOP.gp]" }), undefined);
assert.equal(visibleMessageText({ text: "CIOP.gp" }), "CIOP.gp");
assert.equal(
  groupPreviewText(
    msg("d7", "in", {
      text: "[CIOP.gp]",
      attachments: [{ name: "CIOP.gp", meta: "ZIP · 80 KB" }],
    }),
    normalized,
  ),
  "Sofia: 📎 CIOP.gp",
);

console.log("groupChat: OK");
