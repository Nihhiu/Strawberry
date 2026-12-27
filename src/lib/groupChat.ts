import { conversationDetail } from "./conversationDetail.ts";
import type {
  AvatarTone,
  Conversation,
  ConversationMember,
  Message,
  MessageStatus,
  TypingParticipant,
} from "./providers/types";

/**
 * Regras puras de conversas em grupo: identidade de quem escreve, preview da
 * sidebar, leitores por membro (watermark estilo Instagram) e salto para a DM
 * de um membro. Sem React nem store — testado em `groupChat.test.mjs`.
 */

const TONES: readonly AvatarTone[] = ["peach", "berry", "plum", "mint", "sky"];

/** Membro já normalizado para a UI (iniciais/tom sempre preenchidos). */
export interface GroupMember {
  id: string;
  name: string;
  initials: string;
  tone: AvatarTone;
  avatarUrl?: string;
  role?: ConversationMember["role"];
  isSelf: boolean;
}

export function isGroup(
  conversation: Pick<Conversation, "kind"> | null | undefined,
): boolean {
  return conversation?.kind === "group";
}

export function memberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  return (
    Array.from(parts[0])[0] + Array.from(parts[parts.length - 1])[0]
  ).toUpperCase();
}

/** Tom estável derivado do id/nome: o mesmo membro tem sempre o mesmo avatar. */
export function memberTone(key: string): AvatarTone {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return TONES[Math.abs(hash) % TONES.length];
}

function nameKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Membros do grupo prontos para a UI (lista vazia se a bridge não os enviar). */
export function groupMembers(
  conversation: Pick<Conversation, "members"> | null | undefined,
): GroupMember[] {
  const raw = conversation?.members;
  if (!Array.isArray(raw)) return [];
  const out: GroupMember[] = [];
  raw.forEach((member, index) => {
    if (!member || typeof member.name !== "string") return;
    const name = member.name.trim() || "?";
    const id =
      typeof member.id === "string" && member.id.trim() ? member.id.trim() : `member-${index}`;
    const role =
      member.role === "owner" || member.role === "admin" || member.role === "member"
        ? member.role
        : undefined;
    out.push({
      id,
      name,
      initials: member.initials?.trim() || memberInitials(name),
      tone: member.tone ?? memberTone(id || name),
      ...(member.avatarUrl ? { avatarUrl: member.avatarUrl } : {}),
      ...(role ? { role } : {}),
      isSelf: member.isSelf === true,
    });
  });
  return out;
}

export function firstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0];
}

/** Quem escreveu a mensagem: por `authorId`, senão pelo nome; fallback sintético. */
export function resolveAuthor(
  message: Pick<Message, "authorId" | "authorName">,
  members: readonly GroupMember[],
): GroupMember {
  const authorId = message.authorId?.trim();
  if (authorId) {
    const byId = members.find((m) => m.id === authorId);
    if (byId) return byId;
  }
  const byName = message.authorName ? nameKey(message.authorName) : "";
  if (byName) {
    const match = members.find((m) => nameKey(m.name) === byName);
    if (match) return match;
  }
  const name = message.authorName?.trim() || "?";
  const key = authorId || name;
  return {
    id: key,
    name,
    initials: memberInitials(name),
    tone: memberTone(key),
    isSelf: false,
  };
}

/** Texto visível de uma mensagem para preview (undefined = apagada/sem conteúdo). */
export function visibleMessageText(
  message: Pick<Message, "text" | "attachments" | "deleted">,
): string | undefined {
  if (message.deleted) return undefined;
  const text = message.text?.trim();
  if (text) {
    if (text === "[mensagem apagada]") return undefined;
    return text;
  }
  if (message.attachments?.length) return `📎 ${message.attachments[0].name}`;
  return undefined;
}

/**
 * Preview de uma mensagem na sidebar: em grupos, mensagens recebidas levam o
 * primeiro nome do autor (`Sofia: tokens v1.0…`); as minhas ficam sem prefixo.
 */
export function groupPreviewText(
  message: Pick<Message, "text" | "attachments" | "deleted" | "side" | "authorName" | "authorId">,
  members: readonly GroupMember[],
): string | undefined {
  const body = visibleMessageText(message);
  if (body === undefined) return undefined;
  if (message.side === "out") return body;
  const author = resolveAuthor(message, members);
  const name = firstName(author.name);
  return name ? `${name}: ${body}` : body;
}

/** Última mensagem visível da conversa, já formatada para a sidebar. */
export function conversationPreview(
  list: readonly Message[],
  conversation: Pick<Conversation, "kind" | "members">,
  hiddenIds?: readonly string[],
): string | undefined {
  const hidden = new Set(hiddenIds ?? []);
  const isGroupConversation = isGroup(conversation);
  const members = isGroupConversation ? groupMembers(conversation) : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const message = list[i];
    if (!message || hidden.has(message.id)) continue;
    const preview = isGroupConversation
      ? groupPreviewText(message, members)
      : visibleMessageText(message);
    if (preview !== undefined) return preview;
  }
  return undefined;
}

/**
 * Membros (que não eu) que leram a mensagem, pela ordem de `members`.
 * `readBy` aceita id do membro ou o seu nome; valores desconhecidos ficam como
 * chip pelo nome cru (sem inventar identidade).
 */
export function groupReaders(
  message: Pick<Message, "readBy">,
  members: readonly GroupMember[],
): GroupMember[] {
  if (!message.readBy?.length) return [];
  const out: GroupMember[] = [];
  const seen = new Set<string>();
  for (const raw of message.readBy) {
    if (typeof raw !== "string") continue;
    const key = nameKey(raw);
    if (!key) continue;
    const member =
      members.find((m) => nameKey(m.id) === key) ??
      members.find((m) => nameKey(m.name) === key);
    if (member?.isSelf) continue;
    const id = member ? member.id : raw;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(
      member ?? {
        id: raw,
        name: raw,
        initials: memberInitials(raw),
        tone: memberTone(raw),
        isSelf: false,
      },
    );
  }
  const order = new Map(members.map((m, index) => [m.id, index] as const));
  return out.sort(
    (a, b) => (order.get(a.id) ?? members.length) - (order.get(b.id) ?? members.length),
  );
}

/**
 * Watermark estilo Instagram: para cada membro, a ÚLTIMA mensagem enviada
 * (minha, não apagada) que ele leu. Devolve `messageId → membros`; membros sem
 * leitura observada não aparecem em lado nenhum.
 */
export function readWatermarks(
  messages: readonly Message[],
  members: readonly GroupMember[],
): Map<string, GroupMember[]> {
  const byMessage = new Map<string, GroupMember[]>();
  const others = members.filter((m) => !m.isSelf);
  if (others.length === 0) return byMessage;
  const placed = new Set<string>();
  for (let i = messages.length - 1; i >= 0 && placed.size < others.length; i--) {
    const message = messages[i];
    if (!message || message.side !== "out" || message.deleted) continue;
    if (message.text === "[mensagem apagada]") continue;
    if (!message.readBy?.length) continue;
    const readers = groupReaders(message, members);
    const fresh: GroupMember[] = [];
    for (const reader of readers) {
      const key =
        reader.id === reader.name ? `name:${nameKey(reader.name)}` : `id:${reader.id}`;
      if (placed.has(key)) continue;
      placed.add(key);
      fresh.push(reader);
    }
    if (fresh.length) byMessage.set(message.id, fresh);
  }
  return byMessage;
}

/**
 * Estado efetivo do recibo numa conversa. Em grupos o estado `read` sem
 * `readBy` (ou só com leitores locais) nunca acende o gradiente: a bridge não
 * confirmou quem leu, por isso fica em `delivered` (dois checks).
 */
export function receiptStatusFor(
  message: Pick<Message, "status" | "readBy">,
  members: readonly GroupMember[],
): MessageStatus {
  if (message.status !== "read") return message.status;
  return groupReaders(message, members).length > 0 ? "read" : "delivered";
}

const ROLE_RANK: Record<NonNullable<ConversationMember["role"]>, number> = {
  owner: 0,
  admin: 1,
  member: 2,
};

/** Ordem da lista de membros: proprietário, administradores, depois alfabética. */
export function orderedMembers(members: readonly GroupMember[]): GroupMember[] {
  const rank = (member: GroupMember) =>
    member.role ? ROLE_RANK[member.role] : ROLE_RANK.member;
  return [...members].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

export function filterMembers(
  members: readonly GroupMember[],
  query: string,
): GroupMember[] {
  const needle = nameKey(query);
  if (!needle) return [...members];
  return members.filter(
    (member) => nameKey(member.name).includes(needle) || nameKey(member.id).includes(needle),
  );
}

/**
 * DM correspondente a um membro do grupo: mesma conta/provider, `kind: "dm"`,
 * `externalId` igual ao id do membro. Prefere a mesma plataforma e não
 * arquivadas; conversas escondidas localmente não contam.
 */
export function findDirectConversation(
  member: Pick<GroupMember, "id">,
  group: Pick<Conversation, "providerId" | "accountId" | "platformId" | "externalId">,
  conversations: readonly Conversation[],
  hiddenIds?: readonly string[],
): Conversation | undefined {
  const account = group.accountId ?? group.providerId;
  const target = nameKey(member.id);
  const hidden = new Set(hiddenIds ?? []);
  let best: Conversation | undefined;
  let bestScore = -1;
  for (const candidate of conversations) {
    if (candidate.kind !== "dm" || candidate.id === "" || hidden.has(candidate.id)) continue;
    if (candidate.providerId !== group.providerId) continue;
    if ((candidate.accountId ?? candidate.providerId) !== account) continue;
    if (nameKey(candidate.externalId) !== target) continue;
    const score =
      (candidate.platformId === group.platformId ? 2 : 0) + (candidate.archived ? 0 : 1);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

function idVariants(id: string): string[] {
  const raw = id.trim();
  if (!raw) return [];
  const user = (raw.split("@")[0] ?? "").split(":")[0] ?? "";
  const out = new Set<string>([nameKey(raw), nameKey(user)]);
  for (const variant of [raw, user]) {
    const digits = variant.replace(/\D/g, "");
    if (digits.length >= 3) out.add(digits);
  }
  return [...out].filter(Boolean);
}

/**
 * Atribuição de typing num grupo: cruza os participantes recebidos da bridge
 * (id/nome do provider) com os membros do grupo, ignorando o próprio
 * utilizador (o eco da nossa escrita não deve aparecer) e duplicados.
 */
export function resolveTypingActors(
  actors: readonly TypingParticipant[],
  members: readonly GroupMember[],
): GroupMember[] {
  const out: GroupMember[] = [];
  const seen = new Set<string>();
  for (const actor of actors) {
    const actorId = actor.id?.trim() ?? "";
    let member: GroupMember | undefined;
    if (actorId) {
      const wanted = idVariants(actorId);
      member = members.find((m) =>
        idVariants(m.id).some((candidate) => wanted.includes(candidate)),
      );
    }
    if (!member && actor.name?.trim()) {
      const wantedName = nameKey(actor.name);
      member = members.find(
        (m) => nameKey(m.name) === wantedName || nameKey(firstName(m.name)) === wantedName,
      );
    }
    const name = actor.name?.trim() || member?.name || actorId;
    if (!name) continue;
    const resolved: GroupMember = member
      ? {
          ...member,
          ...(actor.name?.trim() ? { name: actor.name.trim() } : {}),
          ...(actor.avatarUrl ? { avatarUrl: actor.avatarUrl } : {}),
        }
      : {
          id: actorId || name,
          name,
          initials: memberInitials(name),
          tone: memberTone(actorId || name),
          ...(actor.avatarUrl ? { avatarUrl: actor.avatarUrl } : {}),
          isSelf: false,
        };
    if (resolved.isSelf) continue;
    const dedupeKey = nameKey(resolved.id || resolved.name);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push(resolved);
  }
  return out;
}

/** Frase do indicador de typing atribuído ("Ana está a escrever", "Ana e …"). */
export function typingLabelFor(
  actors: readonly GroupMember[],
  t: (
    key: "chat.typingOne" | "chat.typingTwo" | "chat.typingMany",
    vars?: Record<string, string | number>,
  ) => string,
): string {
  const names = actors.map((actor) => firstName(actor.name) || actor.name).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length === 1) return t("chat.typingOne", { name: names[0] });
  if (names.length === 2) return t("chat.typingTwo", { first: names[0], second: names[1] });
  return t("chat.typingMany", { first: names[0], count: names.length - 1 });
}

/**
 * Linha de contexto de uma conversa (header e drawer): em grupos com membros,
 * `Grupo · N membros`; caso contrário, o detalhe normal (subtitle limpo).
 */
export function conversationSubtitle(
  conversation: Conversation,
  groupLabel: string,
  memberCountLabel?: (count: number) => string,
): string {
  if (conversation.kind === "group" && memberCountLabel) {
    const count = groupMembers(conversation).length;
    if (count > 0) return `${groupLabel} · ${memberCountLabel(count)}`;
  }
  return conversationDetail(conversation, groupLabel);
}
