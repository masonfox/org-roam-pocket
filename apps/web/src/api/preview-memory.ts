/**
 * Session previews (design.md decisions 1 and 2; session-preview spec
 * "Preview on return", "Every return asks the server", "Own writes drop
 * previews", "Previews are bounded and temporary"). In memory only, for the
 * life of the tab: never written to `localStorage`, `sessionStorage` or
 * IndexedDB, so a reload has none.
 *
 * Keyed by view (`note:<id>` or `day:<date>`), never by the note's own id
 * alone: the same note can be previewed from two views (a note screen and a
 * journal day) with different scroll positions and different "left at"
 * clocks. Only a server GET's answer may be offered (`fromCache` copies and
 * `setQueryData` text are never passed in by a caller that follows this
 * module's contract; `offer` also refuses a `fromCache` note defensively).
 *
 * Generation numbers (design.md decision 3): `bumpGeneration` is called by
 * `withPreviewEviction` when a write starts and again when it settles, so a
 * GET whose window overlaps the write — whichever side it started or
 * finished on — is never recorded, covering both orderings without the
 * memory needing to know anything about the write itself.
 */

export type PreviewKey = string;

export const PREVIEW_MAX_ENTRIES = 20;
export const PREVIEW_MAX_CHARS = 2_000_000;
export const PREVIEW_TTL_MS = 5 * 60 * 1000;

/** Scroll position captured when leaving a preview's screen (design 6). */
export interface PreviewScroll {
  /** The first visible heading's anchor id; null for the top or no anchor found. */
  anchor: string | null;
  /** Pixels from the heading's top to the viewport top, or raw `scrollY` when `anchor` is null. */
  offset: number;
}

/** The minimal shape `PreviewMemory` needs from a note response. */
export interface PreviewableNote {
  id: string;
  file: string;
  text: string;
  fromCache?: string;
}

/** What a preview renders: every field of the stored note except `rev` (design 4). */
export type PreviewOf<N extends PreviewableNote> = Omit<N, 'rev'>;

interface StoredEntry<N extends PreviewableNote> {
  note: N;
  scroll: PreviewScroll | null;
  /** Epoch ms the screen was left at; null while the screen that holds it is still open. */
  leftAt: number | null;
  /** LRU order: a higher number was touched more recently. */
  touchedAt: number;
}

/**
 * The session's previews: at most `PREVIEW_MAX_ENTRIES` entries and
 * `PREVIEW_MAX_CHARS` characters of text combined, least recently used
 * dropped first (session-preview "Previews are bounded and temporary").
 */
export class PreviewMemory<N extends PreviewableNote = PreviewableNote> {
  private readonly entries = new Map<PreviewKey, StoredEntry<N>>();
  private readonly now: () => number;
  private seq = 0;
  private gen = 0;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** The generation a GET should remember at the moment it starts (design 3). */
  currentGeneration(): number {
    return this.gen;
  }

  /** Raises the generation; called by `withPreviewEviction` on a write's start and settle. */
  bumpGeneration(): number {
    this.gen += 1;
    return this.gen;
  }

  /**
   * Offers a server GET's answer for `key`. Ignored when the note is a
   * device copy (`fromCache`), larger than the single-note budget alone, or
   * `startGen` no longer matches the current generation (a write's window
   * overlapped this read). Keeps any scroll already recorded for `key`.
   */
  offer(key: PreviewKey, note: N, startGen: number): void {
    if (note.fromCache !== undefined) return;
    if (startGen !== this.gen) return;
    if (note.text.length > PREVIEW_MAX_CHARS) {
      // Too large to keep alone; never evicts others for it (session-preview
      // "Very large note").
      this.entries.delete(key);
      return;
    }
    const scroll = this.entries.get(key)?.scroll ?? null;
    this.entries.set(key, { note, scroll, leftAt: null, touchedAt: ++this.seq });
    this.evict();
  }

  /** Records the scroll position and the moment the screen left (design 2 and 6). */
  leave(key: PreviewKey, scroll: PreviewScroll | null): void {
    const e = this.entries.get(key);
    if (!e) return;
    e.scroll = scroll;
    e.leftAt = this.now();
    e.touchedAt = ++this.seq;
  }

  /**
   * The live preview for `key`, or null when there is none, it was never
   * left, or more than five minutes have passed since (a negative age, from
   * the clock moving back, counts as expired). Reading does not touch LRU
   * order: a preview on screen is not kept alive by being looked at again
   * (design 5: "the limit applies when it is chosen").
   */
  take(key: PreviewKey): { note: PreviewOf<N>; scroll: PreviewScroll | null } | null {
    const e = this.entries.get(key);
    if (!e || e.leftAt === null) return null;
    const age = this.now() - e.leftAt;
    if (age < 0 || age > PREVIEW_TTL_MS) return null;
    const note = { ...e.note } as N & { rev?: unknown };
    delete note.rev;
    return { note: note as PreviewOf<N>, scroll: e.scroll };
  }

  /** Drops the preview for `key` only (a 404, an explicit miss). */
  drop(key: PreviewKey): void {
    this.entries.delete(key);
  }

  /**
   * Drops every view holding this note's file: itself by id, and any other
   * view (a heading node, a journal day) whose stored note shares the file.
   */
  dropNote(id: string): void {
    const match = [...this.entries.values()].find((e) => e.note.id === id);
    const file = match?.note.file;
    for (const [k, e] of this.entries) {
      if (e.note.id === id || (file !== undefined && e.note.file === file)) this.entries.delete(k);
    }
  }

  /** Drops every preview (a write whose affected notes are not known). */
  clear(): void {
    this.entries.clear();
  }

  private evict(): void {
    const byLru = () => [...this.entries.entries()].sort((a, b) => a[1].touchedAt - b[1].touchedAt);
    while (this.entries.size > PREVIEW_MAX_ENTRIES) {
      const oldest = byLru()[0];
      if (!oldest) break;
      this.entries.delete(oldest[0]);
    }
    let total = 0;
    for (const e of this.entries.values()) total += e.note.text.length;
    while (total > PREVIEW_MAX_CHARS && this.entries.size > 0) {
      const oldest = byLru()[0];
      if (!oldest) break;
      total -= oldest[1].note.text.length;
      this.entries.delete(oldest[0]);
    }
  }
}

export const noteViewKey = (id: string): PreviewKey => `note:${id}`;
export const dayViewKey = (date: string): PreviewKey => `day:${date}`;
