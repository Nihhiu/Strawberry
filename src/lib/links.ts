/** Segmento de texto de mensagem: `href` presente apenas em trechos que
 *  são links clicáveis (URL completa ou forma `www.…`). */
export interface MessageLinkSegment {
  text: string;
  href?: string;
}

const LINK_RE = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const WWW_HOST_RE = /^www\.(?:[^\s/:?#]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i;
const HTTP_HOST_RE = /^https?:\/\/[^\s/:?#]+/i;
const TRAILING_PUNCT = new Set([".", ",", ";", ":", "!", "?"]);

/** Remove pontuação de fim de frase e fecha-parênteses desbalanceados do fim
 *  do match (ex.: "(veja https://exemplo.com/a(b))" mantém o par interno). */
function trimLinkEnd(raw: string): string {
  let end = raw.length;
  while (end > 0) {
    const ch = raw[end - 1];
    if (TRAILING_PUNCT.has(ch)) {
      end -= 1;
      continue;
    }
    const opener =
      ch === ")" ? "(" : ch === "]" ? "[" : ch === "}" ? "{" : null;
    if (opener) {
      const head = raw.slice(0, end);
      const opens = head.split(opener).length - 1;
      const closes = head.split(ch).length - 1;
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return raw.slice(0, end);
}

/** Valida o match e devolve o href (prefixando `https://` em formas `www.`),
 *  ou `null` quando não é um link real o bastante para virar clicável. */
function linkHref(raw: string): string | null {
  const isWww = /^www\./i.test(raw);
  if (isWww ? !WWW_HOST_RE.test(raw) : !HTTP_HOST_RE.test(raw)) return null;
  const href = isWww ? `https://${raw}` : raw;
  try {
    void new URL(href);
  } catch {
    return null;
  }
  return href;
}

/** Divide o texto da mensagem em segmentos de texto puro e links.
 *  Apenas URLs `http(s)://` e `www.…` com host válido viram links;
 *  domínios nus (`exemplo.com`, `main.ts`) ficam como texto. */
export function splitMessageLinks(text: string): MessageLinkSegment[] {
  const segments: MessageLinkSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(LINK_RE)) {
    const raw = trimLinkEnd(match[0]);
    const href = raw ? linkHref(raw) : null;
    if (!href) continue;
    const start = match.index;
    if (start > cursor) segments.push({ text: text.slice(cursor, start) });
    segments.push({ text: raw, href });
    cursor = start + raw.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  return segments.length ? segments : [{ text }];
}

/** Abre um link externo no browser/app padrão do sistema. No Tauri usa o
 *  plugin-opener (`openUrl` sem segundo argumento = app padrão); fora do
 *  Tauri (dev no browser) cai para `window.open`. */
export async function openExternalUrl(url: string): Promise<void> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return;
    } catch {
      // Fall through para o fallback de browser.
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
