// Testes das linhas da sidebar (pessoas + conversas soltas) e contagens.
// Corre com: node --test src/lib/sidebarRows.test.mjs
import assert from "node:assert/strict";
import { INBOX_MAX_ROWS, INBOX_WINDOW_MS } from "./inboxWindow.ts";
import {
  selectSidebarCounts,
  selectSidebarFilterCounts,
  selectSidebarRows,
} from "./sidebarRows.ts";
import {
  buildSpaceIndex,
  spaceKeyOf,
  sortSpaceGroups,
} from "./spaces.ts";

// NOW pequeno: os sortKeys dos fixtures (1..60) ficam dentro da janela de 30
// dias; conversas antigas usam `oldKey`.
const NOW = 10_000;
const oldKey = (offset = 0) => NOW - INBOX_WINDOW_MS - 1 - offset;

const conv = (id, overrides = {}) => ({
  id,
  providerId: "acc1",
  accountId: "acc1",
  externalId: id,
  platformId: "whatsapp",
  platformName: "WhatsApp",
  title: id,
  initials: id.slice(0, 2).toUpperCase(),
  kind: "dm",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: `preview ${id}`,
  lastAtLabel: "10:00",
  sortKey: 1,
  capabilities: [],
  ...overrides,
});

const run = (overrides = {}) =>
  selectSidebarRows({
    conversations: [],
    people: [],
    view: "inbox",
    query: "",
    filter: "all",
    now: NOW,
    ...overrides,
  });

const flat = (groups) => [
  ...groups.Today,
  ...groups.Yesterday,
  ...groups.Earlier,
];
const ids = (rows) =>
  rows.map((r) =>
    r.kind === "person"
      ? `p:${r.personId}`
      : r.kind === "space"
        ? `c:${r.spaceId}`
        : r.conversation.id,
  );

// --- Sem pessoas: igual às conversas, cada uma na sua linha -------------------
{
  const list = [
    conv("old", { sortKey: 10, groupLabel: "Earlier" }),
    conv("mid", { sortKey: 20, groupLabel: "Yesterday" }),
    conv("new", { sortKey: 30, unread: 2 }),
    conv("grp", { kind: "group", sortKey: 25, unread: 0 }),
    conv("arch", { archived: true, sortKey: 40 }),
  ];
  const { groups, unreadCount } = run({ conversations: list });
  assert.deepEqual(ids(groups.Today), ["new", "grp"]);
  assert.deepEqual(ids(groups.Yesterday), ["mid"]);
  assert.deepEqual(ids(groups.Earlier), ["old"]);
  assert.deepEqual(ids(groups.Archived), []);
  assert.equal(unreadCount, 1);
  // Sem pesquisa a secção Arquivados fica vazia; na vista Arquivo aparece.
  assert.deepEqual(ids(run({ conversations: list, view: "archive" }).groups.Today), ["arch"]);
}

// --- Pessoa: uma linha, não-lidas agregadas, preview/hora do mais recente ----
{
  const list = [
    conv("wa", { title: "Ana (WhatsApp)", platformId: "whatsapp", unread: 2, sortKey: 30, lastPreview: "oi", lastAtLabel: "10:30" }),
    conv("tg", { title: "Ana (Telegram)", platformId: "telegram", platformName: "Telegram", unread: 1, sortKey: 10, lastPreview: "old", lastAtLabel: "09:00", groupLabel: "Yesterday" }),
    conv("t", { title: "Telegram", groupLabel: "Yesterday" }),
    conv("solo", { title: "Sofia", unread: 4, sortKey: 20 }),
  ];
  const people = [{ id: "p1", conversationIds: ["tg", "wa"] }];
  const { groups } = run({ conversations: list, people });
  // A linha da pessoa aparece na posição do membro mais recente (sortKey 30).
  assert.deepEqual(ids(groups.Today), ["p:p1", "solo"]);
  assert.deepEqual(ids(groups.Yesterday), ["t"]);

  const row = groups.Today[0];
  assert.equal(row.kind, "person");
  assert.equal(row.name, "Ana (Telegram)"); // nome automático = PRIMEIRA ligada
  assert.equal(row.primary.id, "wa");
  assert.equal(row.unread, 3);
  assert.equal(row.muted, false);
  assert.equal(row.archived, false);
  // Membros representados por ordem de atividade.
  assert.deepEqual(row.members.map((c) => c.id), ["wa", "tg"]);
  // Badges: uma por plataforma distinta, pela ordem de ligação.
  assert.deepEqual(row.platforms.map((c) => c.platformId), ["telegram", "whatsapp"]);
  // Avatar automático = primeira ligada (tg), estável.
  assert.equal(row.avatar.source.id, "tg");
  // Abrir: não-lida mais recente.
  assert.equal(row.openTarget.id, "wa");

  // Nome personalizado.
  const named = run({ conversations: list, people: [{ id: "p1", conversationIds: ["tg", "wa"], name: "Ana M." }] });
  assert.equal(named.groups.Today[0].name, "Ana M.");
}

// --- Abrir pessoa sem não-lidas: a mais recente -------------------------------
{
  const list = [
    conv("a", { sortKey: 10, unread: 0 }),
    conv("b", { sortKey: 20, unread: 0 }),
    conv("c", { sortKey: 30, unread: 5 }),
  ];
  const people = [{ id: "p1", conversationIds: ["a", "b"] }];
  const { groups } = run({ conversations: list, people });
  const row = groups.Today.find((r) => r.kind === "person");
  assert.equal(row.openTarget.id, "b");
  // Silenciar: só quando todos os membros representados estão silenciados.
  const silent = run({ conversations: list, people, mutedIds: ["a", "b"] });
  assert.equal(silent.groups.Today.find((r) => r.kind === "person").muted, true);
  const half = run({ conversations: list, people, mutedIds: ["a"] });
  assert.equal(half.groups.Today.find((r) => r.kind === "person").muted, false);
}

// --- Pesquisa: nome da pessoa + títulos/handles das ligadas -------------------
{
  const list = [
    conv("wa", { title: "Ana", subtitle: "Ana W", lastPreview: "combinado", sortKey: 30 }),
    conv("tg", { title: "@anamartins", subtitle: "@anamartins", platformId: "telegram", platformName: "Telegram", lastPreview: "ok", sortKey: 10 }),
    conv("other", { title: "Rui", lastPreview: "fala com a Ana", sortKey: 20 }),
    conv("arch", { title: "@anamartins old", archived: true, sortKey: 5 }),
  ];
  const people = [{ id: "p1", conversationIds: ["wa", "tg"] }];
  // Handle da conversa ligada (mesmo não sendo a mais recente) encontra a pessoa.
  const byHandle = run({ conversations: list, people, query: "@anamartins" });
  assert.deepEqual(ids(byHandle.groups.Today), ["p:p1"]);
  assert.deepEqual(byHandle.groups.Yesterday, []);
  // Título de qualquer ligada.
  assert.deepEqual(ids(run({ conversations: list, people, query: "ana" }).groups.Today), ["p:p1", "other"]);
  // Nome personalizado.
  const named = [{ id: "p1", conversationIds: ["wa", "tg"], name: "Chefe" }];
  assert.deepEqual(ids(run({ conversations: list, people: named, query: "chefe" }).groups.Today), ["p:p1"]);
  assert.deepEqual(ids(run({ conversations: list, people: named, query: "@anamartins" }).groups.Today), ["p:p1"]);
  // O preview sozinho não chega para linhas de pessoa (só para conversas soltas).
  assert.deepEqual(ids(run({ conversations: list, people, query: "combinado" }).groups.Today), []);
  assert.deepEqual(ids(run({ conversations: list, people, query: "fala com" }).groups.Today), ["other"]);
  // Secção Arquivados da pesquisa: pessoa arquivada aparece como UMA linha.
  const archList = [
    ...list,
    conv("arch2", { title: "Ana arquivada", archived: true, groupLabel: "Earlier", sortKey: 4 }),
  ];
  const searchArch = run({
    conversations: archList,
    people: [{ id: "p1", conversationIds: ["wa", "tg"] }, { id: "parch", conversationIds: ["arch", "arch2"] }],
    query: "anamartins",
  });
  assert.deepEqual(ids(searchArch.groups.Today), ["p:p1"]);
  // arch/arch2 não contêm "anamartins" no título? "arch" = "@anamartins old" e "arch2" = "Ana arquivada":
  // a pessoa parch tem o handle numa das ligadas → uma linha só.
  assert.deepEqual(ids(searchArch.groups.Archived), ["p:parch"]);
  assert.equal(searchArch.groups.Archived.length, 1);
}

// --- Vista Arquivo: pessoa arquivada = UMA linha ------------------------------
{
  const list = [
    conv("a1", { archived: true, sortKey: 30, groupLabel: "Yesterday" }),
    conv("a2", { archived: true, sortKey: 10, groupLabel: "Earlier" }),
    conv("live", { sortKey: 40 }),
    conv("solo", { archived: true, sortKey: 20, groupLabel: "Today" }),
  ];
  const people = [{ id: "p1", conversationIds: ["a2", "a1"] }];
  const { groups, unreadCount } = run({ conversations: list, view: "archive", people });
  assert.deepEqual(ids(groups.Yesterday), ["p:p1"]);
  assert.deepEqual(ids(groups.Today), ["solo"]);
  assert.equal(groups.Today.length + groups.Yesterday.length + groups.Earlier.length, 2);
  const row = groups.Yesterday[0];
  assert.equal(row.archived, true);
  assert.equal(row.primary.id, "a1");
  assert.equal(row.openTarget.id, "a1");
  assert.equal(unreadCount, 0);
  // Pesquisa no Arquivo: nome/título da pessoa.
  const q = run({ conversations: list, view: "archive", people, query: "a2" });
  assert.deepEqual(ids(q.groups.Yesterday), ["p:p1"]);
  assert.deepEqual(ids(q.groups.Today), []);
  // Arquivadas individuais de uma pessoa com outra ativa: a vista Arquivo
  // mostra só os membros arquivados, na mesma linha da pessoa.
  const mixed = run({
    conversations: [
      conv("wa", { archived: false, sortKey: 30 }),
      conv("tg", { archived: true, sortKey: 20 }),
    ],
    view: "archive",
    people: [{ id: "p1", conversationIds: ["wa", "tg"] }],
  });
  assert.deepEqual(ids(mixed.groups.Today), ["p:p1"]);
  assert.deepEqual(mixed.groups.Today[0].members.map((c) => c.id), ["tg"]);
  assert.equal(mixed.groups.Today[0].allMembers.length, 2);
}

// --- Pessoa parcialmente arquivada: no Inbox só os membros ativos ------------
{
  const list = [
    conv("wa", { archived: false, unread: 1, sortKey: 30, lastPreview: "ativo" }),
    conv("tg", { title: "Telegram", archived: true, unread: 9, sortKey: 40, lastPreview: "arquivado" }),
    conv("both1", { archived: true, sortKey: 50 }),
    conv("both2", { archived: true, sortKey: 60 }),
  ];
  const people = [
    { id: "p1", conversationIds: ["wa", "tg"] },
    { id: "p2", conversationIds: ["both1", "both2"] },
  ];
  const inbox = run({ conversations: list, people });
  assert.deepEqual(ids(inbox.groups.Today), ["p:p1"]);
  const row = inbox.groups.Today[0];
  assert.deepEqual(row.members.map((c) => c.id), ["wa"]);
  assert.equal(row.unread, 1);
  assert.equal(row.primary.lastPreview, "ativo");
  assert.equal(row.allMembers.length, 2);
  // Pesquisa: a parte arquivada aparece na secção Arquivados como uma linha
  // (título de uma conversa ligada, mesmo arquivada).
  const q = run({ conversations: list, people, query: "telegram" });
  assert.deepEqual(ids(q.groups.Archived), ["p:p1"]);
  assert.deepEqual(q.groups.Archived[0].members.map((c) => c.id), ["tg"]);
  // O preview sozinho não encontra a pessoa.
  assert.deepEqual(ids(run({ conversations: list, people, query: "arquivado" }).groups.Archived), []);
}

// --- Vista Pessoas: pessoas + DMs soltas (sem grupos) -------------------------
{
  const list = [
    conv("wa", { sortKey: 30 }),
    conv("tg", { sortKey: 10, platformId: "telegram", platformName: "Telegram" }),
    conv("solo", { sortKey: 20 }),
    conv("grp", { kind: "group", sortKey: 40 }),
    conv("arch", { archived: true, sortKey: 50 }),
  ];
  const { groups } = run({ conversations: list, people: [{ id: "p1", conversationIds: ["wa", "tg"] }], view: "people" });
  assert.deepEqual(ids(groups.Today), ["p:p1", "solo"]);
}

// --- Vista Agendadas: membros com agendado, próxima hora ----------------------
{
  const list = [conv("wa", { sortKey: 30 }), conv("tg", { sortKey: 10 }), conv("solo", { sortKey: 20 }), conv("grp", { kind: "group", sortKey: 40 })];
  const people = [{ id: "p1", conversationIds: ["wa", "tg"] }];
  const scheduledIds = new Set(["tg", "solo"]);
  const scheduledByConversation = new Map([["tg", 5000], ["solo", 2000]]);
  const { groups } = run({ conversations: list, people, view: "scheduled", scheduledIds, scheduledByConversation });
  // Só tg está agendada → a linha da pessoa mostra apenas tg (na posição de tg).
  assert.deepEqual(ids(groups.Today), ["solo", "p:p1"]);
  assert.deepEqual(ids(groups.Yesterday), []);
  const row = groups.Today[1];
  assert.deepEqual(row.members.map((c) => c.id), ["tg"]);
  assert.equal(row.nextScheduledAt, 5000);
  assert.equal(groups.Today[0].nextScheduledAt, 2000);
  // Com as duas agendadas, a hora é a mais cedo e a linha passa para a frente.
  const both = run({
    conversations: list,
    people,
    view: "scheduled",
    scheduledIds: new Set(["tg", "wa", "solo"]),
    scheduledByConversation: new Map([["tg", 9000], ["wa", 7000], ["solo", 8000]]),
  });
  const personRow = both.groups.Today[0];
  assert.equal(personRow.kind, "person");
  assert.equal(personRow.nextScheduledAt, 7000);
  assert.deepEqual(personRow.members.map((c) => c.id), ["wa", "tg"]);
}

// --- Filtro «Não lidos» e por provedor ---------------------------------------
{
  const list = [
    conv("wa", { platformId: "whatsapp", unread: 0, sortKey: 30 }),
    conv("tg", { platformId: "telegram", platformName: "Telegram", unread: 2, sortKey: 20 }),
    conv("solo", { platformId: "whatsapp", unread: 1, sortKey: 10 }),
    conv("grp", { kind: "group", platformId: "telegram", unread: 3, sortKey: 40 }),
  ];
  const people = [{ id: "p1", conversationIds: ["wa", "tg"] }];
  const unread = run({ conversations: list, people, filter: "unread" });
  // A pessoa entra pelas não-lidas agregadas (tg), mesmo com wa lida.
  assert.deepEqual(ids(unread.groups.Today), ["grp", "p:p1", "solo"]);
  const unreadRow = unread.groups.Today[1];
  assert.equal(unreadRow.unread, 2);
  assert.deepEqual(unreadRow.members.map((c) => c.id), ["tg"]);

  // Filtro por provedor: só os membros desse provedor representam a pessoa.
  const tgOnly = run({ conversations: list, people, providerId: "telegram" });
  assert.deepEqual(ids(tgOnly.groups.Today), ["grp", "p:p1"]);
  const tgRow = tgOnly.groups.Today[1];
  assert.deepEqual(tgRow.members.map((c) => c.id), ["tg"]);
  assert.equal(tgRow.unread, 2);
  assert.equal(tgRow.primary.id, "tg");
  // Badges continuam a mostrar todas as plataformas ligadas.
  assert.deepEqual(tgRow.platforms.map((c) => c.platformId), ["whatsapp", "telegram"]);

  const waOnly = run({ conversations: list, people, providerId: "whatsapp" });
  assert.deepEqual(ids(waOnly.groups.Today), ["p:p1", "solo"]);
}

// --- Pessoas órfãs / grupos nunca ligam ----------------------------------------
{
  const list = [conv("a", { sortKey: 10 }), conv("g", { kind: "group", sortKey: 20 })];
  // Pessoa que referencia um grupo ou ids inexistentes é ignorada.
  const { groups } = run({ conversations: list, people: [{ id: "p1", conversationIds: ["g", "zzz"] }] });
  assert.deepEqual(ids(groups.Today), ["g", "a"]);
}

// --- Contagens da navegação -----------------------------------------------------
{
  const list = [
    conv("wa", { unread: 2, sortKey: 30 }),
    conv("tg", { unread: 1, sortKey: 20, platformId: "telegram" }),
    conv("solo", { unread: 4, sortKey: 10 }),
    conv("grp", { kind: "group", unread: 5, sortKey: 15 }),
    conv("archP1", { archived: true, unread: 3 }),
    conv("archP2", { archived: true, sortKey: 5 }),
    conv("archSolo", { archived: true }),
  ];
  const people = [
    { id: "p1", conversationIds: ["wa", "tg"] },
    { id: "p2", conversationIds: ["archP1", "archP2"] },
  ];
  const counts = selectSidebarCounts({
    conversations: list,
    people,
    scheduledMessages: [{ conversationId: "wa" }, { conversationId: "wa" }, { conversationId: "tg" }, { conversationId: "archSolo" }],
  });
  assert.deepEqual(counts, { inbox: 12, people: 2, scheduled: 3, archive: 2 });
}

// --- Contagens do menu de filtro (linhas, não conversas) ----------------------
{
  const list = [
    conv("wa", { platformId: "whatsapp", unread: 1, sortKey: 30 }),
    conv("tg", { platformId: "telegram", platformName: "Telegram", unread: 0, sortKey: 20 }),
    conv("solo", { platformId: "whatsapp", unread: 0, sortKey: 10 }),
    conv("grp", { kind: "group", platformId: "telegram", platformName: "Telegram", unread: 2, sortKey: 40 }),
    conv("arch", { archived: true, platformId: "whatsapp", unread: 9 }),
  ];
  const counts = selectSidebarFilterCounts({
    conversations: list,
    people: [{ id: "p1", conversationIds: ["wa", "tg"] }],
    now: NOW,
  });
  // 3 linhas ativas: pessoa (wa+tg), grupo (telegram), solo (whatsapp).
  assert.equal(counts.all, 3);
  assert.equal(counts.unread, 2);
  const byId = Object.fromEntries(counts.providers.map((p) => [p.id, p.count]));
  assert.deepEqual(byId, { whatsapp: 2, telegram: 2 });
  assert.equal(counts.providers[0].name.length > 0, true);
  assert.equal(counts.providers[0].color.startsWith("var(") || counts.providers[0].color.startsWith("#"), true);
}

// --- Janela de atividade do Inbox (30 dias) ---------------------------------
{
  const list = [
    conv("recent", { sortKey: NOW - 5 }),
    conv("oldUnread", { unread: 2, sortKey: oldKey(20), groupLabel: "Earlier" }),
    conv("selectedOld", { sortKey: oldKey(30), groupLabel: "Earlier" }),
    conv("oldRead", { sortKey: oldKey(10), groupLabel: "Earlier" }),
    conv("archOld", { archived: true, sortKey: oldKey(40), groupLabel: "Earlier" }),
  ];
  const inbox = run({ conversations: list, selectedId: "selectedOld" });
  assert.deepEqual(ids(inbox.groups.Today), ["recent"]);
  // Não-lida antiga e a selecionada ficam; a lida antiga sai do Inbox.
  assert.deepEqual(ids(inbox.groups.Earlier), ["oldUnread", "selectedOld"]);
  assert.deepEqual(ids(inbox.groups.Archived), []);
  assert.deepEqual(ids(run({ conversations: list }).groups.Earlier), ["oldUnread"]);

  // Pessoa antiga sem não-lidas/seleção também sai.
  const people = [{ id: "p1", conversationIds: ["oldRead"] }];
  const withOldPerson = run({ conversations: list, people });
  assert.deepEqual(ids(flat(withOldPerson.groups)), ["recent", "oldUnread"]);
  assert.equal(flat(withOldPerson.groups).some((r) => r.kind === "person"), false);

  // Vista Arquivo, Agendadas e Pessoas ignoram a janela.
  assert.deepEqual(ids(run({ conversations: list, view: "archive" }).groups.Earlier), ["archOld"]);
  assert.deepEqual(
    ids(run({ conversations: list, view: "scheduled", scheduledIds: new Set(["oldRead"]) }).groups.Earlier),
    ["oldRead"],
  );
  const pplAll = [...run({ conversations: list, view: "people" }).groups.Earlier];
  assert.equal(pplAll.length, 3);
}

// --- Limite de 50 linhas (pessoa = 1 linha) e não-lidas sempre ---------------
{
  const list = [];
  for (let i = 0; i < 55; i++) list.push(conv(`c${i}`, { sortKey: NOW - 100 - i }));
  // Pessoa com duas conversas muito recentes conta como UMA linha.
  list.push(conv("pwa", { sortKey: NOW - 1, title: "Ana" }));
  list.push(conv("ptg", { sortKey: NOW - 2, title: "Ana TG", platformId: "telegram", platformName: "Telegram" }));
  list.push(conv("oldUnread", { sortKey: oldKey(), unread: 1, groupLabel: "Earlier" }));
  list.push(conv("oldRead", { sortKey: oldKey(5), groupLabel: "Earlier" }));
  const people = [{ id: "p1", conversationIds: ["pwa", "ptg"] }];
  const { groups } = run({ conversations: list, people });
  const all = flat(groups);
  assert.equal(all.length, INBOX_MAX_ROWS + 1); // 50 recentes + 1 não-lida antiga
  assert.equal(all.filter((r) => r.kind === "person").length, 1);
  assert.equal(all.some((r) => r.kind === "conversation" && r.conversation.id === "c48"), true);
  assert.equal(all.some((r) => r.kind === "conversation" && r.conversation.id === "c49"), false);
  assert.equal(
    all.some((r) => r.kind === "conversation" && r.conversation.id === "oldUnread"),
    true,
  );
  assert.equal(
    all.some((r) => r.kind === "conversation" && r.conversation.id === "oldRead"),
    false,
  );

  // Selecionada além do limite continua visível.
  const withSelected = run({ conversations: list, people, selectedId: "c54" });
  const allSelected = flat(withSelected.groups);
  assert.equal(allSelected.length, INBOX_MAX_ROWS + 2);
  assert.equal(
    allSelected.some((r) => r.kind === "conversation" && r.conversation.id === "c54"),
    true,
  );

  // Não-lida recente além do top 50 também fica.
  const unreadList = list.map((c) => (c.id === "c52" ? { ...c, unread: 3 } : c));
  const allUnread = flat(run({ conversations: unreadList, people }).groups);
  assert.equal(allUnread.length, INBOX_MAX_ROWS + 2);
  assert.equal(
    allUnread.some((r) => r.kind === "conversation" && r.conversation.id === "c52"),
    true,
  );
}

// --- Pesquisa: correspondências antigas vão para «Older» ---------------------
{
  const list = [
    conv("newAna", { title: "Ana Nova", sortKey: NOW - 5 }),
    conv("oldUnreadAna", { title: "Ana Não Lida", unread: 1, sortKey: oldKey(5), groupLabel: "Earlier" }),
    conv("oldAna", { title: "Ana Antiga", sortKey: oldKey(15), groupLabel: "Earlier" }),
    conv("archAna", { title: "Ana Arquivada", archived: true, sortKey: oldKey(25), groupLabel: "Earlier" }),
  ];
  const { groups } = run({ conversations: list, query: "ana" });
  assert.deepEqual(Object.keys(groups), ["Today", "Yesterday", "Earlier", "Older", "Archived"]);
  assert.deepEqual(ids(groups.Today), ["newAna"]);
  assert.deepEqual(ids(groups.Earlier), []);
  assert.deepEqual(ids(groups.Older), ["oldUnreadAna", "oldAna"]);
  assert.deepEqual(ids(groups.Archived), ["archAna"]);

  // A pesquisa não aplica o limite de 50 linhas.
  const many = [];
  for (let i = 0; i < 60; i++) many.push(conv(`m${i}`, { title: `match ${i}`, sortKey: NOW - 1 - i }));
  assert.equal(flat(run({ conversations: many, query: "match" }).groups).length, 60);

  // Pessoa só com membros antigos → uma linha em «Older»; com membro recente
  // fica no grupo do membro mais recente.
  const oldPeople = [{ id: "p1", conversationIds: ["oldUnreadAna", "oldAna"] }];
  const oldRes = run({ conversations: list, people: oldPeople, query: "ana" });
  assert.deepEqual(ids(oldRes.groups.Older), ["p:p1"]);
  assert.deepEqual(ids(oldRes.groups.Today), ["newAna"]);
  assert.equal(oldRes.groups.Older.length, 1);

  const mixedPeople = [{ id: "p1", conversationIds: ["newAna", "oldAna"] }];
  const mixedRes = run({ conversations: list, people: mixedPeople, query: "ana" });
  assert.deepEqual(ids(mixedRes.groups.Today), ["p:p1"]);
  assert.deepEqual(ids(mixedRes.groups.Older), ["oldUnreadAna"]);
  assert.deepEqual(ids(mixedRes.groups.Archived), ["archAna"]);
}

// --- Contagens do filtro respeitam a janela do Inbox --------------------------
{
  const list = [
    conv("recent", { platformId: "whatsapp", unread: 1, sortKey: NOW - 1 }),
    conv("oldRead", { platformId: "whatsapp", unread: 0, sortKey: oldKey() }),
    conv("oldUnread", { platformId: "telegram", platformName: "Telegram", unread: 2, sortKey: oldKey(5), groupLabel: "Earlier" }),
    conv("oldSelected", { platformId: "whatsapp", sortKey: oldKey(10), groupLabel: "Earlier" }),
  ];
  const counts = selectSidebarFilterCounts({ conversations: list, people: [], now: NOW });
  assert.equal(counts.all, 2); // recent + oldUnread
  assert.equal(counts.unread, 2);
  assert.deepEqual(
    Object.fromEntries(counts.providers.map((p) => [p.id, p.count])),
    { whatsapp: 1, telegram: 1 },
  );
  const withSelected = selectSidebarFilterCounts({
    conversations: list,
    people: [],
    now: NOW,
    selectedId: "oldSelected",
  });
  assert.equal(withSelected.all, 3);
  assert.equal(
    Object.fromEntries(withSelected.providers.map((p) => [p.id, p.count])).whatsapp,
    2,
  );
}

// --- Comunidade: grupos colapsam numa linha, não-lidas somadas ----------------
{
  const ref = { id: "acc1:tnb@g.us", title: "TNB", description: "Comunidade TNB" };
  const g = (id, overrides = {}) =>
    conv(id, { kind: "group", space: ref, ...overrides });
  const list = [
    g("comunicados", { title: "Comunicados", isSpaceAnnounce: true, unread: 1, sortKey: 40 }),
    g("general", { title: "General", unread: 3, sortKey: 30 }),
    g("audio", { title: "Audio Tracks", unread: 0, sortKey: 20 }),
    g("lyrics", { title: "Lyrics", unread: 2, sortKey: 10, description: "Letras das músicas" }),
    conv("solo-grp", { kind: "group", title: "Solo Group", sortKey: 35, platformId: "telegram", platformName: "Telegram" }),
    conv("dm1", { title: "Ana", sortKey: 5, platformId: "telegram", platformName: "Telegram" }),
  ];
  const { groups, unreadCount } = run({ conversations: list });
  const rows = flat(groups);
  // 4 grupos da comunidade → 1 linha; + grupo solto + DM = 3 linhas.
  assert.equal(rows.length, 3);
  assert.equal(rows[0].kind, "space");
  assert.equal(rows[0].name, "TNB");
  assert.equal(rows[0].unread, 6); // soma dos 4 grupos
  assert.equal(rows[0].primary.id, "comunicados");
  assert.equal(rows[0].openTarget.id, "comunicados"); // não-lida mais recente
  assert.equal(rows[0].allMembers.length, 4);
  assert.deepEqual(
    rows[0].members.map((m) => m.id),
    ["comunicados", "general", "audio", "lyrics"],
  );
  assert.equal(rows[0].muted, false);
  assert.equal(unreadCount, 3); // conversas com não-lidas (não muda com o colapso)

  // Silenciada só quando TODOS os grupos estão silenciados.
  const allMuted = run({
    conversations: list,
    mutedIds: ["comunicados", "general", "audio", "lyrics"],
  });
  assert.equal(flat(allMuted.groups)[0].muted, true);
  const halfMuted = run({ conversations: list, mutedIds: ["general"] });
  assert.equal(flat(halfMuted.groups)[0].muted, false);

  // Pesquisa pelo nome de um grupo ou pelo nome da comunidade encontra a linha.
  assert.deepEqual(ids(flat(run({ conversations: list, query: "lyrics" }).groups)), [
    "c:acc1:tnb@g.us",
  ]);
  assert.deepEqual(ids(flat(run({ conversations: list, query: "TNB" }).groups)), [
    "c:acc1:tnb@g.us",
  ]);
  assert.deepEqual(ids(flat(run({ conversations: list, query: "comunidade" }).groups)), [
    "c:acc1:tnb@g.us",
  ]);

  // Vista Arquivo: os 4 grupos arquivados contam como 1 linha.
  const archivedList = list.map((c) => ({ ...c, archived: c.space ? true : false }));
  const archRes = run({ conversations: archivedList, view: "archive" });
  assert.equal(archRes.groups.Today.length, 1);
  assert.equal(archRes.groups.Today[0].kind, "space");
  assert.equal(archRes.groups.Today[0].archived, true);
  const archCounts = selectSidebarCounts({
    conversations: archivedList,
    people: [],
    scheduledMessages: [],
  });
  assert.equal(archCounts.archive, 1);

  // Contagens do filtro: comunidade = 1 linha não-lida (provider whatsapp).
  const filterCounts = selectSidebarFilterCounts({
    conversations: list,
    people: [],
    now: NOW,
  });
  assert.equal(filterCounts.unread, 1);
  assert.equal(
    Object.fromEntries(filterCounts.providers.map((p) => [p.id, p.count])).whatsapp,
    1,
  );

  // spaceKeyOf / buildSpaceIndex / sortSpaceGroups (unidade).
  assert.equal(spaceKeyOf(list[0]), "acc1:tnb@g.us");
  assert.equal(spaceKeyOf(list[4]), null); // grupo solto
  assert.equal(spaceKeyOf(list[5]), null); // DM
  const entry = buildSpaceIndex(list).get("acc1:tnb@g.us");
  assert.equal(entry.announce.id, "comunicados");
  assert.equal(entry.unread, 6);
  assert.equal(entry.openTarget.id, "comunicados");
  const ordered = sortSpaceGroups([list[3], list[1], list[0]]); // lyrics, general, comunicados
  assert.deepEqual(
    ordered.map((c) => c.id),
    ["comunicados", "general", "lyrics"], // announce primeiro, resto por recente
  );
}

console.log("sidebarRows: OK");
