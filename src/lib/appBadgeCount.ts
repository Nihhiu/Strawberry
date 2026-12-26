export interface BadgeConversation {
  id: string;
  archived: boolean;
  unread: number;
}

export interface BadgeState {
  conversations: readonly BadgeConversation[];
  hiddenConversationIds: readonly string[];
  conversationArchiveOverrides: Readonly<Record<string, boolean>>;
  unreadConversationIds: readonly string[];
}

/**
 * Total de mensagens não lidas nas conversas ativas — exatamente o mesmo
 * critério do badge «Inbox» na Sidebar. Conversas silenciadas continuam a
 * contar (como no Discord/WhatsApp); arquivadas e removidas localmente não.
 */
export function computeAppBadgeCount(state: BadgeState): number {
  const hidden = new Set(state.hiddenConversationIds);
  const unreadIds = new Set(state.unreadConversationIds);
  let total = 0;
  for (const c of state.conversations) {
    if (hidden.has(c.id)) continue;
    const archived = state.conversationArchiveOverrides[c.id] ?? c.archived;
    if (archived) continue;
    total += unreadIds.has(c.id) && c.unread === 0 ? 1 : c.unread;
  }
  return Math.max(0, total);
}
