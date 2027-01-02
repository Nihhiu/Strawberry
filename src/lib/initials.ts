/**
 * Iniciais de avatar a partir de um nome: só entram letras e dígitos.
 *
 * Caracteres especiais (pontuação, símbolos, emoji) são ignorados ao
 * escolher as letras — «(Tia) Amélia» dá «TA», nunca «(A». Só quando o
 * nome não tem nenhuma letra/dígito é que se mantêm os caracteres
 * originais (ex.: uma pessoa chamada «***» mostra «**»).
 */

const ALPHANUMERIC = /[\p{L}\p{N}]/u;

function alphanumericChars(word: string): string[] {
  return Array.from(word).filter((char) => ALPHANUMERIC.test(char));
}

/** Palavras do nome reduzidas às suas letras/dígitos, sem vazios. */
export function alphanumericWords(name: string): string[] {
  return name
    .normalize("NFC")
    .split(/\s+/)
    .map((word) => alphanumericChars(word).join(""))
    .filter(Boolean);
}

/**
 * Iniciais (máx. 2, maiúsculas) a partir do nome: primeira letra da
 * primeira palavra + primeira letra da última («Sofia Ribeiro» → «SR»);
 * com uma só palavra, as duas primeiras letras («Marina» → «MA»).
 */
export function initialsFromName(name: string): string {
  const words = alphanumericWords(name);
  if (words.length >= 2) {
    const first = Array.from(words[0])[0] ?? "";
    const last = Array.from(words[words.length - 1])[0] ?? "";
    return `${first}${last}`.toUpperCase();
  }
  if (words.length === 1) {
    return Array.from(words[0]).slice(0, 2).join("").toUpperCase();
  }
  // Sem letras nem dígitos: mantém os caracteres especiais do nome.
  const trimmed = name.trim();
  if (!trimmed) return "?";
  return Array.from(trimmed).slice(0, 2).join("").toUpperCase();
}

/**
 * Limpa iniciais vindas de fora (providers/extensões) para exibição:
 * remove todo o carácter que não seja letra/dígito («(A» → «A»); se não
 * sobrar nada, devolve as iniciais originais («?» ou «**»).
 */
export function sanitizeInitials(initials: string): string {
  const trimmed = initials.trim();
  if (!trimmed) return "?";
  const clean = alphanumericChars(trimmed).join("").toUpperCase();
  return clean || trimmed;
}
