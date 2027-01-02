/**
 * Catálogo e pesquisa de emojis do picker: dados gerados por
 * `scripts/generate-emoji-data.mjs` (Unicode emoji-test + anotações CLDR
 * PT/EN) em `emojiData.generated.ts`, importado sob demanda pelo composer.
 * Aqui vivem só as regras puras — grupos, normalização para pesquisa
 * (sem acentos nem maiúsculas) e a lista de recentes em localStorage.
 */

export type EmojiGroupId =
  | "smileys"
  | "people"
  | "animals"
  | "food"
  | "travel"
  | "activities"
  | "objects"
  | "symbols"
  | "flags";

export interface EmojiEntry {
  emoji: string;
  /** Nome CLDR (PT quando existe; senão EN/Unicode). */
  name: string;
  /** Palavras-chave CLDR PT+EN juntas por espaços, para a pesquisa. */
  keywords: string;
  group: EmojiGroupId;
}

export const EMOJI_GROUP_IDS: EmojiGroupId[] = [
  "smileys",
  "people",
  "animals",
  "food",
  "travel",
  "activities",
  "objects",
  "symbols",
  "flags",
];

/** Key i18n do rótulo de cada grupo (definidas nas locales). */
export const EMOJI_GROUP_LABEL_KEYS = {
  smileys: "chat.emojiGroupSmileys",
  people: "chat.emojiGroupPeople",
  animals: "chat.emojiGroupAnimals",
  food: "chat.emojiGroupFood",
  travel: "chat.emojiGroupTravel",
  activities: "chat.emojiGroupActivities",
  objects: "chat.emojiGroupObjects",
  symbols: "chat.emojiGroupSymbols",
  flags: "chat.emojiGroupFlags",
} as const;

/** Minusculas sem diacríticos: "Coração" e "coracao" encontram o mesmo. */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function isSkinToneModifier(codePoint: number): boolean {
  return codePoint >= 0x1f3fb && codePoint <= 0x1f3ff;
}

/** true em variantes com tom de pele (👍🏽); a grelha de categoria mostra a base. */
export function containsSkinToneModifier(emoji: string): boolean {
  for (const char of emoji) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (isSkinToneModifier(codePoint)) return true;
  }
  return false;
}

export interface EmojiSearchItem {
  entry: EmojiEntry;
  /** Nome + palavras-chave já normalizados, calculados uma vez ao carregar. */
  haystack: string;
}

export function buildEmojiSearchIndex(entries: readonly EmojiEntry[]): EmojiSearchItem[] {
  return entries.map((entry) => ({
    entry,
    haystack: normalizeSearchText(`${entry.name} ${entry.keywords}`),
  }));
}

/**
 * Pesquisa por tokens: todos os termos têm de aparecer no nome/palavras-chave
 * normalizados. Colar o próprio emoji também o encontra (inclui tons de pele).
 */
export function searchEmojiIndex(
  index: readonly EmojiSearchItem[],
  query: string,
  limit = 240,
): EmojiEntry[] {
  const raw = query.trim();
  const tokens = normalizeSearchText(raw).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const results: EmojiEntry[] = [];
  for (const item of index) {
    const matches =
      item.entry.emoji === raw ||
      tokens.every((token) => item.haystack.includes(token));
    if (matches) {
      results.push(item.entry);
      if (results.length >= limit) break;
    }
  }
  return results;
}

/**
 * Parse do JSON cru de `emojiData.generated.ts`. É chamado só DEPOIS de o
 * dynamic import resolver (e adiado um frame no composer), nunca no
 * module-eval: importar o chunk passa a ser só definir a string.
 */
export function parseEmojiData(json: string): EmojiEntry[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) {
    throw new Error("emojiData: esperado um array de entradas");
  }
  return parsed as EmojiEntry[];
}

export const EMOJI_GRID_COLUMNS = 8;
/** Altura de linha da grelha: botão de 34px + gap de 2px (`gap-0.5`). */
export const EMOJI_GRID_ROW_HEIGHT = 36;
export const EMOJI_GRID_GAP = 2;
/** Linhas extra renderizadas acima/abaixo da área visível. */
export const EMOJI_GRID_OVERSCAN_ROWS = 2;

export interface EmojiGridWindow {
  /** Primeiro índice renderizado (inclusive). */
  startIndex: number;
  /** Último índice renderizado (exclusivo). */
  endIndex: number;
  startRow: number;
  /** Linha exclusiva depois da última renderizada. */
  endRow: number;
  /** Deslocamento do topo da janela dentro do espaçador total. */
  offsetTop: number;
  /** Altura total do espaçador (= altura completa da grelha). */
  totalHeight: number;
  totalRows: number;
}

/**
 * Janela visível de uma grelha de emojis a partir do `scrollTop`: só as
 * linhas visíveis + overscan são renderizadas; o resto é um espaçador com
 * a altura total, para a barra de scroll manter o tamanho real.
 */
export function getEmojiGridWindow(input: {
  count: number;
  scrollTop: number;
  viewportHeight: number;
  columns?: number;
  rowHeight?: number;
  gap?: number;
  overscanRows?: number;
}): EmojiGridWindow {
  const columns = Math.max(1, Math.floor(input.columns ?? EMOJI_GRID_COLUMNS));
  const rowHeight = Math.max(1, input.rowHeight ?? EMOJI_GRID_ROW_HEIGHT);
  const gap = Math.max(
    0,
    Math.min(input.gap ?? EMOJI_GRID_GAP, rowHeight),
  );
  const overscanRows = Math.max(
    0,
    Math.floor(input.overscanRows ?? EMOJI_GRID_OVERSCAN_ROWS),
  );
  const count = Math.max(
    0,
    Number.isFinite(input.count) ? Math.floor(input.count) : 0,
  );
  const totalRows = Math.ceil(count / columns);
  if (totalRows === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      startRow: 0,
      endRow: 0,
      offsetTop: 0,
      totalHeight: 0,
      totalRows: 0,
    };
  }
  const scrollTop = Math.max(
    0,
    Number.isFinite(input.scrollTop) ? input.scrollTop : 0,
  );
  const viewportHeight = Math.max(
    rowHeight,
    Number.isFinite(input.viewportHeight) ? input.viewportHeight : rowHeight,
  );
  const totalHeight = totalRows * rowHeight - gap;
  // Clamp à última linha: um scrollTop stale (ex.: lista encolheu) não pode
  // produzir uma janela vazia depois do fim.
  const firstVisibleRow = Math.min(
    totalRows - 1,
    Math.floor(scrollTop / rowHeight),
  );
  const endVisibleRow = Math.ceil((scrollTop + viewportHeight) / rowHeight);
  const startRow = Math.max(0, firstVisibleRow - overscanRows);
  const endRow = Math.min(
    totalRows,
    Math.max(startRow, endVisibleRow + overscanRows),
  );
  return {
    startIndex: startRow * columns,
    endIndex: Math.min(count, endRow * columns),
    startRow,
    endRow,
    offsetTop: startRow * rowHeight,
    totalHeight,
    totalRows,
  };
}

/** Filtra stickers pelo nome com a mesma normalização da pesquisa de emojis. */
export function matchesSearchQuery(text: string, query: string): boolean {
  const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = normalizeSearchText(text);
  return tokens.every((token) => haystack.includes(token));
}

const RECENT_EMOJIS_STORAGE_KEY = "strawberry.emoji.recents.v1";
export const MAX_RECENT_EMOJIS = 24;

export function loadRecentEmojis(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(RECENT_EMOJIS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .slice(0, MAX_RECENT_EMOJIS);
  } catch {
    return [];
  }
}

/** Novo emoji à cabeça (sem duplicados), teto `MAX_RECENT_EMOJIS`; persiste best-effort. */
export function addRecentEmoji(recents: readonly string[], emoji: string): string[] {
  const next = [emoji, ...recents.filter((value) => value !== emoji)].slice(
    0,
    MAX_RECENT_EMOJIS,
  );
  try {
    globalThis.localStorage?.setItem(RECENT_EMOJIS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* localStorage indisponível (ex.: Node/testes) */
  }
  return next;
}
