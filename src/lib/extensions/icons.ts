import type { InstalledExtension } from "./manifest";

/**
 * Ícones das extensões vêm declarados no próprio manifesto (`platform.icon`
 * como data URL ou URL https), porque as extensões já não estão empacotadas
 * com a app. Sem ícone, a UI usa as iniciais sobre a cor da plataforma.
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
 * "WhatsApp" → "WA", "Signal" → "SI", "Messenger (canal)" → "MC".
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

/** Logótipo do provider a partir das extensões instaladas (manifesto). */
export function providerIconSrc(
  providerId: string | undefined,
  platformId: string | undefined,
  extensions: readonly InstalledExtension[],
): string | undefined {
  const candidates = [
    providerId,
    platformId ? `com.strawberry.${platformId}` : undefined,
    platformId,
  ].filter((id): id is string => Boolean(id));
  for (const id of candidates) {
    const ext = extensions.find((e) => e.manifest.id === id);
    if (ext) {
      const src = extensionIconSrc(ext.manifest);
      if (src) return src;
    }
  }
  return undefined;
}
