import { Fragment, type MouseEvent, type ReactNode } from "react";
import { cn } from "../../../lib/cn";
import {
  hasTextFormatting,
  parseFormattedText,
  type TextFormat,
  type TextFormatting,
} from "../../../lib/formatting";
import { openExternalUrl, splitMessageLinks } from "../../../lib/links";

/** Liga URLs do texto (opt-in): o clique abre no browser padrão do sistema.
 *  `stopPropagation` impede que a bolha (MessageToolbar) engula o clique. */
function handleLinkClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
  event.preventDefault();
  event.stopPropagation();
  void openExternalUrl(href);
}

function linkify(text: string, keyPrefix: string): ReactNode {
  return splitMessageLinks(text).map((segment, index) =>
    segment.href ? (
      <a
        key={`${keyPrefix}-${index}`}
        href={segment.href}
        className="message-link"
        onClick={(event) => handleLinkClick(event, segment.href!)}
      >
        {segment.text}
      </a>
    ) : (
      segment.text
    ),
  );
}

/** Aplica os formatos inline (negrito, itálico, riscado, código) por fora do conteúdo. */
function wrapInlineFormats(content: ReactNode, formats: TextFormat[]): ReactNode {
  let node = content;
  if (formats.includes("code")) node = <code className="message-code">{node}</code>;
  if (formats.includes("strikethrough")) node = <s className="message-strike">{node}</s>;
  if (formats.includes("italic")) node = <em>{node}</em>;
  if (formats.includes("bold")) node = <strong>{node}</strong>;
  return node;
}

/** Texto da mensagem com realce de pesquisa (`ranges` UTF-16), URLs
 *  clicáveis (opcional) e formatação declarada pela extensão (`formatting`).
 *  As camadas compõem: um hit dentro de uma URL vira `<mark>` dentro do
 *  `<a>`, e ambos podem viver dentro de `<strong>`/`<em>`/`<code>`. */
export function HighlightedMessageText({
  text,
  ranges,
  activeOrdinal,
  clickableLinks = false,
  formatting,
}: {
  text: string;
  ranges?: Array<[number, number]>;
  activeOrdinal?: number;
  clickableLinks?: boolean;
  /** Sintaxe declarada pelo manifesto; ausente = comportamento simples antigo. */
  formatting?: TextFormatting;
}): ReactNode {
  if (!hasTextFormatting(formatting)) {
    if (!ranges?.length && !clickableLinks) return text;
    // Caminho simples (sem formatação): fatias de pesquisa e links, como antes.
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
    return chunks.map((chunk, chunkIndex) => {
      const content: ReactNode = clickableLinks
        ? linkify(chunk.text, String(chunkIndex))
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

  const segments = parseFormattedText(text, formatting);
  const hasFormattedSegment = segments.some((segment) => segment.formats.length > 0);
  if (!hasFormattedSegment && !ranges?.length && !clickableLinks) return text;

  const renderSegmentContent = (segment: (typeof segments)[number], segmentIndex: number): ReactNode[] => {
    const start = segment.start;
    const end = segment.end;
    const bounds = new Set<number>([start, end]);
    for (const [rangeStart, rangeEnd] of ranges ?? []) {
      if (rangeStart > start && rangeStart < end) bounds.add(rangeStart);
      if (rangeEnd > start && rangeEnd < end) bounds.add(rangeEnd);
    }
    const sorted = [...bounds].sort((a, b) => a - b);
    const pieces: ReactNode[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const from = sorted[i];
      const to = sorted[i + 1];
      if (to <= from) continue;
      const piece = segment.text.slice(from - start, to - start);
      const isLink = clickableLinks ? linkify(piece, `${segmentIndex}-${i}`) : piece;
      let ordinal: number | undefined;
      if (ranges?.length) {
        const index = ranges.findIndex(([rangeStart, rangeEnd]) => from >= rangeStart && to <= rangeEnd);
        if (index >= 0) ordinal = index;
      }
      if (ordinal === undefined) {
        pieces.push(<Fragment key={`${segmentIndex}-${i}`}>{isLink}</Fragment>);
      } else {
        pieces.push(
          <mark
            key={`${segmentIndex}-${i}-mark`}
            className={cn("search-mark", ordinal === activeOrdinal && "search-mark--active")}
          >
            {isLink}
          </mark>,
        );
      }
    }
    return pieces;
  };

  const output: ReactNode[] = [];
  let quoteBuffer: ReactNode[] = [];
  let quoteKey = 0;
  let quoteIndex = 0;
  const flushQuote = () => {
    if (quoteBuffer.length === 0) return;
    output.push(
      <span key={`quote-${quoteKey++}`} className="message-quote">
        {quoteBuffer}
      </span>,
    );
    quoteBuffer = [];
  };

  segments.forEach((segment, segmentIndex) => {
    const content = wrapInlineFormats(renderSegmentContent(segment, segmentIndex), segment.formats);
    const isQuote = segment.formats.includes("quote");
    if (isQuote) {
      quoteBuffer.push(<Fragment key={`q-${quoteIndex++}`}>{content}</Fragment>);
    } else {
      flushQuote();
      output.push(<Fragment key={`s-${segmentIndex}`}>{content}</Fragment>);
    }
  });
  flushQuote();

  return output;
}
