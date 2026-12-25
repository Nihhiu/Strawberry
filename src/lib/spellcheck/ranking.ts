/**
 * Pure suggestion ranking for the spellcheck engine. Hunspell's list is only a
 * candidate pool: its order is frequency-agnostic and mixes dictionaries, so
 * candidates are rescored here before the first one is pre-selected (auto-open
 * + Tab accepts rank 0 immediately).
 *
 * No runtime imports on purpose, so this module can be exercised directly.
 */
export interface SuggestionCandidate {
  value: string;
  /** Dictionary id the candidate came from (used for the cross-dictionary penalty). */
  dict: string;
}

/**
 * Optimal String Alignment distance: Levenshtein plus adjacent transposition
 * at cost 1, so a swapped pair (recieve→receive, wrold→world) counts as one
 * typo instead of two.
 */
export function editDistance(a: string, b: string): number {
  const rows = a.length;
  const cols = b.length;
  if (rows === 0) return cols;
  if (cols === 0) return rows;
  const table: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
  for (let row = 0; row <= rows; row += 1) table[row][0] = row;
  for (let col = 0; col <= cols; col += 1) table[0][col] = col;
  for (let row = 1; row <= rows; row += 1) {
    const rowCode = a.charCodeAt(row - 1);
    for (let col = 1; col <= cols; col += 1) {
      const cost = rowCode === b.charCodeAt(col - 1) ? 0 : 1;
      let value = Math.min(
        table[row - 1][col] + 1,
        table[row][col - 1] + 1,
        table[row - 1][col - 1] + cost,
      );
      if (
        row > 1 &&
        col > 1 &&
        rowCode === b.charCodeAt(col - 2) &&
        a.charCodeAt(row - 2) === b.charCodeAt(col - 1)
      ) {
        value = Math.min(value, table[row - 2][col - 2] + 1);
      }
      table[row][col] = value;
    }
  }
  return table[rows][cols];
}

const WHITESPACE = /\s/;
const HYPHEN = /[-–—]/;

function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

function sortedLetters(value: string): string {
  return [...value].sort().join("");
}

function isSubsequence(needle: string, haystack: string): boolean {
  let cursor = 0;
  for (let index = 0; index < haystack.length && cursor < needle.length; index += 1) {
    if (needle[cursor] === haystack[index]) cursor += 1;
  }
  return cursor === needle.length;
}

/**
 * Lower is better. OSA distance is the base; then:
 * - hyphenated candidates get +2.5 and whitespace (multi-word) +3.5, so they
 *   never outrank clean single-word corrections;
 * - accent-only fixes are boosted the most (voce→você, nao→não, relatorio→relatório);
 * - candidates with the exact same letters (anagram / transposition:
 *   recieve→receive, wrold→world, becuase→because) get a boost;
 * - completions that insert letters inside the word while keeping its ending
 *   (adress→address, helo→hello, computadr→computador) beat truncations that
 *   drop typed letters (dress, wold, computar);
 * - a suggestion that changes the first letter is slightly demoted (typos
 *   usually keep the opening letter: helo→help over gelo).
 */
export function scoreSuggestion(word: string, candidate: string): number {
  const typed = word.toLocaleLowerCase();
  const suggestion = candidate.toLocaleLowerCase();
  let score = editDistance(typed, suggestion);
  const whitespace = WHITESPACE.test(suggestion);
  const hyphen = HYPHEN.test(suggestion);
  if (whitespace) score += 3.5;
  else if (hyphen) score += 2.5;
  if (!whitespace && !hyphen && typed.length > 1 && typed !== suggestion) {
    if (stripDiacritics(typed) === stripDiacritics(suggestion)) {
      score -= 0.6;
    } else if (sortedLetters(typed) === sortedLetters(suggestion)) {
      score -= 0.5;
    } else if (
      suggestion.length > typed.length &&
      typed[typed.length - 1] === suggestion[suggestion.length - 1] &&
      isSubsequence(typed, suggestion)
    ) {
      score -= 0.35;
    }
  }
  if (typed.length > 0 && suggestion.length > 0 && typed[0] !== suggestion[0]) {
    score += 0.15;
  }
  return score;
}

interface Entry {
  value: string;
  dict: string;
  index: number;
  distance: number;
  /** Same letters as the typed word with a different hyphen/space segmentation. */
  segmentedNoise: boolean;
}

/**
 * Candidates farther than the best match + this spread are dropped as noise.
 */
const MAX_DISTANCE_SPREAD = 1;
/** In the hyphenated/multi-word fallback, keep only suggestions this close to the best score. */
const MAX_SCORE_SPREAD = 1.5;
/** Hyphenated / multi-word suggestions are only a fallback below this many clean words. */
const MIN_CLEAN_SUGGESTIONS = 2;

interface Scored {
  value: string;
  dict: string;
  index: number;
  distance: number;
  score: number;
}

/**
 * Rank a candidate pool for `word`, primary (best) suggestion first.
 * Clean single-word suggestions come first; hyphenated / multi-word ones are
 * only used as a fallback when fewer than two clean suggestions are close.
 */
export function rankSuggestions(
  word: string,
  candidates: SuggestionCandidate[],
  max = 5,
): string[] {
  const original = word.toLocaleLowerCase();
  const originalCollapsed = original.replace(/[\s\-–—]/g, "");
  const seen = new Set<string>();
  const clean: Entry[] = [];
  const segmented: Entry[] = [];

  candidates.forEach(({ value: rawValue, dict }, index) => {
    const value = rawValue.trim();
    if (!value) return;
    const normalized = value.toLocaleLowerCase();
    if (normalized === original || seen.has(normalized)) return;
    seen.add(normalized);
    const separated = WHITESPACE.test(value) || HYPHEN.test(value);
    // Segmentation noise: the exact typed letters with a different hyphen /
    // space split ("relato-rio", "obriga-doo", "a dress", "bem-vindo o").
    // Compared on collapsed forms so hyphenated typos are covered too. Kept
    // only as a fallback when nothing cleaner exists (e.g. bemvindo→bem-vindo).
    const collapsed = normalized.replace(/[\s\-–—]/g, "");
    const segmentedNoise = separated && collapsed === originalCollapsed;
    const entry: Entry = {
      value,
      dict,
      index,
      distance: editDistance(original, normalized),
      segmentedNoise,
    };
    if (separated) segmented.push(entry);
    else clean.push(entry);
  });

  const rank = (entries: Entry[]): Scored[] => {
    if (entries.length === 0) return [];
    const bestByDict = new Map<string, number>();
    for (const entry of entries) {
      const best = bestByDict.get(entry.dict);
      if (best === undefined || entry.distance < best) bestByDict.set(entry.dict, entry.distance);
    }
    const globalBest = Math.min(...bestByDict.values());
    const threshold = globalBest + MAX_DISTANCE_SPREAD;
    const scored = entries
      .filter((entry) => entry.distance <= threshold)
      .map((entry) => {
        // Lookalikes from a dictionary that fits the typo less well sink below
        // the candidates of the dictionary that produced the closest match.
        const dictPenalty = (bestByDict.get(entry.dict) ?? entry.distance) - globalBest;
        return {
          value: entry.value,
          dict: entry.dict,
          index: entry.index,
          distance: entry.distance,
          score: scoreSuggestion(original, entry.value) + dictPenalty,
        };
      });
    if (scored.length === 0) return [];
    // Ties keep the primary suggestion's own language first, so the order does
    // not depend on which dictionary happened to be queried first.
    const bestScore = Math.min(...scored.map((item) => item.score));
    const primaryDict = (scored.find((item) => item.score === bestScore) ?? scored[0]).dict;
    return scored.sort(
      (a, b) =>
        a.score - b.score ||
        Number(a.dict !== primaryDict) - Number(b.dict !== primaryDict) ||
        a.index - b.index,
    );
  };

  const cleanRanked = rank(clean);
  if (cleanRanked.length >= MIN_CLEAN_SUGGESTIONS) {
    return cleanRanked.slice(0, max).map((item) => item.value);
  }

  // Fallback: clean suggestions are scarce. Segmentation noise is ignored when
  // any non-noise candidate is at least as close to the typed word.
  const nonNoiseBest = Math.min(
    Infinity,
    ...clean.map((entry) => entry.distance),
    ...segmented.filter((entry) => !entry.segmentedNoise).map((entry) => entry.distance),
  );
  const usableSegmented = segmented.filter(
    (entry) => !(entry.segmentedNoise && entry.distance >= nonNoiseBest),
  );
  const merged = [...cleanRanked, ...rank(usableSegmented)];
  if (merged.length === 0) return [];
  const bestScore = Math.min(...merged.map((item) => item.score));
  // Fallback suggestions stay in the language of the closest match, so
  // hyphenated lookalikes generated by the other dictionary do not tag along.
  const fallbackDict = (merged.find((item) => item.score === bestScore) ?? merged[0]).dict;
  return merged
    .filter(
      (item) =>
        item.dict === fallbackDict &&
        item.score <= bestScore + MAX_SCORE_SPREAD,
    )
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, max)
    .map((item) => item.value);
}
