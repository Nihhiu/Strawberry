import { pickPersonConversation, sortByRecent } from "./people.ts";
import type { SpaceRef, Conversation } from "./providers/types.ts";

/**
 * Espaços do provider (ex.: comunidades WhatsApp, servidores Discord): um
 * espaço-mãe com vários subgrupos. O espaço NÃO é uma conversa: cada subgrupo
 * é uma conversa real com `kind: "group"` e um snapshot `space` desnormalizado.
 * A agregação aqui é apenas derivada (como as pessoas, mas automática e só
 * de grupos — nunca DMs). Módulo puro (sem store nem React).
 */
export interface SpaceEntry {
  /** Chave estável (o próprio id do espaço, já prefixado pela bridge adapter). */
  key: string;
  /** Id do espaço (já prefixado pela bridge adapter, ex. `acc:123@g.us`). */
  id: string;
  ref: SpaceRef;
  /** Todos os subgrupos existentes, mais recentes primeiro. */
  groups: Conversation[];
  announce?: Conversation;
  /** Subgrupo mais recente: preview/hora/grupo da linha. */
  primary: Conversation;
  unread: number;
  /** Conversa a abrir ao clicar: não-lida mais recente, senão a mais recente. */
  openTarget: Conversation;
}

export function spaceKeyOf(
  conversation: Pick<Conversation, "kind" | "space"> | null | undefined,
): string | null {
  if (!conversation || conversation.kind !== "group") return null;
  return conversation.space?.id || null;
}

/** Ref merged: prefere snapshot com descrição/avatar quando divergem. */
function mergeRef(groups: readonly Conversation[]): SpaceRef {
  let ref = groups[0].space!;
  for (const g of groups) {
    const c = g.space!;
    if (!ref.description && c.description) ref = { ...ref, description: c.description };
    if (!ref.avatarUrl && c.avatarUrl) ref = { ...ref, avatarUrl: c.avatarUrl };
    if (c.title && (!ref.title || ref.title === ref.id)) ref = { ...ref, title: c.title };
  }
  return ref;
}

export function buildSpaceIndex(conversations: readonly Conversation[]): Map<string, SpaceEntry> {
  const byKey = new Map<string, Conversation[]>();
  for (const c of conversations) {
    const key = spaceKeyOf(c);
    if (!key) continue;
    const list = byKey.get(key);
    if (list) list.push(c);
    else byKey.set(key, [c]);
  }
  const index = new Map<string, SpaceEntry>();
  for (const [key, raw] of byKey) {
    const groups = sortByRecent(raw);
    const ref = mergeRef(groups);
    const announce = groups.find((g) => g.isSpaceAnnounce);
    index.set(key, {
      key,
      id: ref.id,
      ref,
      groups,
      ...(announce ? { announce } : {}),
      primary: groups[0],
      unread: groups.reduce((sum, g) => sum + Math.max(0, g.unread ?? 0), 0),
      openTarget: pickPersonConversation(groups) ?? groups[0],
    });
  }
  return index;
}

export function spaceOf(conversation: Conversation): SpaceRef | undefined {
  return conversation.kind === "group" ? conversation.space : undefined;
}

/** Ordem de apresentação: comunicados primeiro, depois atividade recente. */
export function sortSpaceGroups(groups: readonly Conversation[]): Conversation[] {
  return sortByRecent(groups).sort((a, b) => {
    const aa = a.isSpaceAnnounce ? 0 : 1;
    const bb = b.isSpaceAnnounce ? 0 : 1;
    return aa - bb;
  });
}
