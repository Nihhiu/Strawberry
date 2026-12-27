// Testes das regras puras de visibilidade da lista de conversas (sem DOM/browser).
// Corre com: node --test src/lib/conversationList.test.mjs
import assert from "node:assert/strict";
import { selectVisibleConversations } from "./conversationList.ts";
import { INBOX_MAX_ROWS, INBOX_WINDOW_MS } from "./inboxWindow.ts";

// NOW pequeno: os sortKeys dos fixtures (1..60) ficam dentro da janela de 30
// dias; conversas antigas usam `oldKey`.
const NOW = 10_000;
const oldKey = (offset = 0) => NOW - INBOX_WINDOW_MS - 1 - offset;

const conv = (id, overrides = {}) => ({
  id,
  providerId: "simulator",
  externalId: id,
  platformId: "whatsapp",
  platformName: "WhatsApp",
  title: id,
  initials: "AB",
  kind: "dm",
  unread: 0,
  priority: false,
  archived: false,
  groupLabel: "Today",
  lastPreview: "",
  lastAtLabel: "10:46",
  sortKey: 1,
  capabilities: [],
  ...overrides,
});

const run = (conversations, overrides = {}) =>
  selectVisibleConversations({
    conversations,
    view: "inbox",
    query: "",
    filter: "all",
    scheduledIds: new Set(),
    now: NOW,
    ...overrides,
  });

const mainIds = (groups) => [
  ...groups.Today,
  ...groups.Yesterday,
  ...groups.Earlier,
].map((c) => c.id);

// --- Ordenação e deduplicação -------------------------------------------------
{
  const list = [
    conv("old", { sortKey: 10, title: "Antigo" }),
    conv("mid", { sortKey: 20, groupLabel: "Yesterday" }),
    conv("new", { sortKey: 30, groupLabel: "Earlier" }),
    conv("recent", { sortKey: 15, title: "Recente" }),
    conv("old", { sortKey: 5, title: "Duplicado" }),
  ];
  const { groups, unreadCount } = run(list);
  // Ordem decrescente por sortKey dentro de cada grupo; grupos mantêm a ordem Today/Yesterday/Earlier/Archived.
  assert.deepEqual(groups.Earlier.map((c) => c.id), ["new"]);
  assert.deepEqual(groups.Yesterday.map((c) => c.id), ["mid"]);
  assert.deepEqual(groups.Today.map((c) => c.id), ["recent", "old"]);
  assert.equal(groups.Today[1].title, "Antigo"); // primeira ocorrência após ordenação
  assert.equal(unreadCount, 0);
  assert.deepEqual(groups.Archived, []);
}

// --- Arquivadas excluídas fora da vista Arquivo -------------------------------
{
  const list = [
    conv("live", { unread: 1 }),
    conv("arch", { archived: true, unread: 3, sortKey: 50 }),
  ];
  for (const view of ["inbox", "people", "scheduled"]) {
    const { groups, unreadCount } = run(list, { view, scheduledIds: new Set(["live", "arch"]) });
    assert.deepEqual(mainIds(groups), ["live"], `view ${view}`);
    assert.deepEqual(groups.Archived, [], `view ${view}`);
    assert.equal(unreadCount, 1, `view ${view}`);
  }
}

// --- Vista Agendadas (scheduledIds) ------------------------------------------
{
  const list = [
    conv("a", { sortKey: 30 }),
    conv("b", { sortKey: 20 }),
    conv("c", { sortKey: 10, archived: true }),
  ];
  const { groups } = run(list, { view: "scheduled", scheduledIds: new Set(["b", "c"]) });
  assert.deepEqual(mainIds(groups), ["b"]);
  assert.deepEqual(groups.Archived, []);
}

// --- Vista Pessoas (só DM) ----------------------------------------------------
{
  const list = [
    conv("dm", { kind: "dm", sortKey: 20 }),
    conv("group", { kind: "group", sortKey: 30 }),
    conv("archDm", { kind: "dm", archived: true, sortKey: 40 }),
  ];
  const { groups } = run(list, { view: "people" });
  assert.deepEqual(mainIds(groups), ["dm"]);
}

// --- unreadCount estável (antes do filtro e da pesquisa) ----------------------
{
  const list = [
    conv("u1", { unread: 2, sortKey: 30 }),
    conv("read", { unread: 0, sortKey: 20 }),
    conv("u2", { unread: 1, groupLabel: "Yesterday", sortKey: 10 }),
    conv("arch", { unread: 5, archived: true, sortKey: 40 }),
  ];
  assert.equal(run(list).unreadCount, 2);
  assert.equal(run(list, { filter: "unread" }).unreadCount, 2);
  assert.equal(run(list, { query: "ninguém corresponde" }).unreadCount, 2);
  assert.equal(run(list, { view: "people" }).unreadCount, 2);
  assert.equal(run(list, { view: "scheduled" }).unreadCount, 2);
  assert.equal(run(list, { view: "archive" }).unreadCount, 0);
}

// --- Filtro «Não lidos» -------------------------------------------------------
{
  const list = [
    conv("u", { unread: 3, sortKey: 20 }),
    conv("r", { unread: 0, sortKey: 30 }),
    conv("gr", { unread: 1, kind: "group", sortKey: 10 }),
  ];
  assert.deepEqual(mainIds(run(list, { filter: "unread" }).groups), ["u", "gr"]);
  assert.deepEqual(mainIds(run(list, { filter: "unread", view: "people" }).groups), ["u"]);
  // No arquivo o filtro não se aplica.
  const archivedList = [
    conv("a1", { archived: true, unread: 0, sortKey: 20 }),
    conv("a2", { archived: true, unread: 2, sortKey: 10 }),
  ];
  assert.deepEqual(
    mainIds(run(archivedList, { view: "archive", filter: "unread" }).groups),
    ["a1", "a2"],
  );
}

// --- Filtro por provedor (seleção única com «Não lidos») ----------------------
{
  const list = [
    conv("wa1", { platformId: "whatsapp", unread: 1, sortKey: 30 }),
    conv("tg1", { platformId: "telegram", unread: 2, sortKey: 20 }),
    conv("wa2", { platformId: "whatsapp", unread: 0, sortKey: 10 }),
    conv("waArch", { platformId: "whatsapp", archived: true, unread: 4, sortKey: 40 }),
  ];
  assert.deepEqual(mainIds(run(list, { providerId: "whatsapp" }).groups), ["wa1", "wa2"]);
  // «Não lidos» e provedor são mutuamente exclusivos na UI, mas combinam no helper.
  assert.deepEqual(
    mainIds(run(list, { providerId: "whatsapp", filter: "unread" }).groups),
    ["wa1"],
  );
  // unreadCount mantém-se estável e a pesquisa aplica-se ao provedor.
  assert.equal(run(list, { providerId: "whatsapp" }).unreadCount, 2);
  assert.deepEqual(
    mainIds(run(list, { providerId: "whatsapp", query: "tg1" }).groups),
    [],
  );
  // Na vista Arquivo o filtro não se aplica.
  assert.deepEqual(
    mainIds(run(list, { view: "archive", providerId: "telegram" }).groups),
    ["waArch"],
  );
}

// --- Pesquisa com secção «Arquivados» ----------------------------------------
{
  const list = [
    conv("today", { title: "Ana Martins", lastPreview: "Oi", sortKey: 30 }),
    conv("preview", { title: "João", lastPreview: "Reunião com ANA", groupLabel: "Yesterday", sortKey: 20 }),
    conv("other", { title: "Sofia", lastPreview: "Sem match", sortKey: 10 }),
    conv("archMatch", { title: "Ana Antiga", lastPreview: "…", archived: true, groupLabel: "Earlier", sortKey: 40 }),
    conv("archOther", { title: "Velho", lastPreview: "…", archived: true, sortKey: 50 }),
  ];
  const { groups } = run(list, { query: "  aNa  " });
  assert.deepEqual(mainIds(groups), ["today", "preview"]);
  assert.deepEqual(groups.Archived.map((c) => c.id), ["archMatch"]);
  assert.deepEqual(Object.keys(groups), ["Today", "Yesterday", "Earlier", "Older", "Archived"]);

  // Sem pesquisa, «Arquivados» fica vazio.
  assert.deepEqual(run(list).groups.Archived, []);

  // Pesquisa combina com o filtro «Não lidos».
  const filtered = run(
    list.map((c) => (c.id === "archMatch" ? { ...c, unread: 1 } : c)),
    { query: "ana", filter: "unread" },
  );
  assert.deepEqual(mainIds(filtered.groups), []);
  assert.deepEqual(filtered.groups.Archived.map((c) => c.id), ["archMatch"]);

  // Noutras vistas, a pesquisa também inclui arquivados correspondentes.
  assert.deepEqual(
    run(list, { view: "scheduled", query: "ana" }).groups.Archived.map((c) => c.id),
    ["archMatch"],
  );
}

// --- Vista Arquivo (groupLabel original, sem secção «Arquivados») -------------
{
  const list = [
    conv("a1", { archived: true, groupLabel: "Yesterday", sortKey: 20 }),
    conv("a2", { archived: true, groupLabel: "Earlier", sortKey: 10 }),
    conv("live", { archived: false, sortKey: 30 }),
  ];
  const { groups, unreadCount } = run(list, { view: "archive" });
  assert.deepEqual(mainIds(groups), ["a1", "a2"]);
  assert.deepEqual(groups.Yesterday.map((c) => c.id), ["a1"]);
  assert.deepEqual(groups.Earlier.map((c) => c.id), ["a2"]);
  assert.deepEqual(groups.Archived, []);
  assert.equal(unreadCount, 0);

  const searched = run(list, { view: "archive", query: "a2" });
  assert.deepEqual(mainIds(searched.groups), ["a2"]);
  assert.deepEqual(searched.groups.Archived, []);
}

// --- Janela de atividade do Inbox (30 dias) ---------------------------------
{
  const list = [
    conv("recent", { sortKey: NOW - 1 }),
    conv("oldUnread", { unread: 2, sortKey: oldKey(5), groupLabel: "Earlier" }),
    conv("selectedOld", { sortKey: oldKey(10), groupLabel: "Earlier" }),
    conv("oldRead", { sortKey: oldKey(), groupLabel: "Earlier" }),
    conv("archOld", { title: "oldRead arquivado", archived: true, sortKey: oldKey(15), groupLabel: "Earlier" }),
  ];
  // Sem seleção: só a recente e a não-lida antiga.
  const plain = run(list);
  assert.deepEqual(mainIds(plain.groups), ["recent", "oldUnread"]);
  assert.equal(plain.unreadCount, 1);

  // Selecionada antiga continua visível.
  const selected = run(list, { selectedId: "selectedOld" });
  assert.deepEqual(selected.groups.Earlier.map((c) => c.id), ["oldUnread", "selectedOld"]);

  // Pesquisa pesquisa todas: a lida antiga aparece em «Older».
  const searched = run(list, { query: "oldRead" });
  assert.deepEqual(searched.groups.Older.map((c) => c.id), ["oldRead"]);
  assert.deepEqual(searched.groups.Archived.map((c) => c.id), ["archOld"]);

  // Vista Arquivo, Agendadas e Pessoas ignoram a janela.
  assert.deepEqual(run(list, { view: "archive" }).groups.Earlier.map((c) => c.id), ["archOld"]);
  assert.deepEqual(
    run(list, { view: "scheduled", scheduledIds: new Set(["oldRead"]) }).groups.Earlier.map((c) => c.id),
    ["oldRead"],
  );
  assert.equal(run(list, { view: "people" }).groups.Earlier.length, 3);
}

// --- Limite de 50 linhas no Inbox; não-lidas e selecionada sempre ------------
{
  const list = [];
  for (let i = 0; i < 55; i++) list.push(conv(`c${i}`, { sortKey: NOW - 1 - i }));
  list.push(conv("oldUnread", { unread: 1, sortKey: oldKey(), groupLabel: "Earlier" }));
  list.push(conv("oldRead", { unread: 0, sortKey: oldKey(5), groupLabel: "Earlier" }));

  const { groups } = run(list);
  const kept = mainIds(groups);
  assert.equal(kept.length, INBOX_MAX_ROWS + 1); // 50 recentes + não-lida antiga
  assert.equal(kept.includes("c0"), true);
  assert.equal(kept.includes("c49"), true);
  assert.equal(kept.includes("c50"), false);
  assert.equal(kept.includes("oldUnread"), true);
  assert.equal(kept.includes("oldRead"), false);

  // Selecionada além do limite continua.
  const withSelected = mainIds(run(list, { selectedId: "c54" }).groups);
  assert.equal(withSelected.length, INBOX_MAX_ROWS + 2);
  assert.equal(withSelected.includes("c54"), true);

  // Não-lida recente além do top 50 também fica.
  const unreadList = list.map((c) => (c.id === "c52" ? { ...c, unread: 3 } : c));
  const withUnread = mainIds(run(unreadList).groups);
  assert.equal(withUnread.length, INBOX_MAX_ROWS + 2);
  assert.equal(withUnread.includes("c52"), true);
}

// --- Pesquisa: correspondências antigas vão para «Older», sem limite --------
{
  const list = [
    conv("recentMatch", { title: "match recente", sortKey: NOW - 1 }),
    conv("oldMatch", { title: "match antigo", sortKey: oldKey(), groupLabel: "Earlier" }),
    conv("oldUnreadMatch", { title: "match não lido", unread: 1, sortKey: oldKey(5), groupLabel: "Earlier" }),
    conv("archMatch", { title: "match arquivado", archived: true, sortKey: oldKey(10), groupLabel: "Earlier" }),
    conv("other", { title: "outro", sortKey: NOW - 2 }),
  ];
  const { groups } = run(list, { query: "match" });
  assert.deepEqual(Object.keys(groups), ["Today", "Yesterday", "Earlier", "Older", "Archived"]);
  assert.deepEqual(groups.Today.map((c) => c.id), ["recentMatch"]);
  assert.deepEqual(groups.Earlier, []);
  assert.deepEqual(groups.Older.map((c) => c.id), ["oldMatch", "oldUnreadMatch"]);
  assert.deepEqual(groups.Archived.map((c) => c.id), ["archMatch"]);

  const many = [];
  for (let i = 0; i < 60; i++) many.push(conv(`m${i}`, { title: `match ${i}`, sortKey: NOW - 1 - i }));
  assert.equal(mainIds(run(many, { query: "match" }).groups).length, 60);
}

console.log("conversationList: OK");
