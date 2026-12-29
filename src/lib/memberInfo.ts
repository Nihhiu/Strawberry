/**
 * Dados de contacto/identificador de um membro para o cartão de perfil.
 * WhatsApp PN (`@s.whatsapp.net`/`@c.us`) vira telefone legível; LID e
 * restantes ids ficam como identificadores no provider.
 */
export interface MemberContactInfo {
  contact: string | null;
  ids: string[];
}

export function memberContactInfo(
  memberId: string | null | undefined,
  aliases: readonly string[] = [],
): MemberContactInfo {
  let contact: string | null = null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const raw of [memberId ?? "", ...aliases]) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) continue;
    const at = value.indexOf("@");
    const local = (at >= 0 ? value.slice(0, at) : value).split(":")[0];
    const domain = at >= 0 ? value.slice(at + 1).toLowerCase() : "";
    if (domain === "s.whatsapp.net" || domain === "c.us") {
      const digits = local.replace(/\D/g, "");
      if (digits && !contact) contact = `+${digits}`;
      continue;
    }
    const display = domain === "lid" ? `${local}@lid` : value;
    if (seen.has(display)) continue;
    seen.add(display);
    ids.push(display);
  }
  return { contact, ids };
}
