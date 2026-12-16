/**
 * Note templates, file slugs and `#+created` timestamps (task 8.1; design D9;
 * `note-creation` spec). Pure: no I/O, no clock, no randomness. The caller
 * passes the time and the node ID.
 *
 * The four templates are data: {@link TEMPLATES} has one row per template
 * (folder, title rule, header lines, created format, body) and
 * {@link renderTemplate} renders any row. A fifth template, or a template that
 * moves to another folder, is a change to one row.
 *
 * The output reproduces the maintainer's Emacs capture templates byte for byte:
 * the org-roam ID drawer, then the header lines in the template's order, one
 * blank line, then the body. See `batch8-decision.md` for each byte the spec
 * does not pin and why it was chosen.
 */

export type TemplateKind = 'note' | 'literature' | 'moc' | 'person';

/**
 * A wall-clock time with no time zone: the device's local date and time at the
 * moment of Create (the server never reads its own clock for `#+created`).
 */
export interface WallClock {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  day: number;
  /** 0 to 23. */
  hour: number;
  /** 0 to 59. */
  minute: number;
}

/** A `#+key: value` line. `value` is a fixed string or a slot filled when rendering. */
interface HeaderLine {
  key: string;
  value: string | { slot: 'title' | 'created' };
}

export interface TemplateDef {
  kind: TemplateKind;
  /** Card title on the New tab. */
  label: string;
  /** What the card says the template adds. */
  detail: string;
  /** Folder under the notes root, with a trailing slash. */
  folder: string;
  /**
   * Text added to the typed title (` (MOC)`), or '' for none. The slug comes
   * from the typed title without it, as the Emacs template slugs `${title}`
   * before the suffix is added. A typed title that already ends in the suffix
   * is not given it twice (spec "Suffix typed by the user is not doubled").
   */
  titleSuffix: string;
  /** `datetime`: `[2026-12-13 Sun 10:00]`; `date`: `[2026-12-13 Sun]`. */
  created: 'datetime' | 'date';
  /** Header lines in file order, after the ID drawer. */
  headers: readonly HeaderLine[];
  /** Text after the blank line that ends the header ('' for none). */
  body: string;
}

const TITLE: HeaderLine = { key: 'title', value: { slot: 'title' } };
const CREATED: HeaderLine = { key: 'created', value: { slot: 'created' } };

/** The four templates, in New-tab order. */
export const TEMPLATES: readonly TemplateDef[] = [
  {
    kind: 'note',
    label: 'Note',
    detail: 'title and created date',
    // Proposal open question 1: Mason confirms the folder on the golden check.
    folder: 'permanent/',
    titleSuffix: '',
    created: 'datetime',
    headers: [TITLE, CREATED],
    body: '',
  },
  {
    kind: 'literature',
    label: 'Literature',
    detail: 'with a source line',
    folder: 'literature/',
    titleSuffix: '',
    created: 'datetime',
    headers: [
      TITLE,
      CREATED,
      { key: 'filetags', value: ':literature:' },
      { key: 'source', value: '' },
    ],
    body: '',
  },
  {
    kind: 'moc',
    label: 'Map of content',
    detail: 'adds (MOC) and a Notes heading',
    folder: 'maps/',
    titleSuffix: ' (MOC)',
    created: 'datetime',
    headers: [TITLE, CREATED, { key: 'filetags', value: ':moc:' }],
    body: '* Notes\n',
  },
  {
    kind: 'person',
    label: 'Person',
    detail: 'created date only',
    folder: 'people/',
    titleSuffix: '',
    created: 'date',
    headers: [TITLE, CREATED, { key: 'filetags', value: ':person:' }],
    body: '',
  },
];

const BY_KIND = new Map(TEMPLATES.map((t) => [t.kind, t]));

export function isTemplateKind(v: unknown): v is TemplateKind {
  return typeof v === 'string' && BY_KIND.has(v as TemplateKind);
}

export function templateOf(kind: TemplateKind): TemplateDef {
  const t = BY_KIND.get(kind);
  if (!t) throw new Error(`unknown template ${String(kind)}`);
  return t;
}

// ---------------------------------------------------------------------------
// Slug

/**
 * The combining marks `org-roam-node-slug` drops after decomposing the title
 * (its `slug-trim-chars`, U+0300 to U+0331 except a few). Others stay.
 */
const SLUG_TRIM_MARKS = new Set([
  0x300, 0x301, 0x302, 0x303, 0x304, 0x306, 0x307, 0x308, 0x309, 0x30a, 0x30b, 0x30c, 0x31b, 0x323,
  0x324, 0x325, 0x327, 0x32d, 0x32e, 0x330, 0x331,
]);

/**
 * Emacs' `[:alnum:]` for multibyte text (`alphanumericp` in character.c):
 * Unicode letters (L*), marks (Mn, Mc, Me), letter numbers (Nl) and decimal
 * digits (Nd). So non-Latin letters stay in the slug; symbols, emoji,
 * punctuation and other numbers (`²`, `½`) do not.
 */
const NOT_ALNUM = /[^\p{L}\p{M}\p{Nd}\p{Nl}]/gu;

/**
 * File name slug, as org-roam's `org-roam-node-slug`: decompose (NFD), drop
 * the listed combining marks, recompose (NFC), turn every character that is
 * not alphanumeric into `_`, collapse runs of `_`, trim one `_` at each end,
 * downcase. `Café: Notes & Ideas` gives `cafe_notes_ideas`.
 *
 * Emacs downcases character by character (no context rules such as Greek
 * final sigma), so this lowercases one code point at a time.
 */
export function slug(title: string): string {
  const stripped = [...title.normalize('NFD')]
    .filter((c) => !SLUG_TRIM_MARKS.has(c.codePointAt(0) ?? 0))
    .join('')
    .normalize('NFC');
  const s = stripped
    .replace(NOT_ALNUM, '_')
    .replace(/_+/gu, '_')
    .replace(/^_/u, '')
    .replace(/_$/u, '');
  return [...s].map((c) => c.toLowerCase()).join('');
}

// ---------------------------------------------------------------------------
// Timestamps

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** True when the fields name a real calendar date and time. */
export function isWallClock(t: WallClock): boolean {
  const ints = [t.year, t.month, t.day, t.hour, t.minute].every(Number.isInteger);
  if (!ints || t.year < 1000 || t.year > 9999) return false;
  if (t.month < 1 || t.month > 12 || t.hour < 0 || t.hour > 23 || t.minute < 0 || t.minute > 59)
    return false;
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day));
  return d.getUTCMonth() === t.month - 1 && d.getUTCDate() === t.day;
}

/** English three-letter weekday of a calendar date, whatever the device language. */
export function weekday(t: Pick<WallClock, 'year' | 'month' | 'day'>): string {
  return WEEKDAYS[new Date(Date.UTC(t.year, t.month - 1, t.day)).getUTCDay()] as string;
}

/** `[2026-12-13 Sun 10:00]`, or `[2026-12-13 Sun]` with `date`. */
export function inactiveTimestamp(t: WallClock, form: 'datetime' | 'date'): string {
  const date = `${t.year}-${pad2(t.month)}-${pad2(t.day)} ${weekday(t)}`;
  return form === 'date' ? `[${date}]` : `[${date} ${pad2(t.hour)}:${pad2(t.minute)}]`;
}

/** The local wall clock of a `Date` (in the zone of the device running this). */
export function wallClockOf(d: Date): WallClock {
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
  };
}

/** `2026-12-13T10:00`: how the client sends its wall clock. */
export function formatWallClock(t: WallClock): string {
  return `${t.year}-${pad2(t.month)}-${pad2(t.day)}T${pad2(t.hour)}:${pad2(t.minute)}`;
}

/** Reads `YYYY-MM-DDTHH:MM`; null when malformed or not a real date and time. */
export function parseWallClock(s: string): WallClock | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(s);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const t = { year, month, day, hour, minute };
  return isWallClock(t) ? t : null;
}

// ---------------------------------------------------------------------------
// Titles and rendering

/** Longest title accepted, in characters. */
export const TITLE_MAX = 200;
/** Longest file name the notes repository should hold, in UTF-8 bytes. */
const FILE_NAME_MAX_BYTES = 255;

/**
 * The typed title as it will be used: leading and trailing white space
 * removed (nothing else changes). Empty means Create stays disabled.
 */
export function cleanTitle(typed: string): string {
  return typed.trim();
}

/** Why a typed title cannot be created, or null when it can. */
export type TitleProblem = 'empty' | 'too-long' | 'line-break' | 'control' | 'no-slug';

export const TITLE_PROBLEMS: Readonly<Record<TitleProblem, string>> = {
  empty: 'Type a title.',
  'too-long': `The title is too long (at most ${TITLE_MAX} characters).`,
  'line-break': 'The title must be on one line.',
  control: 'The title cannot hold tabs or control characters.',
  'no-slug': 'The title needs a letter or digit to make a file name.',
};

/** The typed title split into the stored title and the text its slug comes from. */
export function templateTitle(kind: TemplateKind, typed: string): { title: string; base: string } {
  const t = templateOf(kind);
  let base = cleanTitle(typed);
  if (t.titleSuffix && base.endsWith(t.titleSuffix)) {
    base = base.slice(0, -t.titleSuffix.length).trimEnd();
  }
  return { title: base + t.titleSuffix, base };
}

export function titleProblem(kind: TemplateKind, typed: string): TitleProblem | null {
  if (/[\r\n\u{2028}\u{2029}]/u.test(typed)) return 'line-break';
  const clean = cleanTitle(typed);
  if (clean === '') return 'empty';
  // eslint-disable-next-line no-control-regex -- control characters never belong in a title
  if (/[\u0000-\u001f\u007f]/u.test(clean)) return 'control';
  if ([...clean].length > TITLE_MAX) return 'too-long';
  const { base } = templateTitle(kind, typed);
  const s = slug(base);
  if (s === '') return 'no-slug';
  if (utf8Length(`${s}.org`) > FILE_NAME_MAX_BYTES) return 'too-long';
  return null;
}

/** UTF-8 byte length (this package has no TextEncoder in its type environment). */
function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

export interface RenderInput {
  /** The title as typed (trimmed here; the MOC suffix is added here). */
  title: string;
  now: WallClock;
  /** The node ID: a lowercase UUID v4 (or a placeholder in a preview). */
  id: string;
}

export interface RenderedNote {
  kind: TemplateKind;
  /** Path relative to the notes root, e.g. `permanent/sample_idea.org`. */
  path: string;
  /** The stored `#+title`. */
  title: string;
  /** The whole file text. */
  text: string;
  /** UTF-16 offset of the cursor once the note opens in Edit: the end of the body. */
  cursor: number;
}

/** The ID drawer as org-roam writes it: `:ID:` padded to ten characters, then a space. */
export function idDrawer(id: string): string {
  return `:PROPERTIES:\n${':ID:'.padEnd(10)} ${id}\n:END:\n`;
}

/**
 * Renders a template: the file path and its full text. Throws when the title
 * cannot be created (see {@link titleProblem}) or the time is not real.
 */
export function renderTemplate(kind: TemplateKind, input: RenderInput): RenderedNote {
  const t = templateOf(kind);
  const problem = titleProblem(kind, input.title);
  if (problem) throw new Error(`invalid title: ${problem}`);
  if (!isWallClock(input.now)) throw new Error('invalid time');
  const { title, base } = templateTitle(kind, input.title);
  const created = inactiveTimestamp(input.now, t.created);
  const lines = t.headers.map((h) => {
    const v = typeof h.value === 'string' ? h.value : h.value.slot === 'title' ? title : created;
    return v === '' ? `#+${h.key}:` : `#+${h.key}: ${v}`;
  });
  const text = `${idDrawer(input.id)}${lines.join('\n')}\n\n${t.body}`;
  return { kind, path: `${t.folder}${slug(base)}.org`, title, text, cursor: text.length };
}
