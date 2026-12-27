import { INBOX_MAX_ROWS, isRecentActivity } from "./inboxWindow.ts";
import type { Conversation } from "./providers/types";
import type { InboxView } from "./store";

export type ConversationFilter = "all" | "unread";

export interface VisibleConversationInput {
  conversations: Conversation[];
  view: InboxView;
  query: string;
  filter: ConversationFilter;
  /** Seleção única com `filter`: quando definido, mostra só este `platformId`. */
  providerId?: string | null;
  scheduledIds: Set<string>;
  /** Instante atual (epoch ms) para a janela de atividade do Inbox. */
  now: number;
  /** Conversa selecionada: fica sempre visível no Inbox. */
  selectedId?: string | null;
}

export interface VisibleConversationResult {
  groups: Record<Conversation["groupLabel"] | "Older" | "Archived", Conversation[]>;
  unreadCount: number;
}

/**
 * Seleção pura das conversas visíveis na sidebar: ordenação, deduplicação,
 * vista, filtro «Não lidos» / por provedor e pesquisa (com arquivados numa
 * secção final). No Inbox sem pesquisa aplica a janela de atividade recente
 * e o limite de linhas (não-lidas e selecionada ficam sempre); com pesquisa
 * as correspondências antigas vão para «Older». Sem dependências de store nem
 * de React.
 */
export function selectVisibleConversations(
  input: VisibleConversationInput,
): VisibleConversationResult {
  const { conversations, view, query, filter, providerId, scheduledIds, now, selectedId } = input;

  // Ordenação decrescente por sortKey; em caso de duplicado vence a primeira ocorrência.
  const sorted: Conversation[] = [];
  const seen = new Set<string>();
  for (const c of [...conversations].sort((a, b) => b.sortKey - a.sortKey)) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    sorted.push(c);
  }

  const groups: VisibleConversationResult["groups"] = {
    Today: [],
    Yesterday: [],
    Earlier: [],
    Older: [],
    Archived: [],
  };

  // Estável: não depende do filtro nem da pesquisa (e 0 no arquivo).
  const unreadCount =
    view === "archive"
      ? 0
      : sorted.reduce((n, c) => n + (!c.archived && c.unread > 0 ? 1 : 0), 0);

  const q = query.trim().toLowerCase();
  const hasQuery = q.length > 0;
  const matchesQuery = (c: Conversation) =>
    !hasQuery || `${c.title} ${c.lastPreview}`.toLowerCase().includes(q);
  const matchesFilter = (c: Conversation) => {
    if (view === "archive") return true;
    if (filter === "unread" && c.unread <= 0) return false;
    if (providerId && c.platformId !== providerId) return false;
    return true;
  };

  let keptRecent = 0;
  for (const c of sorted) {
    if (view === "archive") {
      if (c.archived && matchesQuery(c)) groups[c.groupLabel].push(c);
      continue;
    }

    if (!matchesFilter(c) || !matchesQuery(c)) continue;

    if (c.archived) {
      if (hasQuery) groups.Archived.push(c);
      continue;
    }

    if (view === "scheduled" && !scheduledIds.has(c.id)) continue;
    if (view === "people" && c.kind !== "dm") continue;

    if (view === "inbox") {
      const recent = isRecentActivity(c.sortKey, now);
      if (!hasQuery) {
        const mandatory = c.unread > 0 || (!!selectedId && c.id === selectedId);
        if (recent) {
          if (keptRecent < INBOX_MAX_ROWS) keptRecent += 1;
          else if (!mandatory) continue;
        } else if (!mandatory) {
          continue;
        }
      } else if (!recent) {
        groups.Older.push(c);
        continue;
      }
    }

    groups[c.groupLabel].push(c);
  }

  return { groups, unreadCount };
}
