import {
  firstName,
  memberInitials,
  memberTone,
  type GroupMember,
} from "./groupChat.ts";
import type { Conversation } from "./providers/types";

/**
 * Tags de menção (`@252466817962215`, `@uuid`, `@nome`): parsing puro do
 * texto, resolução contra membros do grupo/DMs conhecidas e diretório para a
 * UI. Sem React nem store — testado em `mentions.test.mjs`.
 */

export interface MentionSegment {
  kind: "text" | "mention";
  text: string;
  /** Identificador escrito depois do `@` (sem o `@`). */
  handle?: string;
}

const MENTION_RE = /@([0-9A-Za-z][0-9A-Za-z_.+\-]{1,})/g;
const ALLOWED_BEFORE = /[\s([{<"',;:]/;

/**
 * Separa menções do resto do texto. Só considera `@handle` no início ou
 * depois de espaço/pontuação de abertura (nunca e-mails como `a@b.com`), e
 * descarta pontuação final (`.`/`-`) que pertença à frase.
 */
export function splitMentions(text: string): MentionSegment[] {
  if (!text || !text.includes("@")) return text ? [{ kind: "text", text }] : [];
  const out: MentionSegment[] = [];
  let cursor = 0;
  MENTION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MENTION_RE.exec(text))) {
    const start = match.index;
    if (start > 0 && !ALLOWED_BEFORE.test(text[start - 1])) continue;
    const handle = match[1].replace(/[.\-]+$/, "");
    if (handle.length < 2) continue;
    const tokenEnd = start + 1 + handle.length;
    if (start > cursor) out.push({ kind: "text", text: text.slice(cursor, start) });
    out.push({ kind: "mention", text: text.slice(start, tokenEnd), handle });
    cursor = tokenEnd;
    MENTION_RE.lastIndex = tokenEnd;
  }
  if (cursor < text.length) out.push({ kind: "text", text: text.slice(cursor) });
  return out.length ? out : [{ kind: "text", text }];
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Parte local de um id de provider (JID `252...@s.whatsapp.net` ou `252...:12@s.whatsapp.net`). */
function idUserPart(id: string): string {
  const beforeServer = id.trim().split("@")[0] ?? "";
  return beforeServer.split(":")[0] ?? "";
}

function idCandidates(id: string): string[] {
  const raw = id.trim();
  if (!raw) return [];
  const user = idUserPart(raw);
  const out = new Set<string>([fold(raw), fold(user)]);
  for (const variant of [raw, user]) {
    const digits = variant.replace(/\D/g, "");
    if (digits) out.add(digits);
  }
  return [...out].filter(Boolean);
}

function handleCandidates(handle: string): string[] {
  const raw = handle.trim().replace(/^@/, "");
  const out = new Set<string>([fold(raw)]);
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 3) out.add(digits);
  return [...out].filter(Boolean);
}

/** Candidatos de identificação de um membro: id canónico + aliases (PN/LID). */
function memberCandidates(member: Pick<GroupMember, "id" | "aliases">): string[] {
  const out = new Set<string>();
  for (const value of [member.id, ...(member.aliases ?? [])]) {
    for (const candidate of idCandidates(value)) out.add(candidate);
  }
  return [...out];
}

/**
 * Encontra o membro referido por uma tag: id completo, parte local do JID,
 * só dígitos (número), aliases conhecidos (PN/LID), nome completo ou primeiro
 * nome. Devolve undefined se a tag não corresponder a ninguém conhecido.
 * O id canónico tem prioridade sobre aliases, e ambos sobre o nome.
 */
export function resolveMention(
  handle: string,
  members: readonly GroupMember[],
): GroupMember | undefined {
  const wanted = handleCandidates(handle);
  if (wanted.length === 0) return undefined;
  for (const member of members) {
    const ids = idCandidates(member.id);
    if (wanted.some((w) => ids.includes(w))) return member;
  }
  for (const member of members) {
    const aliases = (member.aliases ?? []).flatMap((alias) => idCandidates(alias));
    if (aliases.length && wanted.some((w) => aliases.includes(w))) return member;
  }
  const wantedNames = [fold(handle), fold(handle.replace(/^@/, ""))];
  for (const member of members) {
    const full = fold(member.name);
    const first = fold(firstName(member.name));
    if (wantedNames.includes(full) || (first && wantedNames.includes(first))) return member;
  }
  return undefined;
}

/** Texto visível da tag: nome próprio do membro conhecido, senão o handle cru. */
export function mentionLabel(handle: string, member?: GroupMember): string {
  const rawName = member ? (firstName(member.name) || member.name).trim() : "";
  // Nomes escolhidos podem já incluir o @ (ex.: @username): nunca duplicar.
  const name = rawName.replace(/^@+/, "").trim();
  const display = name && name !== "?" ? name : handle.replace(/^@+/, "");
  return `@${display}`;
}

/**
 * Diretório de menções: membros do grupo (se existirem) + DMs visíveis, para
 * uma tag `@número`/`@id` continuar resolúvel mesmo em DMs ou quando o membro
 * não veio na lista do grupo. Preserva `nameSource`/`aliases` dos membros;
 * DMs entram com `aliases` vazios. DMs cujo id (ou alias) já coincide com um
 * membro não duplicam.
 */
export function mentionDirectory(
  members: readonly GroupMember[],
  conversations: readonly Conversation[],
  hiddenIds?: readonly string[],
): GroupMember[] {
  const out: GroupMember[] = members.map((member) => ({
    ...member,
    ...(member.aliases ? { aliases: [...member.aliases] } : {}),
  }));
  const hidden = new Set(hiddenIds ?? []);
  const seen = new Set<string>();
  for (const member of out) for (const key of memberCandidates(member)) seen.add(key);
  for (const conversation of conversations) {
    if (conversation.kind !== "dm" || hidden.has(conversation.id)) continue;
    const id = conversation.externalId?.trim();
    if (!id) continue;
    const keys = idCandidates(id);
    if (keys.some((key) => seen.has(key))) continue;
    for (const key of keys) seen.add(key);
    const name = conversation.title.trim() || id;
    out.push({
      id,
      name,
      initials: conversation.initials?.trim() || memberInitials(name),
      tone: conversation.tone ?? memberTone(id),
      ...(conversation.avatarUrl ? { avatarUrl: conversation.avatarUrl } : {}),
      isSelf: false,
      aliases: [],
    });
  }
  return out;
}
