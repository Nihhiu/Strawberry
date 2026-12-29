import assert from "node:assert/strict";
import {
  mentionDirectory,
  mentionLabel,
  resolveMention,
  splitMentions,
} from "./mentions.ts";
import {
  resolveTypingActors,
  typingLabelFor,
} from "./groupChat.ts";

// --- splitMentions ---------------------------------------------------------
assert.deepEqual(splitMentions("tanto peso @252466817962215"), [
  { kind: "text", text: "tanto peso " },
  { kind: "mention", text: "@252466817962215", handle: "252466817962215" },
]);
assert.deepEqual(splitMentions("sem tags aqui"), [{ kind: "text", text: "sem tags aqui" }]);
// e-mails e handles colados a palavras não são tags
assert.deepEqual(splitMentions("contacto ana@exemplo.com"), [
  { kind: "text", text: "contacto ana@exemplo.com" },
]);
assert.deepEqual(splitMentions("(ver @ana)"), [
  { kind: "text", text: "(ver " },
  { kind: "mention", text: "@ana", handle: "ana" },
  { kind: "text", text: ")" },
]);
// pontuação final fica fora da tag
assert.deepEqual(splitMentions("olá @252466817962215."), [
  { kind: "text", text: "olá " },
  { kind: "mention", text: "@252466817962215", handle: "252466817962215" },
  { kind: "text", text: "." },
]);

// --- resolveMention --------------------------------------------------------
const members = [
  {
    id: "252466817962215@s.whatsapp.net",
    name: "Ana Martins",
    initials: "AM",
    tone: "peach",
    role: "admin",
    isSelf: false,
  },
  { id: "+351910000002", name: "Bruno Silva", initials: "BS", tone: "mint", isSelf: false },
  { id: "self", name: "Eu", initials: "EU", tone: "berry", isSelf: true },
];
const anaByDigits = resolveMention("252466817962215", members);
assert.equal(anaByDigits?.name, "Ana Martins", "resolve pelo user part do JID");
assert.equal(resolveMention("252466817962215@s.whatsapp.net", members)?.name, "Ana Martins");
assert.equal(resolveMention("+351910000002", members)?.name, "Bruno Silva");
assert.equal(resolveMention("351910000002", members)?.name, "Bruno Silva", "dígitos sem +");
assert.equal(resolveMention("bruno", members)?.name, "Bruno Silva", "primeiro nome");
assert.equal(resolveMention("desconhecido", members), undefined);
assert.equal(mentionLabel("252466817962215", anaByDigits), "@Ana");
assert.equal(mentionLabel("999999999", undefined), "@999999999");

// --- mentionDirectory ------------------------------------------------------
const dm = {
  id: "acc:wa:351910000002",
  providerId: "wa",
  accountId: "acc",
  externalId: "351910000002@s.whatsapp.net",
  platformId: "whatsapp",
  platformName: "WhatsApp",
  title: "Bruno WA",
  initials: "BW",
  kind: "dm",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: "",
  lastAtLabel: "",
  sortKey: 0,
  capabilities: [],
};
const directory = mentionDirectory(
  [members[0]],
  [dm, { ...dm, id: "acc:wa:hidden", externalId: "351910000099@s.whatsapp.net" }],
  ["acc:wa:hidden"],
);
assert.deepEqual(directory.map((m) => m.name), ["Ana Martins", "Bruno WA"]);
assert.equal(resolveMention("351910000002", directory)?.name, "Bruno WA");

// --- aliases PN/LID, self e labels (contrato WhatsApp) ---------------------
const waMembers = [
  {
    id: "351900000001@s.whatsapp.net",
    name: "Ana Martins",
    initials: "AM",
    tone: "peach",
    isSelf: false,
    nameSource: "contact",
    aliases: ["351900000001@s.whatsapp.net", "97371337810077@lid"],
  },
  {
    id: "351900000002@s.whatsapp.net",
    name: "Bruno Costa",
    initials: "BC",
    tone: "mint",
    isSelf: false,
    nameSource: "profile",
    aliases: ["351900000002@s.whatsapp.net", "111222333444555@lid"],
  },
  {
    id: "351900000099@s.whatsapp.net",
    name: "Eu Próprio",
    initials: "EP",
    tone: "berry",
    isSelf: true,
    nameSource: "contact",
    aliases: ["351900000099@s.whatsapp.net", "999888777666555@lid"],
  },
];
// LID no texto resolve para o membro canónico (PN), com nome próprio.
assert.equal(resolveMention("97371337810077", waMembers)?.name, "Ana Martins");
assert.equal(resolveMention("97371337810077@lid", waMembers)?.name, "Ana Martins");
assert.equal(resolveMention("111222333444555", waMembers)?.name, "Bruno Costa");
// PN/número continuam a resolver.
assert.equal(resolveMention("351900000002", waMembers)?.name, "Bruno Costa");
assert.equal(
  resolveMention("351900000002@s.whatsapp.net", waMembers)?.name,
  "Bruno Costa",
);
// Menção ao próprio utilizador (isSelf) via alias LID.
const selfMention = resolveMention("999888777666555", waMembers);
assert.equal(selfMention?.isSelf, true);
assert.equal(selfMention?.name, "Eu Próprio");
// Labels: primeiro nome do membro resolvido (nunca o ID); handle só sem membro.
assert.equal(mentionLabel("97371337810077", resolveMention("97371337810077", waMembers)), "@Ana");
assert.equal(mentionLabel("111222333444555", resolveMention("111222333444555", waMembers)), "@Bruno");
assert.equal(mentionLabel("999888777666555", selfMention), "@Eu");
assert.equal(mentionLabel("999999999", undefined), "@999999999");
assert.equal(
  mentionLabel("abc", { id: "x", name: "?", initials: "?", tone: "peach", isSelf: false }),
  "@abc",
);
assert.equal(
  mentionLabel("97371337810077", { ...waMembers[1], name: " " }),
  "@97371337810077",
  "membro sem nome cai no handle",
);
assert.equal(
  mentionLabel("351900000099", { ...waMembers[0], name: "@nihhiu", isSelf: true }),
  "@nihhiu",
  "nome escolhido com @ não duplica o prefixo",
);

// mentionDirectory preserva aliases/nameSource e não duplica DMs por alias.
const waDirectory = mentionDirectory(
  waMembers,
  [
    { ...dm, id: "acc:wa:ana-lid", externalId: "97371337810077@lid", title: "Ana LID" },
    { ...dm, id: "acc:wa:self", externalId: "351900000099@s.whatsapp.net", title: "Eu DM" },
    { ...dm, id: "acc:wa:hidden", externalId: "555555555@lid", title: "Oculta" },
  ],
  ["acc:wa:hidden"],
);
assert.equal(waDirectory.length, 3);
assert.deepEqual(waDirectory[0].aliases, waMembers[0].aliases);
assert.equal(waDirectory[0].nameSource, "contact");
assert.equal(waDirectory[1].nameSource, "profile");
assert.equal(resolveMention("97371337810077", waDirectory)?.name, "Ana Martins");
assert.equal(resolveMention("111222333444555", waDirectory)?.name, "Bruno Costa");
assert.equal(resolveMention("999888777666555", waDirectory)?.isSelf, true);

// DM sozinha no diretório: aliases vazios, sem nameSource inventado.
const dmOnlyDirectory = mentionDirectory([], [dm]);
assert.deepEqual(dmOnlyDirectory[0].aliases, []);
assert.equal(dmOnlyDirectory[0].nameSource, undefined);

// --- typing helpers --------------------------------------------------------
const typers = resolveTypingActors(
  [
    { id: "252466817962215:3@s.whatsapp.net", name: "Ana M." },
    { id: "self", name: "Eu" },
    { id: "252466817962215@s.whatsapp.net" },
    { id: "351910000002", name: "Bruno" },
  ],
  members,
);
assert.deepEqual(typers.map((m) => m.name), ["Ana M.", "Bruno"], "canonicaliza JID, ignora self e deduplica");
assert.equal(typers[0].role, "admin", "herda cargo do membro do grupo");

assert.equal(
  typingLabelFor([typers[0]], (key, vars) =>
    key === "chat.typingOne" ? `${vars.name} está a escrever` : key,
  ),
  "Ana está a escrever",
);
assert.equal(
  typingLabelFor(typers, (key, vars) =>
    key === "chat.typingTwo" ? `${vars.first} e ${vars.second} estão a escrever` : key,
  ),
  "Ana e Bruno estão a escrever",
);

console.log("mentions + typing helpers: OK");
