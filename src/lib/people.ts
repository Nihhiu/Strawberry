import type { AttachmentRef, Conversation, Message } from "./providers/types";

/**
 * Pessoas (modelo local, ligação MANUAL): um grupo criado pelo utilizador com
 * duas ou mais conversas DM da mesma pessoa (idealmente em plataformas
 * diferentes). Nunca há associação automática por nome/telefone/email e grupos
 * (`kind === "group"`) nunca entram numa pessoa.
 *
 * Módulo puro (sem store nem React): pode ser importado pelos testes Node.
 */
export interface Person {
  id: string;
  /** Ids de conversas DM ligadas, por ordem de ligação. A primeira manda no
   *  nome e no avatar automáticos (estável, não é a "mais recente"). */
  conversationIds: string[];
  /** Nome personalizado; vazio/ausente = título da primeira conversa ligada. */
  name?: string;
  /** Avatar escolhido; ausente = automático (avatar da primeira conversa). */
  avatar?: PersonAvatar;
  /** Nota local da pessoa ("só visível para ti"). */
  note?: string;
}

export type PersonAvatar =
  | { kind: "conversation"; conversationId: string }
  | { kind: "image"; dataUrl: string };

/** Avatar em base64 guardado no localStorage: limite defensivo (≈ 1,5 MB). */
export const MAX_PERSON_AVATAR_DATA_URL = 1_500_000;

export function isSafeAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("data:image/") &&
    value.length > 0 &&
    value.length <= MAX_PERSON_AVATAR_DATA_URL
  );
}

/** Só DMs podem ser ligadas a uma pessoa. */
export function isLinkableConversation(
  conversation: Pick<Conversation, "kind"> | null | undefined,
): boolean {
  return !!conversation && conversation.kind === "dm";
}

/** Gera um id local de pessoa (`person-…`), único face aos existentes. */
export function newPersonId(existing: readonly Person[] = []): string {
  const taken = new Set(existing.map((p) => p.id));
  for (let attempt = 0; attempt < 8; attempt++) {
    const random =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const id = `person-${random}`;
    if (!taken.has(id)) return id;
  }
  return `person-${Date.now().toString(36)}-${taken.size + 1}`;
}

export function personById(people: readonly Person[], personId: string): Person | undefined {
  return people.find((p) => p.id === personId);
}

export function personOfConversation(
  people: readonly Person[],
  conversationId: string,
): Person | undefined {
  return people.find((p) => p.conversationIds.includes(conversationId));
}

export interface LinkConversationsResult {
  people: Person[];
  personId: string;
  changed: boolean;
}

/**
 * Liga duas conversas DM na mesma pessoa. `primaryId` é a conversa a partir da
 * qual o utilizador agiu: quando é criada uma pessoa nova, fica em primeiro
 * (nome/avatar automáticos); ao fundir duas pessoas, a pessoa da conversa
 * primária prevalece (nome, nota e avatar) e recebe as conversas da outra.
 * Quando a primária ainda não tem pessoa, entra na pessoa da outra (no fim).
 */
export function linkConversations(
  people: readonly Person[],
  primaryId: string,
  otherId: string,
  newId: string,
): LinkConversationsResult {
  const primaryPerson = personOfConversation(people, primaryId);
  const otherPerson = personOfConversation(people, otherId);

  if (primaryId === otherId) {
    return { people: [...people], personId: primaryPerson?.id ?? "", changed: false };
  }
  if (primaryPerson && otherPerson && primaryPerson.id === otherPerson.id) {
    return { people: [...people], personId: primaryPerson.id, changed: false };
  }

  if (primaryPerson) {
    const ids = [...primaryPerson.conversationIds];
    const incoming = otherPerson
      ? [otherId, ...otherPerson.conversationIds.filter((id) => id !== otherId)]
      : [otherId];
    for (const id of incoming) {
      if (!ids.includes(id)) ids.push(id);
    }
    const nextPrimary: Person = { ...primaryPerson, conversationIds: ids };
    const nextPeople = people
      .filter((p) => p.id !== otherPerson?.id)
      .map((p) => (p.id === primaryPerson.id ? nextPrimary : p));
    return { people: nextPeople, personId: primaryPerson.id, changed: true };
  }

  if (otherPerson) {
    const ids = otherPerson.conversationIds.includes(primaryId)
      ? otherPerson.conversationIds
      : [...otherPerson.conversationIds, primaryId];
    const nextOther: Person = { ...otherPerson, conversationIds: ids };
    return {
      people: people.map((p) => (p.id === otherPerson.id ? nextOther : p)),
      personId: otherPerson.id,
      changed: true,
    };
  }

  const person: Person = { id: newId, conversationIds: [primaryId, otherId] };
  return { people: [...people, person], personId: newId, changed: true };
}

/**
 * Retira uma conversa da pessoa a que pertence (uma pessoa sem conversas
 * desaparece; um avatar escolhido a partir dessa conversa volta a automático).
 * Devolve o mesmo array quando a conversa não está ligada a ninguém.
 */
export function unlinkConversation(people: readonly Person[], conversationId: string): Person[] {
  const owner = personOfConversation(people, conversationId);
  if (!owner) return people as Person[];
  return people.flatMap((p) => {
    if (p.id !== owner.id) return [p];
    const conversationIds = p.conversationIds.filter((id) => id !== conversationId);
    if (conversationIds.length === 0) return [];
    if (p.avatar?.kind === "conversation" && p.avatar.conversationId === conversationId) {
      const { avatar: _avatar, ...rest } = p;
      return [{ ...rest, conversationIds }];
    }
    return [{ ...p, conversationIds }];
  });
}

/** Muda o nome da pessoa; vazio (ou só espaços) volta ao nome automático. */
export function renamePerson(
  people: readonly Person[],
  personId: string,
  name: string | null | undefined,
): Person[] {
  const trimmed = (name ?? "").trim();
  return people.map((p) => {
    if (p.id !== personId) return p;
    if (!trimmed) {
      if (p.name === undefined) return p;
      const { name: _name, ...rest } = p;
      return rest;
    }
    return p.name === trimmed ? p : { ...p, name: trimmed };
  });
}

/** Nota pessoal da pessoa; vazia (ou só espaços) remove a nota. */
export function setPersonNote(people: readonly Person[], personId: string, note: string): Person[] {
  const empty = note.trim().length === 0;
  return people.map((p) => {
    if (p.id !== personId) return p;
    if (empty) {
      if (p.note === undefined) return p;
      const { note: _note, ...rest } = p;
      return rest;
    }
    return p.note === note ? p : { ...p, note };
  });
}

/** Avatar da pessoa: `null` volta a automático; conversas têm de estar ligadas. */
export function setPersonAvatar(
  people: readonly Person[],
  personId: string,
  avatar: PersonAvatar | null | undefined,
): Person[] {
  return people.map((p) => {
    if (p.id !== personId) return p;
    if (!avatar) {
      if (p.avatar === undefined) return p;
      const { avatar: _avatar, ...rest } = p;
      return rest;
    }
    if (avatar.kind === "conversation") {
      if (!p.conversationIds.includes(avatar.conversationId)) return p;
      if (p.avatar?.kind === "conversation" && p.avatar.conversationId === avatar.conversationId) {
        return p;
      }
      return { ...p, avatar: { kind: "conversation", conversationId: avatar.conversationId } };
    }
    if (!isSafeAvatarDataUrl(avatar.dataUrl)) return p;
    return { ...p, avatar: { kind: "image", dataUrl: avatar.dataUrl } };
  });
}

/**
 * Normaliza pessoas persistidas: só conversas existentes e DM, sem ids
 * repetidos (a primeira pessoa ganha), sem pessoas vazias e sem avatares
 * inválidos ou pendurados em conversas que já não existem.
 */
export function cleanPeople(
  people: readonly Person[] | null | undefined,
  conversations: ReadonlyMap<string, Conversation>,
): Person[] {
  if (!Array.isArray(people)) return [];
  const out: Person[] = [];
  const claimed = new Set<string>();
  const seenPersonIds = new Set<string>();
  for (const raw of people) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Partial<Person>;
    if (typeof candidate.id !== "string" || !candidate.id) continue;
    if (seenPersonIds.has(candidate.id)) continue;
    const conversationIds: string[] = [];
    for (const cid of Array.isArray(candidate.conversationIds) ? candidate.conversationIds : []) {
      if (typeof cid !== "string" || claimed.has(cid) || conversationIds.includes(cid)) continue;
      const conversation = conversations.get(cid);
      if (!conversation || !isLinkableConversation(conversation)) continue;
      claimed.add(cid);
      conversationIds.push(cid);
    }
    if (conversationIds.length === 0) continue;
    seenPersonIds.add(candidate.id);

    const name = typeof candidate.name === "string" && candidate.name.trim() ? candidate.name.trim() : undefined;
    const note = typeof candidate.note === "string" && candidate.note.trim() ? candidate.note : undefined;
    const rawAvatar = candidate.avatar;
    let avatar: PersonAvatar | undefined;
    if (
      rawAvatar &&
      typeof rawAvatar === "object" &&
      (rawAvatar as PersonAvatar).kind === "conversation" &&
      typeof (rawAvatar as { conversationId?: unknown }).conversationId === "string" &&
      conversationIds.includes((rawAvatar as { conversationId: string }).conversationId)
    ) {
      avatar = {
        kind: "conversation",
        conversationId: (rawAvatar as { conversationId: string }).conversationId,
      };
    } else if (
      rawAvatar &&
      typeof rawAvatar === "object" &&
      (rawAvatar as PersonAvatar).kind === "image" &&
      isSafeAvatarDataUrl((rawAvatar as { dataUrl?: unknown }).dataUrl)
    ) {
      avatar = { kind: "image", dataUrl: (rawAvatar as { dataUrl: string }).dataUrl };
    }

    out.push({
      id: candidate.id,
      conversationIds,
      ...(name ? { name } : {}),
      ...(avatar ? { avatar } : {}),
      ...(note ? { note } : {}),
    });
  }
  return out;
}

/** Nome visível: o personalizado ou o título da primeira conversa ligada. */
export function personDisplayName(
  person: Person,
  byId: ReadonlyMap<string, Conversation>,
): string {
  const custom = person.name?.trim();
  if (custom) return custom;
  for (const id of person.conversationIds) {
    const conversation = byId.get(id);
    if (conversation) return conversation.title;
  }
  return "";
}

export interface PersonAvatarView {
  /** Conversa que dá iniciais/tom (e o avatar, quando não há override). */
  source?: Conversation;
  /** Imagem a mostrar (URL da conversa ou data URL carregada). */
  src?: string;
  initials: string;
  tone?: Conversation["tone"];
}

/**
 * Avatar efetivo: automático = primeira conversa ligada (estável); override =
 * avatar de outra conversa ligada ou imagem local. Um override pendurado numa
 * conversa que deixou de existir cai no automático.
 */
export function personAvatarView(
  person: Person,
  byId: ReadonlyMap<string, Conversation>,
): PersonAvatarView {
  const linked: Conversation[] = [];
  for (const id of person.conversationIds) {
    const conversation = byId.get(id);
    if (conversation) linked.push(conversation);
  }
  const auto = linked[0];
  const override = person.avatar;
  if (override?.kind === "image" && isSafeAvatarDataUrl(override.dataUrl)) {
    return {
      source: auto,
      src: override.dataUrl,
      initials: auto?.initials ?? "?",
      tone: auto?.tone,
    };
  }
  let source = auto;
  if (override?.kind === "conversation") {
    const chosen = linked.find((c) => c.id === override.conversationId);
    if (chosen) source = chosen;
  }
  return {
    source,
    src: source?.avatarUrl,
    initials: source?.initials ?? "?",
    tone: source?.tone,
  };
}

/** Uma conversa representativa por plataforma distinta (badges do avatar). */
export function personPlatformSources(
  person: Person,
  byId: ReadonlyMap<string, Conversation>,
): Conversation[] {
  const seen = new Set<string>();
  const out: Conversation[] = [];
  for (const id of person.conversationIds) {
    const conversation = byId.get(id);
    if (!conversation || seen.has(conversation.platformId)) continue;
    seen.add(conversation.platformId);
    out.push(conversation);
  }
  return out;
}

export function personUnread(conversations: readonly Conversation[]): number {
  return conversations.reduce((sum, c) => sum + Math.max(0, c.unread ?? 0), 0);
}

/** Ordena por atividade (sortKey decrescente) sem mutar a lista recebida. */
export function sortByRecent(conversations: readonly Conversation[]): Conversation[] {
  return [...conversations].sort((a, b) => b.sortKey - a.sortKey);
}

/**
 * Conversa a abrir ao clicar numa pessoa: a não-lida mais recente; sem
 * não-lidas, a mais recente. (As `members` já vêm filtradas pela vista.)
 */
export function pickPersonConversation(members: readonly Conversation[]): Conversation | null {
  const sorted = sortByRecent(members);
  return sorted.find((c) => c.unread > 0) ?? sorted[0] ?? null;
}

/** Arquivado efetivo de uma conversa: override local > valor da bridge. */
export function isConversationArchived(
  conversation: Pick<Conversation, "id" | "archived">,
  overrides: Readonly<Record<string, boolean>> | undefined,
): boolean {
  const override = overrides?.[conversation.id];
  return typeof override === "boolean" ? override : conversation.archived;
}

/** A pessoa está arquivada quando TODAS as conversas ligadas estão. */
export function isPersonArchived(
  person: Person,
  byId: ReadonlyMap<string, Conversation>,
  overrides: Readonly<Record<string, boolean>> | undefined,
): boolean {
  const linked = person.conversationIds
    .map((id) => byId.get(id))
    .filter((c): c is Conversation => !!c);
  return linked.length > 0 && linked.every((c) => isConversationArchived(c, overrides));
}

/**
 * Ids cujo override de arquivo deve ser limpo quando chega uma mensagem nova a
 * `conversationId`. Se a conversa está numa pessoa arquivada por inteiro
 * (todas com override `true`), desarquiva a pessoa toda; se só a própria
 * conversa estava arquivada, desarquiva apenas essa (as arquivadas
 * individualmente continuam arquivadas).
 */
export function autoUnarchiveIdsOnNewMessage(
  people: readonly Person[],
  conversationId: string,
  overrides: Readonly<Record<string, boolean>> | undefined,
): string[] {
  if (overrides?.[conversationId] !== true) return [];
  const person = personOfConversation(people, conversationId);
  const linked = person?.conversationIds ?? [conversationId];
  const ids = new Set<string>([conversationId]);
  if (person && linked.length > 0 && linked.every((id) => overrides[id] === true)) {
    for (const id of linked) ids.add(id);
  }
  return [...ids];
}

/** Anexos recolhidos das mensagens guardadas, mais recentes primeiro. */
export interface CollectedAttachment {
  key: string;
  conversationId: string;
  messageId: string;
  attachment: AttachmentRef;
  /** Epoch ms da mensagem (0 quando a bridge não o fornece). */
  ts: number;
}

export function isImageAttachment(attachment: AttachmentRef): boolean {
  return attachment.kind === "image" || !!attachment.mimeType?.startsWith("image/");
}

/** Categoria de apresentação de um anexo no separador «Ficheiros». */
export type AttachmentCategory = "image" | "video" | "audio" | "sticker" | "file";

/**
 * Categoria pelo `kind` da bridge, com fallback pelo `mimeType` (como na
 * bolha da mensagem). `sticker` manda primeiro: um sticker webp/vídeo é
 * sticker, não imagem/vídeo. A URL não conta — uma imagem sem URL continua
 * imagem (só perde a miniatura, nunca cai em «Ficheiros»).
 */
export function attachmentCategory(attachment: AttachmentRef): AttachmentCategory {
  if (attachment.kind === "sticker") return "sticker";
  if (isImageAttachment(attachment)) return "image";
  if (attachment.kind === "video" || attachment.mimeType?.startsWith("video/")) return "video";
  if (
    attachment.kind === "audio" ||
    attachment.kind === "voice" ||
    attachment.mimeType?.startsWith("audio/")
  ) {
    return "audio";
  }
  return "file";
}

/** Anexos agrupados por categoria, preservando a ordem dentro de cada grupo. */
export function groupAttachmentsByCategory(
  entries: readonly CollectedAttachment[],
): Record<AttachmentCategory, CollectedAttachment[]> {
  const groups: Record<AttachmentCategory, CollectedAttachment[]> = {
    image: [],
    video: [],
    audio: [],
    sticker: [],
    file: [],
  };
  for (const entry of entries) groups[attachmentCategory(entry.attachment)].push(entry);
  return groups;
}

function messageTs(message: Message): number {
  if (typeof message.ts === "number" && Number.isFinite(message.ts)) return message.ts;
  if (typeof message.sentAt === "number" && Number.isFinite(message.sentAt)) return message.sentAt;
  return 0;
}

/**
 * Anexos de todas as mensagens guardadas das conversas pedidas, do mais
 * recente para o mais antigo (mensagens sem timestamp vão no fim; dentro do
 * mesmo instante, a ordem de leitura mais tardia ganha). Mensagens apagadas
 * (tombstone) ficam de fora.
 */
export function collectAttachments(
  messagesByConversation: Readonly<Record<string, readonly Message[] | undefined>>,
  conversationIds: readonly string[],
): CollectedAttachment[] {
  const collected: Array<CollectedAttachment & { order: number; index: number }> = [];
  let order = 0;
  const seenConversations = new Set<string>();
  for (const conversationId of conversationIds) {
    if (seenConversations.has(conversationId)) continue;
    seenConversations.add(conversationId);
    const list = messagesByConversation[conversationId] ?? [];
    for (const message of list) {
      if (message.deleted) continue;
      if (!message.attachments?.length) continue;
      const ts = messageTs(message);
      const messageOrder = order++;
      message.attachments.forEach((attachment, index) => {
        collected.push({
          key: `${conversationId}:${message.id}:${index}`,
          conversationId,
          messageId: message.id,
          attachment,
          ts,
          order: messageOrder,
          index,
        });
      });
    }
  }
  collected.sort((a, b) => b.ts - a.ts || b.order - a.order || a.index - b.index);
  return collected.map(({ order: _order, index: _index, ...rest }) => rest);
}

/**
 * Funde o cache efémero de anexos (páginas extraídas sem guardar as
 * mensagens) com os anexos derivados das mensagens já carregadas em store.
 * Dedupe por `key` (`cid:messageId:index`, a mesma de `collectAttachments`):
 * em empate, a entrada derivada das carregadas vence (é a fresca localmente);
 * as restantes do cache mantêm-se. Ordem final `ts` desc; dentro do mesmo
 * `ts`, a ordem de chegada é estável (cache primeiro, só-derivadas depois
 * pela ordem derivada) — suficiente para v1.
 */
export function mergeCollectedAttachments(
  cached: readonly CollectedAttachment[],
  derived: readonly CollectedAttachment[],
): CollectedAttachment[] {
  const byKey = new Map<string, CollectedAttachment>();
  for (const entry of cached) {
    if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  }
  for (const entry of derived) {
    byKey.set(entry.key, entry);
  }
  const merged = [...byKey.values()];
  merged.sort((a, b) => b.ts - a.ts);
  return merged;
}
