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
