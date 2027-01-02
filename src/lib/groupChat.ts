import { isAttachmentPlaceholderText } from "./attachments.ts";
import { initialsFromName } from "./initials.ts";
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
  /** Origem do nome (contacto > nome escolhido no WhatsApp > fallback). */
  nameSource?: ConversationMember["nameSource"];
  /** JIDs/ids alternativos (PN/LID) do mesmo membro; inclui o `id` canónico
   *  quando a fonte forneceu aliases. */
  aliases?: string[];
  /** Descrição/estado público do perfil, quando o provider o fornece. */
  about?: string;
}

export function isGroup(
  conversation: Pick<Conversation, "kind"> | null | undefined,
): boolean {
  return conversation?.kind === "group";
}

export function memberInitials(name: string): string {
  return initialsFromName(name);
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

function normalizeNameSource(
  value: unknown,
): ConversationMember["nameSource"] | undefined {
  return value === "contact" || value === "profile" || value === "fallback"
    ? value
    : undefined;
}

/** Aliases normalizados (trim, sem vazios, dedupe case-insensitive) + o id
 *  canónico. `undefined` quando a fonte não trouxe nenhum alias válido. */
function normalizeAliases(raw: unknown, canonicalId: string): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== "string") return;
    const trimmed = value.trim();
    if (!trimmed) return;
    const key = nameKey(trimmed);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };
  add(canonicalId);
  for (const value of raw) add(value);
  const hasExtra = out.length > (out[0] ? 1 : 0);
  return out.length > 0 && hasExtra ? out : undefined;
}

/** Membros do grupo prontos para a UI (lista vazia se a bridge não os enviar). */
export function groupMembers(
  conversation: Pick<Conversation, "members"> | null | undefined,
  /** Nome local do utilizador para substituir o nome do provider no membro `isSelf`. */
  selfName?: string,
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
    const nameSource = normalizeNameSource(member.nameSource);
    const aliases = normalizeAliases(member.aliases, id);
    const about =
      typeof member.about === "string" && member.about.trim() ? member.about.trim() : undefined;
    const isSelf = member.isSelf === true;
    const localSelfName = isSelf && selfName?.trim() ? selfName.trim() : "";
    const displayName = localSelfName || name;
    out.push({
      id,
      name: displayName,
      initials: localSelfName
        ? memberInitials(localSelfName)
        : member.initials?.trim() || memberInitials(name),
      tone: member.tone ?? memberTone(id || name),
      ...(member.avatarUrl ? { avatarUrl: member.avatarUrl } : {}),
      ...(role ? { role } : {}),
      isSelf,
      ...(nameSource ? { nameSource } : {}),
      ...(aliases ? { aliases } : {}),
      ...(about ? { about } : {}),
    });
  });
  return out;
}

export function firstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0];
}

/** Quem escreveu a mensagem: por `authorId`/alias, senão pelo nome; fallback sintético. */
export function resolveAuthor(
  message: Pick<Message, "authorId" | "authorName">,
  members: readonly GroupMember[],
): GroupMember {
  const authorId = message.authorId?.trim();
  if (authorId) {
    const byId = members.find(
      (m) => m.id === authorId || (m.aliases?.includes(authorId) ?? false),
    );
    if (byId) return byId;
    const wanted = idVariants(authorId);
    const byVariant = members.find((m) =>
      memberIdVariants(m).some((candidate) => wanted.includes(candidate)),
    );
    if (byVariant) return byVariant;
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

/** Texto visível de uma mensagem para preview (undefined = apagada/sem conteúdo).
 *  Placeholders antigos de anexo (`[CIOP.gp]`/`CIOP.gp`) contam como "sem
 *  texto": cai para `📎 <primeiro anexo>`, ou undefined sem anexos. */
export function visibleMessageText(
  message: Pick<Message, "text" | "attachments" | "deleted">,
): string | undefined {
  if (message.deleted) return undefined;
  const text = message.text?.trim();
  if (text) {
    if (text === "[mensagem apagada]") return undefined;
    if (!isAttachmentPlaceholderText(message.text, message.attachments)) return text;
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
    const wanted = idVariants(raw);
    const member =
      members.find((m) => memberIdVariants(m).some((candidate) => wanted.includes(candidate))) ??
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

export interface SidebarReceipt {
  /** Chave estável da mensagem (clientId ou id), para o glifo e eventos live. */
  messageKey: string;
  status: MessageStatus;
}

/**
 * Recibo da última mensagem visível de uma conversa, quando é minha — o mesmo
 * critério de `conversationPreview`, que decide o texto mostrado na sidebar.
 * Se a última mensagem for de outra pessoa, ou falhou, não há checks.
 * Em grupos aplica `receiptStatusFor` (sem leitores confirmados = delivered).
 */
export function conversationLastReceipt(
  list: readonly Message[] | undefined,
  conversation: Pick<Conversation, "kind" | "members">,
  hiddenIds?: readonly string[],
): SidebarReceipt | undefined {
  if (!list?.length) return undefined;
  const hidden = new Set(hiddenIds ?? []);
  const isGroupConversation = isGroup(conversation);
  const members = isGroupConversation ? groupMembers(conversation) : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const message = list[i];
    if (!message || hidden.has(message.id)) continue;
    if (visibleMessageText(message) === undefined) continue;
    if (message.side !== "out") return undefined;
    const status = isGroupConversation
      ? receiptStatusFor(message, members)
      : message.status;
    if (
      status === "sending" ||
      status === "sent" ||
      status === "received" ||
      status === "delivered" ||
      status === "read"
    ) {
      return { messageKey: message.clientId ?? message.id, status };
    }
    return undefined;
  }
  return undefined;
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
    (member) =>
      nameKey(member.name).includes(needle) ||
      nameKey(member.id).includes(needle) ||
      (member.aliases?.some((alias) => nameKey(alias).includes(needle)) ?? false),
  );
}

/**
 * DM correspondente a um membro do grupo: mesma conta/provider, `kind: "dm"`,
 * `externalId` igual ao id (ou alias PN/LID) do membro. Prefere a mesma
 * plataforma e não arquivadas; conversas escondidas localmente não contam.
 */
export function findDirectConversation(
  member: Pick<GroupMember, "id" | "aliases">,
  group: Pick<Conversation, "providerId" | "accountId" | "platformId" | "externalId">,
  conversations: readonly Conversation[],
  hiddenIds?: readonly string[],
): Conversation | undefined {
  const account = group.accountId ?? group.providerId;
  const targets = new Set(memberIdVariants(member));
  const hidden = new Set(hiddenIds ?? []);
  let best: Conversation | undefined;
  let bestScore = -1;
  for (const candidate of conversations) {
    if (candidate.kind !== "dm" || candidate.id === "" || hidden.has(candidate.id)) continue;
    if (candidate.providerId !== group.providerId) continue;
    if ((candidate.accountId ?? candidate.providerId) !== account) continue;
    if (!idVariants(candidate.externalId).some((variant) => targets.has(variant))) continue;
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

/** Variantes de identificação do membro: id canónico + aliases (PN/LID). */
function memberIdVariants(member: Pick<GroupMember, "id" | "aliases">): string[] {
  const out = new Set<string>();
  for (const value of [member.id, ...(member.aliases ?? [])]) {
    for (const variant of idVariants(value)) out.add(variant);
  }
  return [...out];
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
        memberIdVariants(m).some((candidate) => wanted.includes(candidate)),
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
