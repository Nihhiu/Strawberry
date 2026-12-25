/**
 * Tokenizer for the spellchecked composer.
 *
 * Returns candidate words with exact UTF-16 offsets so flagged tokens can be
 * rendered in the overlay mirror and replaced in the draft without touching
 * the surrounding text. A token is only `finalized` once something (space,
 * punctuation, newline…) follows it — the word still being typed at the very
 * end of the draft is never flagged.
 */
export interface Token {
  start: number;
  end: number;
  text: string;
  finalized: boolean;
}

interface Range {
  start: number;
  end: number;
}

// Letters/marks with optional internal apostrophes or hyphens; also swallows
// digits/underscores so mixed tokens like `abc123` or `snake_case` are skipped.
const RAW_WORD = /[\p{L}\p{M}][\p{L}\p{M}\p{N}_]*(?:['’\-][\p{L}\p{M}\p{N}_]+)*/gu;
const WORDISH = /[\p{L}\p{M}\p{N}_]/u;
const DIGIT_OR_UNDERSCORE = /[\p{N}_]/u;
const COMBINING_MARK = /\p{M}/gu;

// Contexts that are never spell-checked.
const EXCLUDED_PATTERNS: RegExp[] = [
  /(?:https?:\/\/|www\.)[^\s<>"'`]+/giu,
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu,
  /[@#][\p{L}\p{N}_]+/gu,
];

function collectExcludedRanges(text: string): Range[] {
  const ranges: Range[] = [];
  for (const pattern of EXCLUDED_PATTERNS) {
    pattern.lastIndex = 0;
    let match = pattern.exec(text);
    while (match) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
      if (match[0].length === 0) pattern.lastIndex += 1;
      match = pattern.exec(text);
    }
  }
  return ranges;
}

function overlapsExcluded(start: number, end: number, ranges: Range[]): boolean {
  for (const range of ranges) {
    if (start < range.end && end > range.start) return true;
  }
  return false;
}

/**
 * All spell-check candidate tokens in `text`, in document order.
 * `finalized` is false only for a token that reaches the end of the text.
 */
export function tokenize(text: string): Token[] {
  if (!text) return [];
  const excluded = collectExcludedRanges(text);
  const tokens: Token[] = [];
  RAW_WORD.lastIndex = 0;
  let match = RAW_WORD.exec(text);
  while (match) {
    const raw = match[0];
    const start = match.index;
    const end = start + raw.length;
    const previous = start > 0 ? text[start - 1] : "";
    const skip =
      (previous !== "" && WORDISH.test(previous)) ||
      DIGIT_OR_UNDERSCORE.test(raw) ||
      raw.replace(COMBINING_MARK, "").length < 2 ||
      overlapsExcluded(start, end, excluded);
    if (!skip) {
      tokens.push({ start, end, text: raw, finalized: end < text.length });
    }
    match = RAW_WORD.exec(text);
  }
  return tokens;
}
