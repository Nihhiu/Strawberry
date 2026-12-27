// Testes do modelo puro de pessoas (ligação manual de DMs, avatar, arquivo).
// Corre com: node --test src/lib/people.test.mjs
import assert from "node:assert/strict";
import {
  autoUnarchiveIdsOnNewMessage,
  cleanPeople,
  attachmentCategory,
  collectAttachments,
  groupAttachmentsByCategory,
  isPersonArchived,
  linkConversations,
  newPersonId,
  personAvatarView,
  personDisplayName,
  personOfConversation,
  personPlatformSources,
  personUnread,
  pickPersonConversation,
  renamePerson,
  setPersonAvatar,
  setPersonNote,
  unlinkConversation,
} from "./people.ts";

const conv = (id, overrides = {}) => ({
  id,
  providerId: "acc1",
  accountId: "acc1",
  externalId: id,
  platformId: "whatsapp",
  platformName: "WhatsApp",
  title: id,
  initials: id.slice(0, 2).toUpperCase(),
  tone: "peach",
  kind: "dm",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: "",
  lastAtLabel: "10:00",
  sortKey: 1,
  capabilities: [],
  ...overrides,
});

const mapOf = (list) => new Map(list.map((c) => [c.id, c]));

// --- Ligar duas DMs soltas cria uma pessoa com a primária em primeiro ---------
{
  const a = conv("a", { title: "Ana (WhatsApp)", platformId: "whatsapp" });
  const b = conv("b", { title: "Ana (Telegram)", platformId: "telegram" });
  const byId = mapOf([a, b]);
  const result = linkConversations([], "a", "b", "p1");
  assert.equal(result.changed, true);
  assert.equal(result.personId, "p1");
  assert.deepEqual(result.people, [{ id: "p1", conversationIds: ["a", "b"] }]);
  assert.equal(personDisplayName(result.people[0], byId), "Ana (WhatsApp)");

  // Já na mesma pessoa: no-op.
  const again = linkConversations(result.people, "b", "a", "p2");
  assert.equal(again.changed, false);
  assert.equal(again.personId, "p1");

  // Mesma conversa: no-op.
  assert.equal(linkConversations(result.people, "a", "a", "p3").changed, false);
}

// --- Ligar uma DM solta a uma já ligada: entra na pessoa existente ------------
{
  const people = [{ id: "p1", conversationIds: ["a", "b"], name: "Ana" }];
  // Primária solta (c) + outra ligada (a) → entra na pessoa de a, no fim.
  const r1 = linkConversations(people, "c", "a", "novo");
  assert.equal(r1.changed, true);
  assert.equal(r1.personId, "p1");
  assert.deepEqual(r1.people, [{ id: "p1", conversationIds: ["a", "b", "c"], name: "Ana" }]);

  // Primária ligada (b) + outra solta (d) → acrescenta d à pessoa da primária.
  const r2 = linkConversations(people, "b", "d", "novo");
  assert.equal(r2.personId, "p1");
  assert.deepEqual(r2.people, [{ id: "p1", conversationIds: ["a", "b", "d"], name: "Ana" }]);
}

// --- Fundir duas pessoas: a da conversa primária prevalece --------------------
{
  const people = [
    { id: "p1", conversationIds: ["a", "b"], name: "Ana W", avatar: { kind: "image", dataUrl: "data:image/png;base64,AA" }, note: "nota" },
    { id: "p2", conversationIds: ["c", "d"], name: "Ana T" },
    { id: "p3", conversationIds: ["x"] },
  ];
  const merged = linkConversations(people, "a", "d", "novo");
  assert.equal(merged.personId, "p1");
  assert.deepEqual(merged.people, [
    { id: "p1", conversationIds: ["a", "b", "d", "c"], name: "Ana W", avatar: { kind: "image", dataUrl: "data:image/png;base64,AA" }, note: "nota" },
    { id: "p3", conversationIds: ["x"] },
  ]);
  // A primária também pode vir da segunda pessoa: aí é essa que prevalece.
  const mergedOtherWay = linkConversations(people, "c", "a", "novo");
  assert.equal(mergedOtherWay.personId, "p2");
  assert.deepEqual(mergedOtherWay.people, [
    { id: "p2", conversationIds: ["c", "d", "a", "b"], name: "Ana T" },
    { id: "p3", conversationIds: ["x"] },
  ]);
}

// --- Desassociar --------------------------------------------------------------
{
  const people = [
    { id: "p1", conversationIds: ["a", "b"], avatar: { kind: "conversation", conversationId: "b" } },
    { id: "p2", conversationIds: ["c"] },
  ];
  // b era a origem do avatar: ao sair, o avatar volta a automático.
  assert.deepEqual(unlinkConversation(people, "b"), [
    { id: "p1", conversationIds: ["a"] },
    { id: "p2", conversationIds: ["c"] },
  ]);
  // a não era: o avatar escolhido (b) mantém-se.
  assert.deepEqual(unlinkConversation(people, "a"), [
    { id: "p1", conversationIds: ["b"], avatar: { kind: "conversation", conversationId: "b" } },
    { id: "p2", conversationIds: ["c"] },
  ]);
  // c era a única conversa: a pessoa desaparece.
  assert.deepEqual(unlinkConversation(people, "c"), [
    { id: "p1", conversationIds: ["a", "b"], avatar: { kind: "conversation", conversationId: "b" } },
  ]);
  // Conversa sem pessoa: devolve o mesmo array.
  const same = unlinkConversation(people, "zzz");
  assert.equal(same, people);
}

// --- Nome, nota e avatar ------------------------------------------------------
{
  const base = [{ id: "p1", conversationIds: ["a", "b"] }];
  assert.deepEqual(renamePerson(base, "p1", "  Ana Martins  "), [
    { id: "p1", conversationIds: ["a", "b"], name: "Ana Martins" },
  ]);
  // Vazio volta ao nome automático.
  assert.deepEqual(renamePerson([{ id: "p1", conversationIds: ["a"], name: "X" }], "p1", "   "), [
    { id: "p1", conversationIds: ["a"] },
  ]);
  // Outra pessoa não muda.
  assert.equal(renamePerson(base, "p2", "Z")[0], base[0]);

  assert.deepEqual(setPersonNote(base, "p1", "Prefere WhatsApp"), [
    { id: "p1", conversationIds: ["a", "b"], note: "Prefere WhatsApp" },
  ]);
  assert.deepEqual(setPersonNote([{ id: "p1", conversationIds: ["a"], note: "x" }], "p1", "  "), [
    { id: "p1", conversationIds: ["a"] },
  ]);

  // Avatar de conversa tem de estar ligada.
  assert.deepEqual(setPersonAvatar(base, "p1", { kind: "conversation", conversationId: "b" }), [
    { id: "p1", conversationIds: ["a", "b"], avatar: { kind: "conversation", conversationId: "b" } },
  ]);
  assert.equal(setPersonAvatar(base, "p1", { kind: "conversation", conversationId: "zzz" })[0], base[0]);
  // Imagem: só data URL de imagem dentro do limite.
  const image = { kind: "image", dataUrl: "data:image/webp;base64,AAAA" };
  assert.deepEqual(setPersonAvatar(base, "p1", image)[0].avatar, image);
  assert.equal(setPersonAvatar(base, "p1", { kind: "image", dataUrl: "javascript:alert(1)" })[0], base[0]);
  assert.equal(setPersonAvatar(base, "p1", { kind: "image", dataUrl: "data:image/png;base64," + "A".repeat(1_600_000) })[0], base[0]);
  // null limpa o override.
  const withAvatar = setPersonAvatar(base, "p1", image);
  assert.deepEqual(setPersonAvatar(withAvatar, "p1", null), base);
}

// --- Limpeza na hidratação ----------------------------------------------------
{
  const convs = mapOf([
    conv("a"),
    conv("b"),
    conv("g", { kind: "group" }),
    conv("c"),
    conv("d"),
  ]);
  const raw = [
    // a existe; morto não; g é grupo; repetido; a de novo → fica só [a]
    { id: "p1", conversationIds: ["morto", "a", "g", "a"], name: "  Ana  ", note: "  " },
    // b e c válidos; a já foi reclamada por p1; avatar de conversa fora da lista cai.
    { id: "p2", conversationIds: ["b", "a", "c", "c"], avatar: { kind: "conversation", conversationId: "a" }, note: "ok" },
    // sem conversas válidas → pessoa removida
    { id: "p3", conversationIds: ["morto"] },
    // id repetido → ignorada
    { id: "p2", conversationIds: ["d"] },
    // imagem válida + avatar de conversa ligada
    { id: "p4", conversationIds: ["d"], avatar: { kind: "image", dataUrl: "data:image/jpeg;base64,AA" } },
    { id: "p5", conversationIds: ["e"], avatar: { kind: "conversation", conversationId: "e" } },
    // lixo
    null,
    { id: "", conversationIds: ["a"] },
  ];
  assert.deepEqual(cleanPeople(raw, mapOf([...convs.values(), conv("e")])), [
    { id: "p1", conversationIds: ["a"], name: "Ana" },
    { id: "p2", conversationIds: ["b", "c"], note: "ok" },
    { id: "p4", conversationIds: ["d"], avatar: { kind: "image", dataUrl: "data:image/jpeg;base64,AA" } },
    { id: "p5", conversationIds: ["e"], avatar: { kind: "conversation", conversationId: "e" } },
  ]);
  assert.deepEqual(cleanPeople(null, convs), []);
  assert.deepEqual(cleanPeople(undefined, convs), []);
}

// --- Avatar efetivo: automático = PRIMEIRA ligada (estável, não a mais recente)
{
  const a = conv("a", { initials: "AW", avatarUrl: "https://x/a.png", sortKey: 1 });
  const b = conv("b", { initials: "AT", avatarUrl: "https://x/b.png", tone: "sky", sortKey: 99 });
  const byId = mapOf([a, b]);
  const person = { id: "p1", conversationIds: ["a", "b"] };

  const auto = personAvatarView(person, byId);
  assert.equal(auto.initials, "AW");
  assert.equal(auto.src, "https://x/a.png");
  assert.equal(auto.source.id, "a");

  const fromB = personAvatarView({ ...person, avatar: { kind: "conversation", conversationId: "b" } }, byId);
  assert.equal(fromB.initials, "AT");
  assert.equal(fromB.src, "https://x/b.png");
  assert.equal(fromB.tone, "sky");

  const image = personAvatarView({ ...person, avatar: { kind: "image", dataUrl: "data:image/png;base64,AA" } }, byId);
  assert.equal(image.src, "data:image/png;base64,AA");
  assert.equal(image.initials, "AW");
  assert.equal(image.source.id, "a");

  // Override pendurado numa conversa que já não existe → automático.
  const dangling = personAvatarView({ ...person, conversationIds: ["b"], avatar: { kind: "conversation", conversationId: "a" } }, byId);
  assert.equal(dangling.source.id, "b");
  assert.equal(dangling.src, "https://x/b.png");

  // Badges: uma conversa por plataforma distinta, por ordem de ligação.
  const w1 = conv("w1", { platformId: "whatsapp", platformName: "WhatsApp" });
  const t1 = conv("t1", { platformId: "telegram", platformName: "Telegram" });
  const w2 = conv("w2", { platformId: "whatsapp", platformName: "WhatsApp" });
  const p = { id: "p1", conversationIds: ["w1", "t1", "w2"] };
  assert.deepEqual(personPlatformSources(p, mapOf([w1, t1, w2])).map((c) => c.id), ["w1", "t1"]);
}

// --- Contagens e escolha da conversa a abrir ----------------------------------
{
  const list = [
    conv("old", { unread: 3, sortKey: 10 }),
    conv("new", { unread: 0, sortKey: 30 }),
    conv("older", { unread: 1, sortKey: 20 }),
  ];
  assert.equal(personUnread(list), 4);
  // Não-lida mais recente primeiro; sem não-lidas, a mais recente.
  assert.equal(pickPersonConversation(list).id, "older");
  assert.equal(pickPersonConversation(list.filter((c) => c.unread === 0)).id, "new");
  assert.equal(pickPersonConversation([]), null);
}

// --- Arquivar pessoa + auto-desarquivar ---------------------------------------
{
  const convs = mapOf([conv("a"), conv("b"), conv("solo"), conv("other", { archived: true })]);
  const people = [{ id: "p1", conversationIds: ["a", "b"] }];
  // Pessoa arquivada = todas as ligadas com override true.
  assert.equal(isPersonArchived(people[0], convs, { a: true, b: true }), true);
  assert.equal(isPersonArchived(people[0], convs, { a: true }), false);
  assert.equal(isPersonArchived(people[0], convs, { a: true, b: false }), false);

  // Mensagem nova numa conversa da pessoa arquivada → desarquiva a pessoa toda.
  assert.deepEqual(autoUnarchiveIdsOnNewMessage(people, "a", { a: true, b: true, x: true }), ["a", "b"]);
  // A arquivada individualmente (a pessoa não está toda arquivada) → só ela.
  assert.deepEqual(autoUnarchiveIdsOnNewMessage(people, "a", { a: true, b: false }), ["a"]);
  assert.deepEqual(autoUnarchiveIdsOnNewMessage(people, "b", { a: true, b: false }), []);
  // Conversa sem override true → nada (mesmo que a irmã esteja arquivada).
  assert.deepEqual(autoUnarchiveIdsOnNewMessage(people, "a", { b: true }), []);
  // Conversa fora de pessoas: só ela.
  assert.deepEqual(autoUnarchiveIdsOnNewMessage(people, "solo", { solo: true, a: true }), ["solo"]);
  assert.deepEqual(autoUnarchiveIdsOnNewMessage(people, "solo", {}), []);
}

// --- Anexos agregados (mais recentes primeiro) --------------------------------
{
  const messages = {
    a: [
      { id: "m1", conversationId: "a", ts: 100, text: "", status: "received", attachments: [{ name: "old.png", meta: "PNG · 1 KB", kind: "image" }] },
      { id: "m2", conversationId: "a", ts: 300, text: "", status: "sent", attachments: [{ name: "doc.pdf", meta: "PDF · 2 KB" }, { name: "pic.jpg", meta: "JPG · 3 KB", kind: "image" }] },
      { id: "m3", conversationId: "a", ts: 900, deleted: true, text: "", status: "received", attachments: [{ name: "gone.png", meta: "PNG", kind: "image" }] },
      { id: "m4", conversationId: "a", ts: 500, text: "sem anexos", status: "received" },
    ],
    b: [
      { id: "n1", conversationId: "b", ts: 200, text: "", status: "received", attachments: [{ name: "mid.webp", meta: "WEBP", kind: "image" }] },
      { id: "n2", conversationId: "b", ts: 50, text: "", status: "received", attachments: [{ name: "old2.txt", meta: "TXT" }] },
    ],
  };
  const files = collectAttachments(messages, ["a", "b"]);
  assert.deepEqual(
    files.map((f) => f.attachment.name),
    ["doc.pdf", "pic.jpg", "mid.webp", "old.png", "old2.txt"],
  );
  assert.equal(files[0].conversationId, "a");
  assert.equal(files[0].messageId, "m2");
  assert.equal(files[0].key, "a:m2:0");
  assert.equal(files[1].key, "a:m2:1");
  // Sem timestamp: mais tarde na leitura primeiro, conversas pela ordem pedida.
  const undated = collectAttachments(
    {
      a: [{ id: "u1", conversationId: "a", text: "", status: "received", attachments: [{ name: "u1.png", meta: "" }] }],
      b: [{ id: "u2", conversationId: "b", text: "", status: "received", attachments: [{ name: "u2.png", meta: "" }] }],
    },
    ["a", "b"],
  );
  assert.deepEqual(undated.map((f) => f.attachment.name), ["u2.png", "u1.png"]);
  // Só conversas pedidas; ids repetidos não duplicam anexos.
  assert.deepEqual(collectAttachments(messages, ["b"]).map((f) => f.attachment.name), ["mid.webp", "old2.txt"]);
  assert.equal(collectAttachments(messages, ["a", "a"]).length, 3);
  assert.deepEqual(collectAttachments(messages, ["zzz"]), []);
}

// --- Categoria de apresentação (separador «Ficheiros») -------------------------
{
  // Caso real do ecrã: vídeo/voz/imagem/sticker todos com kind da bridge.
  assert.equal(attachmentCategory({ name: "anexo Signal", meta: "MP4", kind: "video", mimeType: "video/mp4" }), "video");
  assert.equal(attachmentCategory({ name: "voice-note.webm", meta: "WEBM", kind: "voice", mimeType: "audio/webm" }), "audio");
  assert.equal(attachmentCategory({ name: "image WhatsApp", meta: "JPEG", kind: "image", mimeType: "image/jpeg" }), "image");
  assert.equal(attachmentCategory({ name: "video WhatsApp", meta: "MP4", kind: "video", mimeType: "video/mp4" }), "video");
  assert.equal(attachmentCategory({ name: "sticker WhatsApp", meta: "WEBP", kind: "sticker", mimeType: "image/webp" }), "sticker");
  // Sticker de vídeo continua sticker (não vídeo).
  assert.equal(attachmentCategory({ name: "s.webm", meta: "", kind: "sticker", mimeType: "video/webm" }), "sticker");
  // Sem kind: manda o mimeType (como na bolha).
  assert.equal(attachmentCategory({ name: "a", meta: "", mimeType: "audio/ogg" }), "audio");
  assert.equal(attachmentCategory({ name: "a", meta: "", mimeType: "video/quicktime" }), "video");
  assert.equal(attachmentCategory({ name: "a", meta: "", mimeType: "image/png" }), "image");
  // Sem kind utilizável nem mime reconhecível: ficheiro genérico.
  assert.equal(attachmentCategory({ name: "doc.pdf", meta: "PDF" }), "file");
  assert.equal(attachmentCategory({ name: "doc.pdf", meta: "PDF", kind: "file", mimeType: "application/pdf" }), "file");

  const grouped = groupAttachmentsByCategory([
    { key: "1", conversationId: "a", messageId: "m1", ts: 3, attachment: { name: "v.mp4", meta: "", kind: "video" } },
    { key: "2", conversationId: "a", messageId: "m2", ts: 2, attachment: { name: "i.jpg", meta: "", kind: "image" } },
    { key: "3", conversationId: "a", messageId: "m3", ts: 1, attachment: { name: "v2.mp4", meta: "", mimeType: "video/mp4" } },
  ]);
  assert.deepEqual(grouped.video.map((f) => f.attachment.name), ["v.mp4", "v2.mp4"]);
  assert.deepEqual(grouped.image.map((f) => f.attachment.name), ["i.jpg"]);
  assert.deepEqual(grouped.audio, []);
  assert.deepEqual(grouped.sticker, []);
  assert.deepEqual(grouped.file, []);
}

// --- Id novo ------------------------------------------------------------------
{
  const existing = [{ id: "person-fixo", conversationIds: ["a"] }];
  const id = newPersonId(existing);
  assert.equal(id.startsWith("person-"), true);
  assert.notEqual(id, "person-fixo");
  assert.equal(personOfConversation(existing, "a").id, "person-fixo");
  assert.equal(personOfConversation(existing, "b"), undefined);
}

console.log("people: OK");
