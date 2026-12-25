import type { ReactNode } from "react";
import { cn } from "../../../lib/cn";

/** Realce de pesquisa preservando os intervalos UTF-16 do texto original. */
export function HighlightedMessageText({
  text,
  ranges,
  activeOrdinal,
}: {
  text: string;
  ranges?: Array<[number, number]>;
  activeOrdinal?: number;
}): ReactNode {
  if (!ranges?.length) return text;
  const parts: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach(([start, end], ordinal) => {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <mark
        key={`${start}-${end}`}
        className={cn("search-mark", ordinal === activeOrdinal && "search-mark--active")}
      >
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
