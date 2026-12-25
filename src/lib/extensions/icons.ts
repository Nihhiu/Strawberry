import whatsappIcon from "../../../bridges/whatsapp/icon.svg?url";
import signalIcon from "../../../bridges/signal/icon.svg?url";
import instagramIcon from "../../../bridges/instagram/icon.svg?url";
import messengerIcon from "../../../bridges/messenger/icon.svg?url";

/**
 * Logotipos das extensões built-in, resolvidos pelo Vite como URLs de asset.
 * Usados quando o manifesto não traz um `platform.icon` (data URL / https).
 */
export const BUILTIN_EXTENSION_ICONS: Record<string, string> = {
  "com.strawberry.whatsapp": whatsappIcon,
  "com.strawberry.signal": signalIcon,
  "com.strawberry.instagram": instagramIcon,
  "com.strawberry.messenger": messengerIcon,
};

/**
 * Devolve o src pronto a usar num `<img>` para o ícone do manifesto.
 * - `data:` / `http(s)://` no manifesto: usa esse URL diretamente.
 * - Extensão built-in: usa o logotipo empacotado.
 * - Caminho relativo (ex.: "icon.svg"): fica para o importador do frontend
 *   converter em data URL; aqui não há acesso ao filesystem.
 */
export function extensionIconSrc(manifest: {
  id: string;
  platform: { icon?: string };
}): string | undefined {
  const declared = manifest.platform.icon?.trim();
  if (
    declared &&
    (declared.startsWith("data:") ||
      declared.startsWith("http://") ||
      declared.startsWith("https://"))
  ) {
    return declared;
  }

  const builtin = BUILTIN_EXTENSION_ICONS[manifest.id];
  if (builtin) return builtin;

  return undefined;
}

const WORD_SEPARATORS = /[\s\p{P}\p{S}]+/u;
const CAMEL_BOUNDARY = /(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;

function firstLetter(token: string): string {
  const [first] = Array.from(token);
  return first ? first.toUpperCase() : "";
}

/**
 * Iniciais de uma plataforma para o avatar de fallback, em maiúsculas (até 2).
 * "WhatsApp" → "WA", "Signal" → "SI", "Telegram (bot)" → "TB".
 */
export function extensionInitials(name: string): string {
  const tokens = name
    .normalize("NFC")
    .split(WORD_SEPARATORS)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) return "?";

  if (tokens.length >= 2) {
    return `${firstLetter(tokens[0])}${firstLetter(tokens[1])}`;
  }

  // Uma só palavra: respeita fronteiras camelCase ("WhatsApp" → "Whats" + "App").
  const parts = tokens[0].split(CAMEL_BOUNDARY).filter((part) => part.length > 0);
  if (parts.length >= 2) {
    return `${firstLetter(parts[0])}${firstLetter(parts[1])}`;
  }

  return Array.from(tokens[0]).slice(0, 2).join("").toUpperCase() || "?";
}

/** Logotipo do provider a partir do id da extens?o ou do platformId da conversa. */
export function providerIconSrc(providerId?: string, platformId?: string): string | undefined {
  if (providerId && BUILTIN_EXTENSION_ICONS[providerId]) return BUILTIN_EXTENSION_ICONS[providerId];
  if (platformId) return BUILTIN_EXTENSION_ICONS[`com.strawberry.${platformId}`];
  return undefined;
}
