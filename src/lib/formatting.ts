/**
 * Formatação de texto das mensagens, declarada por cada extensão no manifesto.
 *
 * O protocolo bridge continua a transportar `text` como string simples: o
 * marcador (ex.: `*negrito*` no WhatsApp, `**negrito**` no Signal) viaja tal
 * qual no rascunho e na mensagem. A app só reconhece os formatos e marcadores
 * que a extensão declarou em `manifest.formatting`.
 */

export const TEXT_FORMATS = ["bold", "italic", "strikethrough", "code", "quote"] as const;

export type TextFormat = (typeof TEXT_FORMATS)[number];

export type WrapFormatRule = { type: "wrap"; start: string; end: string };
export type LineFormatRule = { type: "line"; prefix: string };
export type FormatRule = WrapFormatRule | LineFormatRule;

export type TextFormattingRules = Partial<Record<TextFormat, FormatRule>>;

/**
 * Formatação declarada no manifesto. A forma canónica é um objeto com `rules`
 * e opcionalmente `escape` (carácter que escapou marcadores literais) e
 * `combinations` (grupos de formatos que podem ser combinados). A forma antiga
 * (mapa direto formato → regra) continua a ser aceite por compatibilidade.
 */
export interface TextFormattingSpec {
  rules: TextFormattingRules;
  escape?: string;
  combinations?: TextFormat[][];
}

export type TextFormatting = TextFormattingSpec | TextFormattingRules;

/** Marcadores são curtos: no máximo 16 code units. */
export const MAX_FORMAT_MARKER_LENGTH = 16;

const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const WHITESPACE_RE = /\s/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFormattingSpec(formatting: TextFormatting): formatting is TextFormattingSpec {
  return isRecord((formatting as { rules?: unknown }).rules);
}

export function isValidFormatEscape(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 1 &&
    !CONTROL_RE.test(value) &&
    !WHITESPACE_RE.test(value)
  );
}

/** Regras válidas de uma declaração (aceita a forma antiga e a forma nova). */
export function getTextFormattingRules(formatting: TextFormatting | undefined): TextFormattingRules {
  if (!formatting) return {};
  return isFormattingSpec(formatting) ? formatting.rules : formatting;
}

export function isTextFormat(value: unknown): value is TextFormat {
  return typeof value === "string" && (TEXT_FORMATS as readonly string[]).includes(value);
}

/**
 * Valida uma regra de formato. `quote` é sempre uma regra de linha (`prefix`);
 * os restantes formatos são envolvidos por marcadores (`start`/`end`).
 */
export function isValidFormatRule(format: TextFormat, rule: unknown): rule is FormatRule {
  if (!isRecord(rule)) return false;
  if (format === "quote") {
    if (rule.type !== "line") return false;
    const prefix = rule.prefix;
    return (
      typeof prefix === "string" &&
      prefix.length > 0 &&
      prefix.length <= MAX_FORMAT_MARKER_LENGTH &&
      !CONTROL_RE.test(prefix) &&
      prefix.trim().length > 0
    );
  }
  if (rule.type !== "wrap") return false;
  const { start, end } = rule;
  if (typeof start !== "string" || typeof end !== "string") return false;
  if (start.length === 0 || end.length === 0) return false;
  if (start.length > MAX_FORMAT_MARKER_LENGTH || end.length > MAX_FORMAT_MARKER_LENGTH) return false;
  if (CONTROL_RE.test(start) || CONTROL_RE.test(end)) return false;
  // Marcadores inline não podem conter espaços (ex.: "*" ou "```"), senão
  // reconhecer-se-iam frases inteiras como marcadores.
  if (WHITESPACE_RE.test(start) || WHITESPACE_RE.test(end)) return false;
  return true;
}

/** Devolve as regras válidas presentes na declaração de formatação. */
function validRules(formatting: TextFormatting | undefined): TextFormattingRules {
  const out: TextFormattingRules = {};
  const rules = getTextFormattingRules(formatting);
  for (const format of TEXT_FORMATS) {
    const candidate = (rules as Record<string, unknown>)[format];
    if (isValidFormatRule(format, candidate)) out[format] = candidate;
  }
  return out;
}

export function hasTextFormatting(formatting: TextFormatting | undefined): formatting is TextFormatting {
  if (!formatting) return false;
  return TEXT_FORMATS.some((format) => validRules(formatting)[format] !== undefined);
}

interface ResolvedFormatting {
  rules: TextFormattingRules;
  escape: string | null;
  /** `null` = todas as combinações permitidas; `[]` = nenhuma. */
  combinations: TextFormat[][] | null;
  /** Caracteres que podem ser escapados no parser (início/fim de marcadores). */
  escapable: Set<string>;
  /** Caracteres que o envio automático deve escapar quando forem literais. */
  autoEscape: Set<string>;
}

function resolveFormatting(formatting: TextFormatting | undefined): ResolvedFormatting {
  const rules = validRules(formatting);
  let escape: string | null = null;
  let combinations: TextFormat[][] | null = null;
  if (formatting && isFormattingSpec(formatting)) {
    if (isValidFormatEscape(formatting.escape)) escape = formatting.escape;
    if (Array.isArray(formatting.combinations)) {
      const groups: TextFormat[][] = [];
      for (const group of formatting.combinations) {
        if (!Array.isArray(group)) continue;
        const valid: TextFormat[] = [];
        for (const format of group) {
          if (isTextFormat(format) && rules[format] && !valid.includes(format)) valid.push(format);
        }
        if (valid.length >= 2) groups.push(valid);
      }
      combinations = groups;
    }
  }
  const escapable = new Set<string>();
  const autoEscape = new Set<string>();
  for (const format of TEXT_FORMATS) {
    const rule = rules[format];
    if (!rule) continue;
    if (rule.type === "wrap") {
      if (rule.start.length > 0) escapable.add(rule.start[0]);
      if (rule.end.length > 0) escapable.add(rule.end[0]);
      if (isUniformString(rule.start)) autoEscape.add(rule.start[0]);
    } else if (rule.type === "line") {
      const first = rule.prefix.trimStart()[0];
      if (first) {
        escapable.add(first);
        autoEscape.add(first);
      }
    }
  }
  return { rules, escape, combinations, escapable, autoEscape };
}

function formatsCompatible(resolved: ResolvedFormatting, a: TextFormat, b: TextFormat): boolean {
  if (a === b) return true;
  if (resolved.combinations === null) return true;
  return resolved.combinations.some((group) => group.includes(a) && group.includes(b));
}

function acceptedWithActive(
  resolved: ResolvedFormatting,
  format: TextFormat,
  active: Set<TextFormat>,
): boolean {
  for (const other of active) {
    if (!formatsCompatible(resolved, format, other)) return false;
  }
  return true;
}

/** Carácter de escape declarado (ou `null` se o provider não suportar escape). */
export function getTextFormattingEscape(formatting: TextFormatting | undefined): string | null {
  return resolveFormatting(formatting).escape;
}

/** Caracteres que o parser reconhece como escapáveis (início/fim de marcadores). */
export function getTextFormattingEscapableChars(
  formatting: TextFormatting | undefined,
): Set<string> {
  return new Set(resolveFormatting(formatting).escapable);
}

/** Indica se dois formatos podem coexistir no mesmo texto. */
export function areTextFormatsCompatible(
  formatting: TextFormatting | undefined,
  a: TextFormat,
  b: TextFormat,
): boolean {
  const resolved = resolveFormatting(formatting);
  if (!resolved.rules[a] || !resolved.rules[b]) return a === b;
  return formatsCompatible(resolved, a, b);
}

/** Formatos ativos que teriam de sair para aplicar `format`. */
export function getConflictingTextFormats(
  formatting: TextFormatting | undefined,
  activeFormats: TextFormat[],
  format: TextFormat,
): TextFormat[] {
  const resolved = resolveFormatting(formatting);
  return activeFormats.filter((other) => other !== format && !formatsCompatible(resolved, format, other));
}

function isWhitespace(ch: string | undefined): boolean {
  return ch !== undefined && WHITESPACE_RE.test(ch);
}

// ---------------------------------------------------------------------------
// Runs simétricos (ex.: "*", "**", "~~", "```"): vários formatos podem partilhar
// o mesmo caractere, por isso o run é decomposto do marcador mais longo para o
// mais curto (Signal: "***texto***" = negrito "**" + itálico "*").
// ---------------------------------------------------------------------------

type RunEntry = {
  format: TextFormat;
  char: string;
  length: number;
};

function isUniformString(value: string): boolean {
  if (value.length === 0) return true;
  const first = value[0];
  for (let i = 1; i < value.length; i++) {
    if (value[i] !== first) return false;
  }
  return true;
}

function runEntry(format: TextFormat, rule: FormatRule): RunEntry | null {
  if (rule.type !== "wrap") return null;
  if (rule.start !== rule.end) return null;
  if (!isUniformString(rule.start)) return null;
  return { format, char: rule.start[0], length: rule.start.length };
}

type RunTable = Map<string, RunEntry[]>;

function buildRunTable(rules: Partial<Record<TextFormat, FormatRule>>): RunTable {
  const table: RunTable = new Map();
  for (const format of TEXT_FORMATS) {
    const rule = rules[format];
    if (!rule) continue;
    const entry = runEntry(format, rule);
    if (!entry) continue;
    const list = table.get(entry.char) ?? [];
    list.push(entry);
    table.set(entry.char, list);
  }
  for (const list of table.values()) {
    // Estável: marcadores mais longos primeiro; empates mantêm a ordem canónica.
    list.sort((a, b) => b.length - a.length);
  }
  return table;
}

type RunDecomposition = {
  picked: RunEntry[];
  consumed: number;
};

function decomposeRun(runLength: number, entries: RunEntry[]): RunDecomposition {
  const picked: RunEntry[] = [];
  let remaining = runLength;
  while (remaining > 0) {
    const fit = entries.find((entry) => entry.length <= remaining);
    if (!fit) break;
    picked.push(fit);
    remaining -= fit.length;
  }
  return { picked, consumed: runLength - remaining };
}

function countRunForward(text: string, start: number, end: number, char: string): number {
  let i = start;
  while (i < end && text[i] === char) i++;
  return i - start;
}

function countRunBackward(text: string, end: number, start: number, char: string): number {
  let i = end;
  while (i > start && text[i - 1] === char) i--;
  return end - i;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export interface FormattedSegment {
  /** Texto visível (sem marcadores). */
  text: string;
  /** Offset UTF-16 inicial no texto original (inclui marcadores anteriores). */
  start: number;
  /** Offset UTF-16 final (exclusivo) no texto original. */
  end: number;
  /** Formatos ativos neste segmento, pela ordem canónica de TEXT_FORMATS. */
  formats: TextFormat[];
}

interface TextNode {
  kind: "text";
  text: string;
  start: number;
  end: number;
}

interface FormatNode {
  kind: "format";
  format: TextFormat;
  children: FormatNodeChild[];
  /** Início do marcador de abertura. */
  start: number;
  /** Fim do marcador de abertura (= início do conteúdo). */
  openEnd: number;
  /** Início do marcador de fecho. */
  closeStart: number;
  /** Fim do marcador de fecho. */
  end: number;
  lastVisible: string;
}

/** Ocorrência completa e válida de formatação num texto. */
export interface FormatSpan {
  /** Offset inicial (inclui o marcador de abertura/prefixo). */
  start: number;
  /** Offset final exclusivo (inclui o marcador de fecho). */
  end: number;
  contentStart: number;
  contentEnd: number;
  formats: TextFormat[];
  /** Identidade estável baseada na sintaxe original do span. */
  key: string;
  /** Pares de marcadores de sintaxe que o parser reconheceu. */
  markerRanges: Array<{ start: number; end: number }>;
}

type FormatNodeChild = TextNode | FormatNode;

interface Frame {
  format: TextFormat | null;
  rule: FormatRule | null;
  run: RunEntry | null;
  openStart: number;
  openEnd: number;
  children: FormatNodeChild[];
  hasContent: boolean;
  lastVisible: string;
}

function makeFrame(
  format: TextFormat | null,
  rule: FormatRule | null,
  run: RunEntry | null,
  openStart: number,
  openEnd: number,
): Frame {
  return {
    format,
    rule,
    run,
    openStart,
    openEnd,
    children: [],
    hasContent: false,
    lastVisible: "",
  };
}

function updateFromText(frame: Frame, text: string): void {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!isWhitespace(ch)) {
      frame.hasContent = true;
      frame.lastVisible = ch;
    }
  }
}

function pushText(frame: Frame, text: string, start: number, end: number): void {
  if (!text) return;
  const last = frame.children[frame.children.length - 1];
  if (last && last.kind === "text" && last.end === start) {
    last.text += text;
    last.end = end;
  } else {
    frame.children.push({ kind: "text", text, start, end });
  }
  updateFromText(frame, text);
}

function pushNode(frame: Frame, node: FormatNodeChild): void {
  if (node.kind === "text") {
    pushText(frame, node.text, node.start, node.end);
    return;
  }
  frame.children.push(node);
  frame.hasContent = true;
  frame.lastVisible = node.lastVisible;
}

/** Extrai tags inline de uma região sem quebras de linha. */
function parseInline(
  source: string,
  regionStart: number,
  regionEnd: number,
  baseFormats: TextFormat[],
  resolved: ResolvedFormatting,
  runTable: RunTable,
  out: FormattedSegment[],
  spans: FormatSpan[],
): void {
  if (regionStart >= regionEnd) return;
  const { rules, escape, escapable } = resolved;

  const root = makeFrame(null, null, null, regionStart, regionStart);
  const stack: Frame[] = [root];
  const generalRules: Array<{ format: TextFormat; rule: WrapFormatRule }> = [];
  for (const format of TEXT_FORMATS) {
    const rule = rules[format];
    if (!rule || rule.type !== "wrap") continue;
    if (runEntry(format, rule)) continue;
    generalRules.push({ format, rule });
  }
  generalRules.sort((a, b) => b.rule.start.length - a.rule.start.length);

  const top = () => stack[stack.length - 1]!;

  const closeTop = (closeStart: number, closeEnd: number) => {
    const frame = stack.pop()!;
    const parent = top();
    const node: FormatNode = {
      kind: "format",
      format: frame.format!,
      children: frame.children,
      start: frame.openStart,
      openEnd: frame.openEnd,
      closeStart,
      end: closeEnd,
      lastVisible: frame.lastVisible,
    };
    pushNode(parent, node);
  };

  let pos = regionStart;
  while (pos < regionEnd) {
    const frame = top();
    let consumed = 0;

    // 0) Escape declarado: `escape + marcador` produz o marcador literal.
    if (escape && source[pos] === escape && pos + 1 < regionEnd && escapable.has(source[pos + 1]!)) {
      pushText(top(), source[pos + 1]!, pos + 1, pos + 2);
      pos += 2;
      continue;
    }

    // 1) Fecho do formato aberto no topo.
    if (frame.format && frame.rule) {
      if (frame.run) {
        const ch = source[pos]!;
        if (
          ch === frame.run.char &&
          pos > regionStart &&
          !isWhitespace(source[pos - 1]) &&
          frame.hasContent &&
          !isWhitespace(frame.lastVisible)
        ) {
          const runLength = countRunForward(source, pos, regionEnd, ch);
          if (runLength >= frame.run.length) {
            const closeEnd = pos + frame.run.length;
            closeTop(pos, closeEnd);
            consumed = frame.run.length;
          }
        }
      } else if (frame.rule.type === "wrap") {
        const endMarker = frame.rule.end;
        if (
          source.startsWith(endMarker, pos) &&
          pos > regionStart &&
          !isWhitespace(source[pos - 1]) &&
          frame.hasContent &&
          !isWhitespace(frame.lastVisible)
        ) {
          closeTop(pos, pos + endMarker.length);
          consumed = endMarker.length;
        }
      }
    }

    if (consumed > 0) {
      pos += consumed;
      continue;
    }

    // 2) Abertura: run simétrico ou marcador geral.
    type Opening =
      | { kind: "run"; entries: RunEntry[]; consumed: number }
      | { kind: "general"; format: TextFormat; rule: WrapFormatRule; consumed: number };

    let opening: Opening | null = null;

    const runEntries = runTable.get(source[pos]!);
    if (runEntries && runEntries.length > 0) {
      const ch = source[pos]!;
      const runLength = countRunForward(source, pos, regionEnd, ch);
      const next = pos + runLength < regionEnd ? source[pos + runLength] : undefined;
      if (next !== undefined && !isWhitespace(next)) {
        const decomposition = decomposeRun(runLength, runEntries);
        if (decomposition.consumed > 0) {
          opening = {
            kind: "run",
            entries: decomposition.picked,
            consumed: decomposition.consumed,
          };
        }
      }
    }

    for (const candidate of generalRules) {
      if (opening && opening.consumed >= candidate.rule.start.length) break;
      if (!source.startsWith(candidate.rule.start, pos)) continue;
      const nextIndex = pos + candidate.rule.start.length;
      if (nextIndex >= regionEnd) continue;
      if (isWhitespace(source[nextIndex])) continue;
      opening = {
        kind: "general",
        format: candidate.format,
        rule: candidate.rule,
        consumed: candidate.rule.start.length,
      };
      break;
    }

    if (opening?.kind === "run") {
      let offset = pos;
      for (const entry of opening.entries) {
        const rule: WrapFormatRule = {
          type: "wrap",
          start: entry.char.repeat(entry.length),
          end: entry.char.repeat(entry.length),
        };
        stack.push(makeFrame(entry.format, rule, entry, offset, offset + entry.length));
        offset += entry.length;
      }
      pos += opening.consumed;
      continue;
    }
    if (opening?.kind === "general") {
      stack.push(
        makeFrame(
          opening.format,
          opening.rule,
          null,
          pos,
          pos + opening.rule.start.length,
        ),
      );
      pos += opening.consumed;
      continue;
    }

    // 3) Texto literal.
    pushText(top(), source[pos]!, pos, pos + 1);
    pos++;
  }

  // Fechos em falta: os marcadores de abertura ficam literais, mas os formatos
  // interiores que fecharam continuam válidos.
  while (stack.length > 1) {
    const frame = stack.pop()!;
    const parent = top();
    pushText(
      parent,
      source.slice(frame.openStart, frame.openEnd),
      frame.openStart,
      frame.openEnd,
    );
    for (const child of frame.children) pushNode(parent, child);
  }

  // Emissão em segmentos planos com os formatos ativos. Formatos que violam
  // `combinations` são ignorados (os seus marcadores ficam literais para o
  // renderer e para o escape no envio).
  const emit = (nodes: FormatNodeChild[], active: Set<TextFormat>) => {
    for (const node of nodes) {
      if (node.kind === "text") {
        if (!node.text) continue;
        const formats = TEXT_FORMATS.filter((format) => active.has(format));
        out.push({ text: node.text, start: node.start, end: node.end, formats });
        continue;
      }
      const accepted = acceptedWithActive(resolved, node.format, active);
      if (!accepted) {
        // Combinação não permitida: os marcadores deste nó ficam visíveis como
        // texto literal (mantendo os formatos exteriores ativos).
        const formats = TEXT_FORMATS.filter((format) => active.has(format));
        if (node.openEnd > node.start) {
          out.push({
            text: source.slice(node.start, node.openEnd),
            start: node.start,
            end: node.openEnd,
            formats,
          });
        }
        emit(node.children, active);
        if (node.end > node.closeStart) {
          out.push({
            text: source.slice(node.closeStart, node.end),
            start: node.closeStart,
            end: node.end,
            formats,
          });
        }
        continue;
      }
      const next = new Set(active);
      next.add(node.format);
      const formats = TEXT_FORMATS.filter((format) => next.has(format));
      const key = `${formats.join("+")}:${source.slice(node.start, node.end)}`;
      spans.push({
        start: node.start,
        end: node.end,
        contentStart: node.openEnd,
        contentEnd: node.closeStart,
        formats,
        key,
        markerRanges: [
          { start: node.start, end: node.openEnd },
          { start: node.closeStart, end: node.end },
        ],
      });
      emit(node.children, next);
    }
  };

  const rootActive = new Set<TextFormat>(baseFormats);
  emit(root.children, rootActive);
}

/**
 * Interpreta `text` segundo os marcadores declarados em `formatting` e devolve
 * segmentos visíveis com os respetivos offsets no texto original. Offsets
 * permitem compor realce de pesquisa e links sem perder alinhamento.
 */
export function parseFormattedText(
  text: string,
  formatting: TextFormatting | undefined,
): FormattedSegment[] {
  return parseDocument(text, formatting).segments;
}

interface ParsedDocument {
  segments: FormattedSegment[];
  spans: FormatSpan[];
}

function parseDocument(text: string, formatting: TextFormatting | undefined): ParsedDocument {
  // Defesa contra bridges/mensagens persistidas com texto não-string
  // (ex.: replyTo sem text): tratar como vazio em vez de rebentar no render.
  if (typeof text !== "string") text = "";
  const resolved = resolveFormatting(formatting);
  const rules = resolved.rules;
  const hasRules = TEXT_FORMATS.some((format) => rules[format] !== undefined);
  if (!hasRules) {
    return {
      segments: text ? [{ text, start: 0, end: text.length, formats: [] }] : [],
      spans: [],
    };
  }

  const runTable = buildRunTable(rules);
  const quoteRule = rules.quote;
  const prefix = quoteRule?.type === "line" ? quoteRule.prefix : null;

  type LineInfo = {
    start: number;
    end: number;
    contentStart: number;
    formats: TextFormat[];
  };

  const lines: LineInfo[] = [];
  let cursor = 0;
  while (cursor <= text.length) {
    const newline = text.indexOf("\n", cursor);
    const end = newline === -1 ? text.length : newline;
    let contentStart = cursor;
    const formats: TextFormat[] = [];
    if (prefix) {
      while (
        contentStart + prefix.length <= end &&
        text.startsWith(prefix, contentStart)
      ) {
        formats.push("quote");
        contentStart += prefix.length;
      }
    }
    lines.push({ start: cursor, end, contentStart, formats });
    if (newline === -1) break;
    cursor = newline + 1;
  }

  const out: FormattedSegment[] = [];
  const push = (segment: FormattedSegment) => {
    const last = out[out.length - 1];
    if (
      last &&
      last.end === segment.start &&
      last.formats.length === segment.formats.length &&
      last.formats.every((format, index) => format === segment.formats[index])
    ) {
      last.text += segment.text;
      last.end = segment.end;
    } else {
      out.push(segment);
    }
  };

  const spans: FormatSpan[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (line.formats.includes("quote") && text.slice(line.contentStart, line.end).trim()) {
      const key = `quote:${text.slice(line.start, line.end)}`;
      spans.push({
        start: line.start,
        end: line.end,
        contentStart: line.contentStart,
        contentEnd: line.end,
        formats: ["quote"],
        key,
        markerRanges: [{ start: line.start, end: line.contentStart }],
      });
    }
    parseInline(
      text,
      line.contentStart,
      line.end,
      line.formats,
      resolved,
      runTable,
      out,
      spans,
    );
    if (line.end < text.length) {
      const next = lines[index + 1];
      const newlineFormats = next
        ? line.formats.filter((format) => next.formats.includes(format))
        : [];
      push({ text: "\n", start: line.end, end: line.end + 1, formats: newlineFormats });
    }
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  return { segments: out, spans };
}

/**
 * Devolve todos os spans de formatação completos e válidos (incluindo
 * aninhados). Usado pelo popover de sugestão e pelo escape no envio.
 */
export function findFormattingSpans(
  text: string,
  formatting: TextFormatting | undefined,
): FormatSpan[] {
  return parseDocument(text, formatting).spans;
}

/**
 * Aplica o escape declarado aos marcadores que devem chegar literais ao
 * provider. `literalSpanKeys` identifica spans que o utilizador escolheu
 * manter como texto; os restantes mantêm a sintaxe de formatação. Texto já
 * escapado (ex.: `\\*`) não é escapado outra vez. Sem `escape` declarado, o
 * texto é devolvido tal como está.
 */
export function escapeFormattingForSend(
  text: string,
  formatting: TextFormatting | undefined,
  literalSpanKeys: Iterable<string> = [],
): string {
  const resolved = resolveFormatting(formatting);
  const escape = resolved.escape;
  if (!escape || !text) return text;

  const literalKeys = new Set(literalSpanKeys);
  const { spans } = parseDocument(text, formatting);
  const literalSpans = spans.filter((span) => literalKeys.has(span.key));
  const insideLiteral = (start: number, end: number) =>
    literalSpans.some((literal) => start >= literal.start && end <= literal.end);
  const syntax = new Set<number>();
  // Os marcadores dos spans que mantêm formatação não são escapados. Quando
  // um span exterior é literal, todos os seus marcadores (incluindo aninhados)
  // são escapados; os marcadores soltos/literais restantes também.
  for (const span of spans) {
    if (literalKeys.has(span.key) || insideLiteral(span.start, span.end)) continue;
    for (const range of span.markerRanges) {
      for (let i = range.start; i < range.end; i++) syntax.add(i);
    }
  }
  return escapeLiteralMarkers(text, formatting, syntax, escape);
}

function escapeLiteralMarkers(
  text: string,
  formatting: TextFormatting | undefined,
  syntax: Set<number>,
  escape: string,
): string {
  const resolved = resolveFormatting(formatting);
  let out = "";
  let pos = 0;
  while (pos < text.length) {
    const ch = text[pos]!;
    if (ch === escape && pos + 1 < text.length && resolved.escapable.has(text[pos + 1]!)) {
      out += ch + text[pos + 1]!;
      pos += 2;
      continue;
    }
    if (!syntax.has(pos) && resolved.autoEscape.has(ch)) out += escape;
    out += ch;
    pos++;
  }
  return out;
}

/** Remove os marcadores declarados, devolvendo apenas o texto visível. */
export function stripFormatting(text: string, formatting: TextFormatting | undefined): string {
  const segments = parseFormattedText(text, formatting);
  if (segments.length === 0) return "";
  return segments.map((segment) => segment.text).join("");
}

// ---------------------------------------------------------------------------
// Toggle de formatos sobre a seleção
// ---------------------------------------------------------------------------

export interface AppliedTextFormat {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

function clampSelection(text: string, start: number, end: number): [number, number] {
  const a = Math.max(0, Math.min(text.length, Math.min(start, end)));
  const b = Math.max(a, Math.min(text.length, Math.max(start, end)));
  return [a, b];
}

type WrapRemoval = {
  line: string;
  contentStart: number;
  contentEnd: number;
};

function lineIncludesFormat(
  runLength: number,
  char: string,
  format: TextFormat,
  runTable: RunTable,
): boolean {
  const entries = runTable.get(char);
  if (!entries || runLength <= 0) return false;
  return decomposeRun(runLength, entries).picked.some((entry) => entry.format === format);
}

function detectWrapRemoval(
  line: string,
  s: number,
  e: number,
  format: TextFormat,
  rule: WrapFormatRule,
  runTable: RunTable,
): WrapRemoval | null {
  const run = runEntry(format, rule);
  if (run) {
    const { char, length } = run;
    // Marcador imediatamente à volta da seleção.
    const leftOutside = countRunBackward(line, s, 0, char);
    const rightOutside = countRunForward(line, e, line.length, char);
    if (
      leftOutside >= length &&
      rightOutside >= length &&
      lineIncludesFormat(leftOutside, char, format, runTable) &&
      lineIncludesFormat(rightOutside, char, format, runTable)
    ) {
      const nextLine = line.slice(0, s - length) + line.slice(s, e) + line.slice(e + length);
      const contentStart = s - length;
      return {
        line: nextLine,
        contentStart,
        contentEnd: contentStart + (e - s),
      };
    }

    // A própria seleção inclui os marcadores (ex.: selecionar "*texto*").
    const leftRun = countRunForward(line, s, e, char);
    const rightRun = countRunBackward(line, e, s + leftRun, char);
    const innerStart = s + leftRun;
    const innerEnd = e - rightRun;
    if (
      innerStart < innerEnd &&
      leftRun >= length &&
      rightRun >= length &&
      lineIncludesFormat(leftRun, char, format, runTable) &&
      lineIncludesFormat(rightRun, char, format, runTable)
    ) {
      const nextLine =
        line.slice(0, innerStart - length) +
        line.slice(innerStart, innerEnd) +
        line.slice(innerEnd + length);
      const contentStart = innerStart - length;
      return {
        line: nextLine,
        contentStart,
        contentEnd: contentStart + (innerEnd - innerStart),
      };
    }
    return null;
  }

  // Marcadores gerais (início/fim distintos ou não uniformes).
  const selected = line.slice(s, e);
  if (
    selected.length > rule.start.length + rule.end.length &&
    selected.startsWith(rule.start) &&
    selected.endsWith(rule.end)
  ) {
    const innerLength = selected.length - rule.start.length - rule.end.length;
    const nextLine =
      line.slice(0, s) +
      selected.slice(rule.start.length, selected.length - rule.end.length) +
      line.slice(e);
    return { line: nextLine, contentStart: s, contentEnd: s + innerLength };
  }
  if (
    s >= rule.start.length &&
    line.slice(s - rule.start.length, s) === rule.start &&
    line.slice(e, e + rule.end.length) === rule.end
  ) {
    const nextLine =
      line.slice(0, s - rule.start.length) + line.slice(s, e) + line.slice(e + rule.end.length);
    const contentStart = s - rule.start.length;
    return { line: nextLine, contentStart, contentEnd: contentStart + (e - s) };
  }
  return null;
}

type LineFormatAnalysis = {
  /** Todos os segmentos visíveis intersetados pela seleção têm o formato. */
  active: boolean;
  /** Limites para remover (span formatado completo) ou envolver (visível). */
  start: number;
  end: number;
};

/**
 * Analisa a seleção local de uma linha com o parser real: os marcadores não
 * contam como texto visível. Se o formato já cobre toda a seleção, removê-lo
 * usa o span formatado completo (incluindo aninhados); caso contrário, o novo
 * wrapper cobre apenas o texto visível selecionado (sem marcadores alheios).
 */
function analyzeLineRange(
  line: string,
  a: number,
  b: number,
  format: TextFormat,
  formatting: TextFormatting | undefined,
): LineFormatAnalysis | null {
  const segments = parseFormattedText(line, formatting);
  let visibleStart = Infinity;
  let visibleEnd = -Infinity;
  let spanStart = Infinity;
  let spanEnd = -Infinity;
  let covered = true;
  let found = false;

  for (const segment of segments) {
    if (!segment.text) continue;
    const overlapStart = Math.max(a, segment.start);
    const overlapEnd = Math.min(b, segment.end);
    if (overlapEnd <= overlapStart) continue;
    const selectedText = segment.text.slice(overlapStart - segment.start, overlapEnd - segment.start);
    if (!selectedText.trim()) continue;
    found = true;
    visibleStart = Math.min(visibleStart, overlapStart);
    visibleEnd = Math.max(visibleEnd, overlapEnd);
    spanStart = Math.min(spanStart, segment.start);
    spanEnd = Math.max(spanEnd, segment.end);
    if (!segment.formats.includes(format)) covered = false;
  }

  if (!found) return null;
  return covered
    ? { active: true, start: spanStart, end: spanEnd }
    : { active: false, start: visibleStart, end: visibleEnd };
}

function markerMatchesAtEnd(line: string, end: number, marker: string): boolean {
  return end >= marker.length && line.slice(end - marker.length, end) === marker;
}

function markerMatchesAtStart(line: string, start: number, marker: string): boolean {
  return line.startsWith(marker, start);
}

/**
 * Remove um par de marcadores quando o formato está ativo mas há marcadores de
 * outros formatos entre ele e o texto (ex.: `*_texto_*` → `_texto_`). Percorre
 * para fora saltando marcadores declarados de outros formatos.
 */
function scanOutwardRemoval(
  line: string,
  start: number,
  end: number,
  format: TextFormat,
  rule: WrapFormatRule,
  rules: Partial<Record<TextFormat, FormatRule>>,
): WrapRemoval | null {
  const others: string[] = [];
  for (const otherFormat of TEXT_FORMATS) {
    if (otherFormat === format) continue;
    const otherRule = rules[otherFormat];
    if (!otherRule || otherRule.type !== "wrap") continue;
    others.push(otherRule.start, otherRule.end);
  }
  // Marcadores mais longos primeiro para não fatiar, p.ex., "**" em "*" + "*".
  others.sort((a, b) => b.length - a.length);

  let left = start;
  let leftStart = -1;
  while (left > 0) {
    const other = others.find((marker) => markerMatchesAtEnd(line, left, marker));
    if (other && other.length > rule.start.length) {
      left -= other.length;
      continue;
    }
    if (markerMatchesAtEnd(line, left, rule.start)) {
      leftStart = left - rule.start.length;
      break;
    }
    if (other) {
      left -= other.length;
      continue;
    }
    return null;
  }
  if (leftStart < 0) return null;

  let right = end;
  let rightEnd = -1;
  while (right < line.length) {
    const other = others.find((marker) => markerMatchesAtStart(line, right, marker));
    if (other && other.length > rule.end.length) {
      right += other.length;
      continue;
    }
    if (markerMatchesAtStart(line, right, rule.end)) {
      rightEnd = right + rule.end.length;
      break;
    }
    if (other) {
      right += other.length;
      continue;
    }
    return null;
  }
  if (rightEnd < 0) return null;

  const nextLine =
    line.slice(0, leftStart) + line.slice(leftStart + rule.start.length, right) + line.slice(rightEnd);
  const contentStart = start - rule.start.length;
  return {
    line: nextLine,
    contentStart,
    contentEnd: contentStart + (end - start),
  };
}

function toggleWrapSingleLine(
  line: string,
  a: number,
  b: number,
  format: TextFormat,
  rule: WrapFormatRule,
  formatting: TextFormatting | undefined,
  rules: Partial<Record<TextFormat, FormatRule>>,
  runTable: RunTable,
): WrapRemoval | null {
  const analysis = analyzeLineRange(line, a, b, format, formatting);
  if (!analysis) return null;

  if (analysis.active) {
    // 1) Marcadores imediatamente à volta / incluídos na seleção.
    const direct = detectWrapRemoval(
      line,
      Math.max(0, Math.min(line.length, analysis.start)),
      Math.max(0, Math.min(line.length, analysis.end)),
      format,
      rule,
      runTable,
    );
    if (direct) return direct;
    // 2) Formatos aninhados com marcadores diferentes à volta do texto.
    const scanned = scanOutwardRemoval(
      line,
      analysis.start,
      analysis.end,
      format,
      rule,
      rules,
    );
    if (scanned) return scanned;
    // Formato reconhecido como ativo mas sem par localizável: não duplicar.
    return { line, contentStart: analysis.start, contentEnd: analysis.end };
  }

  let s = analysis.start;
  let e = analysis.end;
  while (s < e && isWhitespace(line[s])) s++;
  while (e > s && isWhitespace(line[e - 1])) e--;
  if (s >= e) return null;

  const nextLine = line.slice(0, s) + rule.start + line.slice(s, e) + rule.end + line.slice(e);
  const contentStart = s + rule.start.length;
  return {
    line: nextLine,
    contentStart,
    contentEnd: contentStart + (e - s),
  };
}

function toggleWrapRange(
  text: string,
  start: number,
  end: number,
  format: TextFormat,
  rule: WrapFormatRule,
  formatting: TextFormatting,
  rules: Partial<Record<TextFormat, FormatRule>>,
  runTable: RunTable,
): AppliedTextFormat {
  let lineStart = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  let out = "";
  let cursor = 0;
  let selectionStart: number | null = null;
  let selectionEnd: number | null = null;
  let changed = false;

  while (lineStart < end && lineStart <= text.length) {
    const newline = text.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    const a = Math.max(start, lineStart);
    const b = Math.min(end, lineEnd);

    if (a < b) {
      const oldLine = text.slice(lineStart, lineEnd);
      const result = toggleWrapSingleLine(
        oldLine,
        a - lineStart,
        b - lineStart,
        format,
        rule,
        formatting,
        rules,
        runTable,
      );
      if (result) {
        out += text.slice(cursor, lineStart);
        const lineOutStart = out.length;
        out += result.line;
        cursor = lineEnd;
        changed = true;
        if (selectionStart === null) selectionStart = lineOutStart + result.contentStart;
        selectionEnd = lineOutStart + result.contentEnd;
      }
    }

    if (lineEnd >= end || newline === -1) break;
    lineStart = lineEnd + 1;
  }

  if (!changed || selectionStart === null || selectionEnd === null) {
    return { text, selectionStart: start, selectionEnd: end };
  }
  out += text.slice(cursor);
  return { text: out, selectionStart, selectionEnd };
}

type LineEdit = {
  start: number;
  end: number;
  delta: number;
  line: string;
};

function mapLineBoundary(pos: number, edits: LineEdit[]): number {
  let cumulative = 0;
  for (const edit of edits) {
    if (pos < edit.start) {
      return pos + cumulative;
    }
    if (pos <= edit.end) {
      return edit.start + cumulative + Math.max(0, pos - edit.start + edit.delta);
    }
    cumulative += edit.delta;
  }
  return pos + cumulative;
}

type TouchedLine = {
  start: number;
  end: number;
  text: string;
};

function touchedLines(text: string, start: number, end: number): TouchedLine[] {
  const lines: TouchedLine[] = [];
  let lineStart = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  while (lineStart < end && lineStart <= text.length) {
    const newline = text.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    // End exclusivo: uma seleção que termina exatamente no início desta linha
    // não a inclui.
    if (lineEnd > start) {
      lines.push({ start: lineStart, end: lineEnd, text: text.slice(lineStart, lineEnd) });
    }
    if (newline === -1 || lineEnd >= end) break;
    lineStart = lineEnd + 1;
  }
  return lines;
}

function toggleLineRange(
  text: string,
  start: number,
  end: number,
  prefix: string,
): AppliedTextFormat {
  const lines = touchedLines(text, start, end);
  const nonEmpty = lines.filter((line) => line.text.trim().length > 0);
  if (nonEmpty.length === 0) {
    return { text, selectionStart: start, selectionEnd: end };
  }

  const allPrefixed = nonEmpty.every((line) => line.text.startsWith(prefix));
  const edits: LineEdit[] = [];
  for (const line of lines) {
    const hasPrefix = line.text.startsWith(prefix);
    if (allPrefixed) {
      if (hasPrefix) {
        edits.push({
          start: line.start,
          end: line.end,
          delta: -prefix.length,
          line: line.text.slice(prefix.length),
        });
      } else {
        edits.push({ start: line.start, end: line.end, delta: 0, line: line.text });
      }
    } else if (line.text.trim().length > 0 && !hasPrefix) {
      edits.push({
        start: line.start,
        end: line.end,
        delta: prefix.length,
        line: prefix + line.text,
      });
    } else {
      edits.push({ start: line.start, end: line.end, delta: 0, line: line.text });
    }
  }

  if (!edits.some((edit) => edit.delta !== 0)) {
    return { text, selectionStart: start, selectionEnd: end };
  }

  let out = "";
  let cursor = 0;
  for (const edit of edits) {
    out += text.slice(cursor, edit.start);
    out += edit.line;
    cursor = edit.end;
  }
  out += text.slice(cursor);

  const newStart = mapLineBoundary(start, edits);
  const newEnd = mapLineBoundary(end, edits);
  return {
    text: out,
    selectionStart: Math.max(0, Math.min(out.length, newStart)),
    selectionEnd: Math.max(0, Math.min(out.length, newEnd)),
  };
}

/**
 * Aplica (ou remove, em toggle) `format` à seleção `[start, end)`.
 *
 * - Formatos inline: envolvem o conteúdo não-espaço da seleção; seleção em
 *   várias linhas é formatada linha a linha para o parser continuar por linha.
 * - `quote`: acrescenta/remove o prefixo em todas as linhas tocadas.
 *
 * A seleção devolvida cobre o conteúdo formatado (sem os marcadores), para
 * permitir combinar formatos ou voltar a premir o mesmo botão.
 */
export function applyTextFormat(
  text: string,
  start: number,
  end: number,
  format: TextFormat,
  formatting: TextFormatting,
): AppliedTextFormat {
  const [s, e] = clampSelection(text, start, end);
  if (s === e) return { text, selectionStart: s, selectionEnd: e };
  const rules = validRules(formatting);
  const rule = rules[format];
  if (!rule) return { text, selectionStart: s, selectionEnd: e };

  // Se o formato não está ativo e entra em conflito com formatos ativos na
  // seleção, substitui-os (remove primeiro os conflituosos).
  const active = getActiveTextFormats(text, s, e, formatting);
  let baseText = text;
  let baseStart = s;
  let baseEnd = e;
  if (!active.includes(format)) {
    const conflicts = getConflictingTextFormats(formatting, active, format);
    if (conflicts.length > 0) {
      for (const conflict of conflicts) {
        const removed = applySingleTextFormat(
          baseText,
          baseStart,
          baseEnd,
          conflict,
          formatting,
          rules,
        );
        baseText = removed.text;
        baseStart = removed.selectionStart;
        baseEnd = removed.selectionEnd;
      }
    }
  }
  return applySingleTextFormat(baseText, baseStart, baseEnd, format, formatting, rules);
}

function applySingleTextFormat(
  text: string,
  start: number,
  end: number,
  format: TextFormat,
  formatting: TextFormatting,
  rules: TextFormattingRules,
): AppliedTextFormat {
  const rule = rules[format];
  if (!rule) return { text, selectionStart: start, selectionEnd: end };
  if (rule.type === "line") {
    return toggleLineRange(text, start, end, rule.prefix);
  }
  return toggleWrapRange(text, start, end, format, rule, formatting, rules, buildRunTable(rules));
}

function lineHasPrefix(line: string, prefix: string): boolean {
  return line.startsWith(prefix);
}

/**
 * Indica se `format` está ativo na seleção atual (para `aria-pressed` e para o
 * toggle). Em várias linhas, só está ativo se todas as linhas com conteúdo o
 * tiverem.
 */
export function isTextFormatActive(
  text: string,
  start: number,
  end: number,
  format: TextFormat,
  formatting: TextFormatting | undefined,
): boolean {
  if (!formatting) return false;
  const rules = validRules(formatting);
  const rule = rules[format];
  if (!rule) return false;
  const [s, e] = clampSelection(text, start, end);
  if (s === e) return false;

  if (rule.type === "line") {
    const nonEmpty = touchedLines(text, s, e).filter((line) => line.text.trim().length > 0);
    return nonEmpty.length > 0 && nonEmpty.every((line) => lineHasPrefix(line.text, rule.prefix));
  }

  let lineStart = s === 0 ? 0 : text.lastIndexOf("\n", s - 1) + 1;
  let found = false;
  while (lineStart < e && lineStart <= text.length) {
    const newline = text.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? text.length : newline;
    const a = Math.max(s, lineStart);
    const b = Math.min(e, lineEnd);
    if (a < b) {
      const line = text.slice(lineStart, lineEnd);
      const analysis = analyzeLineRange(
        line,
        a - lineStart,
        b - lineStart,
        format,
        formatting,
      );
      if (analysis) {
        found = true;
        if (!analysis.active) return false;
      }
    }
    if (lineEnd >= e || newline === -1) break;
    lineStart = lineEnd + 1;
  }
  return found;
}

export function getActiveTextFormats(
  text: string,
  start: number,
  end: number,
  formatting: TextFormatting | undefined,
): TextFormat[] {
  if (!formatting) return [];
  return TEXT_FORMATS.filter((format) => isTextFormatActive(text, start, end, format, formatting));
}
