import type { Conversation } from "./providers/types";

/**
 * Contexto útil de uma conversa (cargo/localização, "@username", nota), sem o
 * nome da plataforma/provedor. A plataforma já está no badge do avatar e, de
 * forma canónica, em «Plataforma ligada» no drawer de contacto — repeti-la no
 * header ou sob o nome do contacto é redundante.
 *
 * Bridges antigas enviam `subtitle` como `"WhatsApp · online"` ou apenas
 * `"Telegram"`; o prefixo da plataforma e estados puros são descartados aqui
 * para que header e drawer partilhem a mesma regra.
 */
export function conversationDetail(conversation: Conversation, groupLabel = "group"): string {
  const raw = conversation.subtitle?.trim() ?? "";
  if (!raw) return "";

  const platform = conversation.platformName.trim();
  let detail = raw;
  if (platform) {
    const escaped = platform.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prefix = new RegExp(`^${escaped}\\s*(?:[·•:|]|\\s[-–—])\\s*`, "i");
    detail = detail.replace(prefix, "");
    if (detail.trim().toLowerCase() === platform.toLowerCase()) return "";
  }

  detail = detail.trim();
  // Presença é estado, não contexto: o header mostra a escrever/online e o
  // drawer tem o cartão «Estado».
  if (/^(?:online|offline)$/i.test(detail)) return "";
  // Algumas bridges (ex.: Matrix) escrevem "grupo"/"group" no subtitle.
  if (/^(?:group|grupo)$/i.test(detail)) return groupLabel;
  return detail;
}
