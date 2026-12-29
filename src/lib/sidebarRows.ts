import {
  cleanPeople,
  personAvatarView,
  personDisplayName,
  personPlatformSources,
  personUnread,
  pickPersonConversation,
  sortByRecent,
  type Person,
  type PersonAvatarView,
} from "./people.ts";
import { INBOX_MAX_ROWS, isRecentActivity } from "./inboxWindow.ts";
import { buildSpaceIndex, spaceKeyOf, type SpaceEntry } from "./spaces.ts";
import { PLATFORMS, type SpaceRef, type Conversation } from "./providers/types.ts";
import type { InboxView } from "./store";
import type { ConversationFilter } from "./conversationList";

/**
 * Linhas da sidebar: uma linha por pessoa (conversas DM ligadas manualmente)
 * e uma linha por cada conversa não ligada (DMs soltos e grupos). Módulo puro
 * (sem store nem React); recebe conversas já "efetivas" (sem removidas
 * localmente e com os overrides de arquivo/não-lidas aplicados).
 */
export type SidebarGroupLabel = Conversation["groupLabel"] | "Older" | "Archived";

export interface SidebarPersonRow {
  kind: "person";
  key: string;
  personId: string;
  name: string;
  /** Conversas representadas nesta linha NESTA vista (ex.: ativas no Inbox,
   *  arquivadas no Arquivo), da mais recente para a mais antiga. */
  members: Conversation[];
  /** Todas as conversas ligadas existentes (ordem de ligação): badges e
   *  estado ativo. */
  allMembers: Conversation[];
  /** Membro mais recente da linha: preview, hora e grupo. */
  primary: Conversation;
  avatar: PersonAvatarView;
  /** Uma conversa por plataforma distinta de todas as ligadas (badges). */
  platforms: Conversation[];
  unread: number;
  /** Silenciada quando TODOS os membros representados estão silenciados. */
  muted: boolean;
  /** Arquivada quando TODOS os membros representados estão arquivados. */
  archived: boolean;
  nextScheduledAt?: number;
  /** Conversa a abrir ao clicar na linha. */
  openTarget: Conversation;
}

export interface SidebarSpaceRow {
  kind: "space";
  key: string;
  /** Chave estável do espaço (id já prefixado pela conta). */
  spaceId: string;
  ref: SpaceRef;
  name: string;
  /** Subgrupos representados nesta vista, recentes primeiro. */
  members: Conversation[];
  /** Todos os subgrupos existentes da comunidade. */
  allMembers: Conversation[];
  primary: Conversation;
  unread: number;
  muted: boolean;
  archived: boolean;
  nextScheduledAt?: number;
  openTarget: Conversation;
}

export interface SidebarConversationRow {
  kind: "conversation";
  key: string;
  conversation: Conversation;
  unread: number;
  muted: boolean;
  archived: boolean;
  nextScheduledAt?: number;
}

export type SidebarRow = SidebarPersonRow | SidebarSpaceRow | SidebarConversationRow;

export interface SidebarRowsInput {
  conversations: Conversation[];
  people: readonly Person[];
  view: InboxView;
  query: string;
  filter: ConversationFilter;
  providerId?: string | null;
  scheduledIds?: ReadonlySet<string>;
  /** Próximo agendado por conversa (para a hora na vista Agendadas). */
  scheduledByConversation?: ReadonlyMap<string, number>;
  mutedIds?: readonly string[];
  /** Instante atual (epoch ms) para a janela de atividade do Inbox. */
  now: number;
  /** Conversa selecionada: fica sempre visível no Inbox. */
  selectedId?: string | null;
}

export interface SidebarRowsResult {
  groups: Record<SidebarGroupLabel, SidebarRow[]>;
  /** Nº de conversas ativas (não arquivadas) com não-lidas; estável face a
   *  filtro e pesquisa (0 no Arquivo), como no helper de conversas. */
  unreadCount: number;
}

interface Prepared {
  sorted: Conversation[];
  byId: Map<string, Conversation>;
  people: Person[];
  /** Dono de cada conversa (só DMs existentes em `conversations`). */
  ownerByConversation: Map<string, Person>;
  /** Todas as conversas existentes de cada pessoa, na ordem de ligação. */
  allMembersByPerson: Map<string, Conversation[]>;
  spaces: Map<string, SpaceEntry>;
}

function prepare(
  conversations: Conversation[],
  people: readonly Person[],
): Prepared {
  const sorted: Conversation[] = [];
  const seen = new Set<string>();
  for (const c of [...conversations].sort((a, b) => b.sortKey - a.sortKey)) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    sorted.push(c);
  }
  const byId = new Map(sorted.map((c) => [c.id, c] as const));
  const cleaned = cleanPeople(people, byId);
  const ownerByConversation = new Map<string, Person>();
  const allMembersByPerson = new Map<string, Conversation[]>();
  for (const person of cleaned) {
    const members: Conversation[] = [];
    for (const cid of person.conversationIds) {
      const conversation = byId.get(cid);
      if (!conversation) continue;
      members.push(conversation);
      ownerByConversation.set(cid, person);
    }
    allMembersByPerson.set(person.id, members);
  }
  return {
    sorted,
    byId,
    people: cleaned,
    ownerByConversation,
    allMembersByPerson,
    spaces: buildSpaceIndex(sorted),
  };
}

function personSearchText(prepared: Prepared, person: Person, allMembers: Conversation[]): string {
  const name = personDisplayName(person, prepared.byId);
  const parts = [name];
  for (const c of allMembers) parts.push(c.title, c.subtitle ?? "");
  return parts.join("\n").toLowerCase();
}

export function selectSidebarRows(input: SidebarRowsInput): SidebarRowsResult {
  const {
    conversations,
    people,
    view,
    query,
    filter,
    providerId = null,
    scheduledIds,
    scheduledByConversation,
    mutedIds = [],
    now,
    selectedId = null,
  } = input;
  const prepared = prepare(conversations, people);
  const { sorted, byId, ownerByConversation, allMembersByPerson, spaces } = prepared;
  const mutedSet = new Set(mutedIds);

  const groups: Record<SidebarGroupLabel, SidebarRow[]> = {
    Today: [],
    Yesterday: [],
    Earlier: [],
    Older: [],
    Archived: [],
  };
  const unreadCount =
    view === "archive"
      ? 0
      : sorted.reduce((n, c) => n + (!c.archived && c.unread > 0 ? 1 : 0), 0);

  const q = query.trim().toLowerCase();
  const hasQuery = q.length > 0;

  const matchesQuery = (c: Conversation) =>
    !hasQuery || `${c.title} ${c.lastPreview}`.toLowerCase().includes(q);
  const personMatchesQuery = (person: Person) =>
    !hasQuery ||
    personSearchText(prepared, person, allMembersByPerson.get(person.id) ?? []).includes(q);
  const spaceMatchesQuery = (key: string) => {
    if (!hasQuery) return true;
    const entry = spaces.get(key);
    if (!entry) return false;
    const parts = [entry.ref.title, entry.ref.description ?? ""];
    for (const g of entry.groups) parts.push(g.title);
    return parts.join("\n").toLowerCase().includes(q);
  };
  // Filtro «Não lidos» / provedor (no Arquivo não se aplica, como antes).
  const allowedByFilter = (c: Conversation) => {
    if (view === "archive") return true;
    if (filter === "unread" && c.unread <= 0) return false;
    if (providerId && c.platformId !== providerId) return false;
    return true;
  };

  const nextScheduledAt = (members: readonly Conversation[]): number | undefined => {
    let earliest: number | undefined;
    for (const m of members) {
      const at = scheduledByConversation?.get(m.id);
      if (at !== undefined && (earliest === undefined || at < earliest)) earliest = at;
    }
    return earliest;
  };

  const conversationRow = (c: Conversation): SidebarConversationRow => {
    const at = scheduledByConversation?.get(c.id);
    return {
      kind: "conversation",
      key: `conversation:${c.id}`,
      conversation: c,
      unread: c.unread,
      muted: mutedSet.has(c.id),
      archived: c.archived,
      ...(at !== undefined ? { nextScheduledAt: at } : {}),
    };
  };

  const personRow = (
    person: Person,
    represented: readonly Conversation[],
  ): SidebarPersonRow | null => {
    const members = sortByRecent(represented);
    if (members.length === 0) return null;
    const primary = members[0];
    const allMembers = allMembersByPerson.get(person.id) ?? [];
    const at = nextScheduledAt(members);
    return {
      kind: "person",
      key: `person:${person.id}`,
      personId: person.id,
      name: personDisplayName(person, byId),
      members,
      allMembers,
      primary,
      avatar: personAvatarView(person, byId),
      platforms: personPlatformSources(person, byId),
      unread: personUnread(members),
      muted: members.every((m) => mutedSet.has(m.id)),
      archived: members.every((m) => m.archived),
      ...(at !== undefined ? { nextScheduledAt: at } : {}),
      openTarget: pickPersonConversation(members) ?? primary,
    };
  };

  const spaceRow = (
    key: string,
    represented: readonly Conversation[],
  ): SidebarSpaceRow | null => {
    const entry = spaces.get(key);
    const members = sortByRecent(represented);
    if (!entry || members.length === 0) return null;
    const primary = members[0];
    const at = nextScheduledAt(members);
    return {
      kind: "space",
      key: `space:${key}`,
      spaceId: key,
      ref: entry.ref,
      name: entry.ref.title,
      members,
      allMembers: entry.groups,
      primary,
      unread: personUnread(members),
      muted: members.every((m) => mutedSet.has(m.id)),
      archived: members.every((m) => m.archived),
      ...(at !== undefined ? { nextScheduledAt: at } : {}),
      openTarget: pickPersonConversation(members) ?? primary,
    };
  };

  /** Agrupa candidatos ligados por pessoa, preservando a ordem de entrada. */
  const groupByPerson = (candidates: readonly Conversation[]): Map<string, Conversation[]> => {
    const grouped = new Map<string, Conversation[]>();
    for (const c of candidates) {
      const owner = ownerByConversation.get(c.id);
      if (!owner) continue;
      const list = grouped.get(owner.id);
      if (list) list.push(c);
      else grouped.set(owner.id, [c]);
    }
    return grouped;
  };

  const groupBySpace = (candidates: readonly Conversation[]): Map<string, Conversation[]> => {
    const grouped = new Map<string, Conversation[]>();
    for (const c of candidates) {
      const key = spaceKeyOf(c);
      if (!key) continue;
      const list = grouped.get(key);
      if (list) list.push(c);
      else grouped.set(key, [c]);
    }
    return grouped;
  };

  if (view === "archive") {
    const candidates = sorted.filter((c) => c.archived);
    const byPerson = groupByPerson(candidates);
    const bySpace = groupBySpace(candidates);
    const emitted = new Set<string>();
    const emittedCommunities = new Set<string>();
    for (const c of candidates) {
      const owner = ownerByConversation.get(c.id);
      const ck = !owner ? spaceKeyOf(c) : null;
      if (owner) {
        if (emitted.has(owner.id)) continue;
        emitted.add(owner.id);
        if (!personMatchesQuery(owner)) continue;
        const row = personRow(owner, byPerson.get(owner.id) ?? []);
        if (row) groups[row.primary.groupLabel].push(row);
      } else if (ck) {
        if (emittedCommunities.has(ck)) continue;
        emittedCommunities.add(ck);
        if (!spaceMatchesQuery(ck)) continue;
        const row = spaceRow(ck, bySpace.get(ck) ?? []);
        if (row) groups[row.primary.groupLabel].push(row);
      } else if (matchesQuery(c)) {
        groups[c.groupLabel].push(conversationRow(c));
      }
    }
    return { groups, unreadCount };
  }

  // --- Vista normal: conversas ativas (não arquivadas) -------------------------
  const activeCandidates = sorted.filter((c) => {
    if (c.archived) return false;
    if (view === "people" && c.kind !== "dm") return false;
    if (view === "scheduled" && !scheduledIds?.has(c.id)) return false;
    return allowedByFilter(c);
  });
  const activeByPerson = groupByPerson(activeCandidates);
  const activeBySpace = groupBySpace(activeCandidates);
  const emittedActive = new Set<string>();
  const emittedCommunities = new Set<string>();
  // Linhas ativas já na ordem de atividade decrescente (a pessoa ocupa a
  // posição do membro mais recente).
  const activeRows: SidebarRow[] = [];
  for (const c of activeCandidates) {
    const owner = ownerByConversation.get(c.id);
    const ck = !owner ? spaceKeyOf(c) : null;
    if (owner) {
      if (emittedActive.has(owner.id)) continue;
      emittedActive.add(owner.id);
      if (!personMatchesQuery(owner)) continue;
      const row = personRow(owner, activeByPerson.get(owner.id) ?? []);
      if (row) activeRows.push(row);
    } else if (ck) {
      if (emittedCommunities.has(ck)) continue;
      emittedCommunities.add(ck);
      if (!spaceMatchesQuery(ck)) continue;
      const row = spaceRow(ck, activeBySpace.get(ck) ?? []);
      if (row) activeRows.push(row);
    } else if (matchesQuery(c)) {
      activeRows.push(conversationRow(c));
    }
  }

  const rowRecent = (row: SidebarRow) =>
    isRecentActivity(
      row.kind === "conversation" ? row.conversation.sortKey : row.primary.sortKey,
      now,
    );
  const rowMandatory = (row: SidebarRow) =>
    row.unread > 0 ||
    (!!selectedId &&
      (row.kind === "conversation"
        ? row.conversation.id === selectedId
        : row.allMembers.some((m) => m.id === selectedId)));

  const isInbox = view === "inbox";
  // Só o Inbox sem pesquisa aplica a janela e o limite de linhas; durante a
  // pesquisa mostra tudo (as antigas vão para «Older»).
  const enforceInboxWindow = isInbox && !hasQuery;
  let keptRecent = 0;
  for (const row of activeRows) {
    const recent = rowRecent(row);
    if (enforceInboxWindow) {
      const mandatory = rowMandatory(row);
      if (recent) {
        if (keptRecent < INBOX_MAX_ROWS) keptRecent += 1;
        else if (!mandatory) continue;
      } else if (!mandatory) {
        continue;
      }
    }
    if (isInbox && hasQuery && !recent) {
      groups.Older.push(row);
      continue;
    }
    const label =
      row.kind === "conversation" ? row.conversation.groupLabel : row.primary.groupLabel;
    groups[label].push(row);
  }

  // --- Secção «Arquivados» da pesquisa (só com pesquisa) -----------------------
  if (hasQuery) {
    const archivedCandidates = sorted.filter((c) => c.archived && allowedByFilter(c));
    const archivedByPerson = groupByPerson(archivedCandidates);
    const archivedBySpace = groupBySpace(archivedCandidates);
    const emittedArchived = new Set<string>();
    const emittedArchivedCommunities = new Set<string>();
    for (const c of archivedCandidates) {
      const owner = ownerByConversation.get(c.id);
      const ck = !owner ? spaceKeyOf(c) : null;
      if (owner) {
        if (emittedArchived.has(owner.id)) continue;
        emittedArchived.add(owner.id);
        if (!personMatchesQuery(owner)) continue;
        const row = personRow(owner, archivedByPerson.get(owner.id) ?? []);
        if (row) groups.Archived.push(row);
      } else if (ck) {
        if (emittedArchivedCommunities.has(ck)) continue;
        emittedArchivedCommunities.add(ck);
        if (!spaceMatchesQuery(ck)) continue;
        const row = spaceRow(ck, archivedBySpace.get(ck) ?? []);
        if (row) groups.Archived.push(row);
      } else if (matchesQuery(c)) {
        groups.Archived.push(conversationRow(c));
      }
    }
  }

  return { groups, unreadCount };
}

export interface SidebarCountsInput {
  conversations: Conversation[];
  people: readonly Person[];
  scheduledMessages: ReadonlyArray<{ conversationId: string }>;
}

export interface SidebarCounts {
  /** Total de mensagens não lidas nas conversas ativas (badge «Inbox»). */
  inbox: number;
  /** Linhas de pessoas/DMs ativas na vista Pessoas (pessoa = 1). */
  people: number;
  /** Mensagens agendadas em conversas ativas (todas contam). */
  scheduled: number;
  /** Linhas da vista Arquivo (pessoa arquivada = 1). */
  archive: number;
}

export function selectSidebarCounts(input: SidebarCountsInput): SidebarCounts {
  const { conversations, people, scheduledMessages } = input;
  const prepared = prepare(conversations, people);
  const { sorted, ownerByConversation } = prepared;

  const active = sorted.filter((c) => !c.archived);
  const activeIds = new Set(active.map((c) => c.id));

  const peopleRows = new Set<string>();
  for (const c of active) {
    if (c.kind !== "dm") continue;
    const owner = ownerByConversation.get(c.id);
    peopleRows.add(owner ? `person:${owner.id}` : `conversation:${c.id}`);
  }

  const archiveRows = new Set<string>();
  for (const c of sorted) {
    if (!c.archived) continue;
    const owner = ownerByConversation.get(c.id);
    const ck = !owner ? spaceKeyOf(c) : null;
    archiveRows.add(
      owner ? `person:${owner.id}` : ck ? `space:${ck}` : `conversation:${c.id}`,
    );
  }

  return {
    inbox: active.reduce((sum, c) => sum + Math.max(0, c.unread ?? 0), 0),
    people: peopleRows.size,
    scheduled: scheduledMessages.filter((m) => activeIds.has(m.conversationId)).length,
    archive: archiveRows.size,
  };
}

export interface SidebarFilterProviderCount {
  id: string;
  name: string;
  color: string;
  count: number;
}

export interface SidebarFilterCounts {
  all: number;
  unread: number;
  providers: SidebarFilterProviderCount[];
}

/**
 * Contagens do menu de filtro (pré-pesquisa, vista Inbox): linhas ativas,
 * linhas com não-lidas e linhas por plataforma (uma pessoa em duas plataformas
 * conta uma vez em cada).
 */
export function selectSidebarFilterCounts(input: {
  conversations: Conversation[];
  people: readonly Person[];
  now: number;
  selectedId?: string | null;
}): SidebarFilterCounts {
  const { groups } = selectSidebarRows({
    conversations: input.conversations,
    people: input.people,
    view: "inbox",
    query: "",
    filter: "all",
    now: input.now,
    selectedId: input.selectedId,
  });
  const rows = [...groups.Today, ...groups.Yesterday, ...groups.Earlier];

  const providers = new Map<string, SidebarFilterProviderCount>();
  let unread = 0;
  for (const row of rows) {
    if (row.unread > 0) unread += 1;
    const seen = new Set<string>();
    const members = row.kind === "conversation" ? [row.conversation] : row.members;
    for (const c of members) {
      if (seen.has(c.platformId)) continue;
      seen.add(c.platformId);
      const meta = PLATFORMS[c.platformId];
      const existing = providers.get(c.platformId);
      if (existing) existing.count += 1;
      else {
        providers.set(c.platformId, {
          id: c.platformId,
          name: meta?.name ?? c.platformName ?? c.platformId,
          color: meta?.color ?? "currentColor",
          count: 1,
        });
      }
    }
  }

  return {
    all: rows.length,
    unread,
    providers: [...providers.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    ),
  };
}
