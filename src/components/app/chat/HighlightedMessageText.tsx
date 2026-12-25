import type { MouseEvent, ReactNode } from "react";
import { cn } from "../../../lib/cn";
import { openExternalUrl, splitMessageLinks } from "../../../lib/links";

/** Liga URLs do texto (opt-in): o clique abre no browser padrão do sistema.
 *  `stopPropagation` impede que a bolha (MessageToolbar) engula o clique. */
function handleLinkClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
  event.preventDefault();
  event.stopPropagation();
  void openExternalUrl(href);
}

/** Texto da mensagem com realce de pesquisa (`ranges` UTF-16) e, quando
 *  `clickableLinks`, URLs transformadas em links clicáveis. As duas camadas
 *  compõem: um hit dentro de uma URL vira `<mark>` dentro do `<a>`. */
export function HighlightedMessageText({
  text,
  ranges,
  activeOrdinal,
  clickableLinks = false,
}: {
  text: string;
  ranges?: Array<[number, number]>;
  activeOrdinal?: number;
  clickableLinks?: boolean;
}): ReactNode {
  if (!ranges?.length && !clickableLinks) return text;

  // 1) Fatia por intervalos de pesquisa (como antes), guardando o ordinal.
  const chunks: Array<{ text: string; ordinal?: number }> = [];
  if (!ranges?.length) {
    chunks.push({ text });
  } else {
    let cursor = 0;
    ranges.forEach(([start, end], ordinal) => {
      if (start > cursor) chunks.push({ text: text.slice(cursor, start) });
      chunks.push({ text: text.slice(start, end), ordinal });
      cursor = end;
    });
    if (cursor < text.length) chunks.push({ text: text.slice(cursor) });
  }

  // 2) Linkifica dentro de cada fatia e envolve hits em <mark>.
  return chunks.map((chunk, chunkIndex) => {
    const content: ReactNode = clickableLinks
      ? splitMessageLinks(chunk.text).map((segment, segmentIndex) =>
          segment.href ? (
            <a
              key={`${chunkIndex}-${segmentIndex}`}
              href={segment.href}
              className="message-link"
              onClick={(event) => handleLinkClick(event, segment.href!)}
            >
              {segment.text}
            </a>
          ) : (
            segment.text
          ),
        )
      : chunk.text;
    if (chunk.ordinal === undefined) return content;
    return (
      <mark
        key={`${chunkIndex}-mark`}
        className={cn(
          "search-mark",
          chunk.ordinal === activeOrdinal && "search-mark--active",
        )}
      >
        {content}
      </mark>
    );
  });
}
