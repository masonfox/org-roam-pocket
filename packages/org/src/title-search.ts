/**
 * Client title and alias search (batch 5, task 5.1).
 *
 * Pure and synchronous: it runs in the browser over the index snapshot the shell already holds,
 * so a keystroke never waits on the network. The link picker reuses it.
 *
 * Ranking (decision record "5.1 Client title and alias search"):
 *   1. tier: exact > prefix > word-start > fuzzy;
 *   2. at the same tier a title match beats an alias match;
 *   3. within fuzzy, the higher fuzzy score (a plain substring scores above any scattered match);
 *   4. shorter matched string; file node (level 0) before heading node;
 *      title A to Z (base sensitivity); then ID.
 * A node appears at most once, with its best match.
 *
 * Journal days also match date text (review decision 53, 2026-12-15): an ISO
 * date `YYYY-MM-DD`, or a prefix of one that has the full year (`2026-12`),
 * matches the days whose ID (the date) starts with it, and `today` /
 * `yesterday` match that device-local day (only when `now` is given). A date
 * match ranks as a title match: exact for the whole date, `today` and
 * `yesterday`, prefix otherwise.
 */
import type { NoteType } from './notes';

export interface TitleSearchNode {
  id: string;
  title: string;
  aliases: readonly string[];
  file: string;
  level: number;
  type: NoteType;
}

export type MatchTier = 'exact' | 'prefix' | 'word-start' | 'fuzzy';

export interface TitleMatch<N extends TitleSearchNode = TitleSearchNode> {
  node: N;
  tier: MatchTier;
  field: 'title' | 'alias';
  /** The alias that matched, when `field === 'alias'`. */
  alias?: string;
  /** Higher is better: tier base (exact 3000, prefix 2000, word-start 1000, fuzzy 0) plus, for fuzzy, 0–999. */
  score: number;
}

export type SearchFilter = 'All' | 'People' | 'MOCs' | 'Notes' | 'Books' | 'Journal';

/** Chip order from the spec. */
export const SEARCH_FILTERS: readonly SearchFilter[] = [
  'All',
  'People',
  'MOCs',
  'Notes',
  'Books',
  'Journal',
];

export const FILTER_TYPES: Record<Exclude<SearchFilter, 'All'>, NoteType> = {
  People: 'person',
  MOCs: 'moc',
  Notes: 'note',
  Books: 'literature',
  Journal: 'journal',
};

const TIER_RANK: Record<MatchTier, number> = { exact: 3, prefix: 2, 'word-start': 1, fuzzy: 0 };
const TIER_BASE = 1000;
const COMBINING_MARKS = /\p{M}+/gu;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** NFKD, combining marks removed, lower case, whitespace collapsed, trimmed. */
export function normalizeForSearch(s: string): string {
  return s
    .normalize('NFKD')
    .toLowerCase()
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base' });

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareByTitle(a: TitleSearchNode, b: TitleSearchNode): number {
  return collator.compare(a.title, b.title) || compareIds(a.id, b.id);
}

/** Nodes A to Z by title (base sensitivity), then ID. */
export function sortByTitle<N extends TitleSearchNode>(nodes: readonly N[]): N[] {
  return [...nodes].sort(compareByTitle);
}

/** Count per filter; All is the total. */
export function countByFilter(nodes: readonly { type: NoteType }[]): Record<SearchFilter, number> {
  const counts: Record<SearchFilter, number> = {
    All: nodes.length,
    People: 0,
    MOCs: 0,
    Notes: 0,
    Books: 0,
    Journal: 0,
  };
  for (const n of nodes) {
    switch (n.type) {
      case 'person':
        counts.People++;
        break;
      case 'moc':
        counts.MOCs++;
        break;
      case 'note':
        counts.Notes++;
        break;
      case 'literature':
        counts.Books++;
        break;
      case 'journal':
        counts.Journal++;
        break;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Matching

interface Candidate {
  tier: MatchTier;
  /** 0–999 within fuzzy; 0 for the other tiers. */
  fuzzy: number;
  field: 'title' | 'alias';
  alias?: string;
  length: number;
}

const isHighSurrogate = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLowSurrogate = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** Whether offset `i` starts a word: the whole code point before it (astral too) is not a letter or digit. */
function isWordStart(text: string, i: number): boolean {
  if (i === 0) return true;
  const before = text.charCodeAt(i - 1);
  // Inside a surrogate pair: the middle of one character, never a boundary.
  if (isHighSurrogate(before) && isLowSurrogate(text.charCodeAt(i))) return false;
  if (i >= 2 && isLowSurrogate(before) && isHighSurrogate(text.charCodeAt(i - 2))) {
    return !WORD_CHAR.test(text.slice(i - 2, i));
  }
  return !WORD_CHAR.test(text.charAt(i - 1));
}

const WORD_START_BONUS = 10;
const CONSECUTIVE_BONUS = 5;
const NEG = -Infinity;

/**
 * Best raw score of `query` as an in-order subsequence of `text`, or null when it is not one.
 * Rewards matches at word starts and runs of consecutive characters; penalises each skipped
 * character between matches and the position of the first match. O(|query| * |text|).
 */
function subsequenceScore(text: string, query: string): number | null {
  const n = text.length;
  const m = query.length;
  // Fast reject.
  let k = 0;
  for (let i = 0; i < n && k < m; i++) if (text[i] === query[k]) k++;
  if (k < m) return null;

  let prev = new Float64Array(n).fill(NEG);
  for (let i = 0; i < n; i++) {
    if (text[i] === query[0]) prev[i] = (isWordStart(text, i) ? WORD_START_BONUS : 0) - i;
  }
  for (let j = 1; j < m; j++) {
    const cur = new Float64Array(n).fill(NEG);
    // best over k < i-1 of prev[k] + k (gap penalty is i-k-1).
    let bestFar = NEG;
    for (let i = 1; i < n; i++) {
      const far = i >= 2 ? (prev[i - 2] ?? NEG) : NEG;
      if (far > NEG) bestFar = Math.max(bestFar, far + (i - 2));
      if (text[i] !== query[j]) continue;
      const bonus = isWordStart(text, i) ? WORD_START_BONUS : 0;
      const adjacent = prev[i - 1] ?? NEG;
      let best = NEG;
      if (adjacent > NEG) best = adjacent + CONSECUTIVE_BONUS;
      if (bestFar > NEG) best = Math.max(best, bestFar - (i - 1));
      if (best > NEG) cur[i] = best + bonus;
    }
    prev = cur;
  }
  let best = NEG;
  for (const v of prev) if (v > best) best = v;
  return best;
}

/** Match one normalised string; null when the query does not match it. */
function matchString(text: string, query: string): { tier: MatchTier; fuzzy: number } | null {
  if (text.length < query.length) return null;
  if (text === query) return { tier: 'exact', fuzzy: 0 };
  if (text.startsWith(query)) return { tier: 'prefix', fuzzy: 0 };
  const firstSub = text.indexOf(query);
  let idx = firstSub;
  while (idx > 0) {
    if (isWordStart(text, idx)) return { tier: 'word-start', fuzzy: 0 };
    idx = text.indexOf(query, idx + 1);
  }
  if (firstSub > 0) {
    // A substring inside a word: the top band of fuzzy, earlier is better.
    return { tier: 'fuzzy', fuzzy: 900 + (99 - Math.min(firstSub, 99)) };
  }
  const raw = subsequenceScore(text, query);
  if (raw === null) return null;
  return { tier: 'fuzzy', fuzzy: Math.max(0, Math.min(899, 450 + raw)) };
}

/** Negative when `a` ranks before `b` (within one node: tier, field, fuzzy score, length). */
function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    TIER_RANK[b.tier] - TIER_RANK[a.tier] ||
    (a.field === b.field ? 0 : a.field === 'title' ? -1 : 1) ||
    b.fuzzy - a.fuzzy ||
    a.length - b.length
  );
}

interface Normalised {
  aliasesRef: readonly string[];
  rawTitle: string;
  normTitle: string;
  normAliases: string[];
}

/** Per-node normalisation cache, so repeated keystrokes over one snapshot skip the work. */
const normCache = new WeakMap<object, Normalised>();

function normalisedOf(node: TitleSearchNode): Normalised {
  const hit = normCache.get(node);
  if (hit && hit.rawTitle === node.title && hit.aliasesRef === node.aliases) return hit;
  const entry: Normalised = {
    aliasesRef: node.aliases,
    rawTitle: node.title,
    normTitle: normalizeForSearch(node.title),
    normAliases: node.aliases.map(normalizeForSearch),
  };
  normCache.set(node, entry);
  return entry;
}

/** Options of the title search. */
export interface TitleSearchOptions {
  /** Device-local now: lets `today` and `yesterday` match journal days. */
  now?: Date;
}

/** `YYYY-MM-DD` of the device-local day `offset` days from `now` (a journal day's ID). */
export function localDayId(now: Date, offset = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const DAY_ID_RE = /^\d{4}-\d{2}-\d{2}$/u;
/** An ISO date, or a prefix of one with the full year: `2026`, `2026-1`, `2026-12-`, `2026-12-10`. */
const ISO_PREFIX_RE = /^\d{4}(?:-\d{0,2}(?:-\d{0,2})?)?$/u;

/** How a journal day matches date text (a normalised query), or null. */
function dateMatch(node: TitleSearchNode, query: string, now?: Date): MatchTier | null {
  if (node.type !== 'journal' || !DAY_ID_RE.test(node.id)) return null;
  if (query === 'today' || query === 'yesterday') {
    if (!now) return null;
    return node.id === localDayId(now, query === 'today' ? 0 : -1) ? 'exact' : null;
  }
  if (!ISO_PREFIX_RE.test(query) || !node.id.startsWith(query)) return null;
  return node.id === query ? 'exact' : 'prefix';
}

function bestCandidate(
  node: TitleSearchNode,
  query: string,
  options: TitleSearchOptions,
): Candidate | null {
  const norm = normalisedOf(node);
  let best: Candidate | null = null;
  const t = matchString(norm.normTitle, query);
  if (t) best = { ...t, field: 'title', length: norm.normTitle.length };
  const day = dateMatch(node, query, options.now);
  if (day) {
    const cand: Candidate = { tier: day, fuzzy: 0, field: 'title', length: node.id.length };
    if (!best || compareCandidates(cand, best) < 0) best = cand;
  }
  for (const [i, text] of norm.normAliases.entries()) {
    const a = matchString(text, query);
    if (!a) continue;
    const alias = node.aliases[i] ?? text;
    const cand: Candidate = { ...a, field: 'alias', alias, length: text.length };
    if (!best || compareCandidates(cand, best) < 0) best = cand;
  }
  return best;
}

/** Ranked matches over all nodes (no type filter). Empty or whitespace query gives []. */
export function searchTitles<N extends TitleSearchNode>(
  nodes: readonly N[],
  query: string,
  options: TitleSearchOptions = {},
): TitleMatch<N>[] {
  const q = normalizeForSearch(query);
  if (!q) return [];
  const found: { node: N; cand: Candidate }[] = [];
  for (const node of nodes) {
    const cand = bestCandidate(node, q, options);
    if (cand) found.push({ node, cand });
  }
  found.sort(
    (a, b) =>
      compareCandidates(a.cand, b.cand) ||
      (a.node.level === 0 ? 0 : 1) - (b.node.level === 0 ? 0 : 1) ||
      compareByTitle(a.node, b.node),
  );
  return found.map(({ node, cand }) => {
    const match: TitleMatch<N> = {
      node,
      tier: cand.tier,
      field: cand.field,
      score: TIER_RANK[cand.tier] * TIER_BASE + cand.fuzzy,
    };
    if (cand.field === 'alias' && cand.alias !== undefined) match.alias = cand.alias;
    return match;
  });
}

/**
 * One call for the Find screen. Results: the ranked matches narrowed to the filter; for an empty
 * query, the filter's nodes A to Z (as tier 'exact', score 0), or [] with All (the screen shows
 * Recent). Counts: per filter over the query's matches; with an empty query, over all nodes.
 */
export function titleSearch<N extends TitleSearchNode>(
  nodes: readonly N[],
  query: string,
  filter: SearchFilter,
  options: TitleSearchOptions = {},
): { results: TitleMatch<N>[]; counts: Record<SearchFilter, number> } {
  if (!normalizeForSearch(query)) {
    const counts = countByFilter(nodes);
    if (filter === 'All') return { results: [], counts };
    const type = FILTER_TYPES[filter];
    const results = sortByTitle(nodes.filter((n) => n.type === type)).map(
      (node): TitleMatch<N> => ({ node, tier: 'exact', field: 'title', score: 0 }),
    );
    return { results, counts };
  }
  const matches = searchTitles(nodes, query, options);
  const counts = countByFilter(matches.map((m) => m.node));
  if (filter === 'All') return { results: matches, counts };
  const type = FILTER_TYPES[filter];
  return { results: matches.filter((m) => m.node.type === type), counts };
}
