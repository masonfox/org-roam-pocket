/**
 * Pure text helpers for the conflict view (batch 10, task 10.2): side labels
 * from the commit message tag (sync-and-conflict "Side labels come from the
 * commit"), a line diff of the two versions, the "Changed section" hunks and
 * the "Merge by hand" text with marker lines. Lines keep their own line
 * break (`\r\n`, `\n`, or none at the end), so no helper changes a byte it
 * was not asked to change.
 */

/** The tag between `#` and `:` at the start of a commit subject, or null. */
export function subjectTag(subject: string): string | null {
  const m = /^#([A-Za-z0-9][A-Za-z0-9._-]*):/.exec(subject);
  return m?.[1] ?? null;
}

/**
 * The other side's name: `#desktop:` → "Emacs · desktop", any other tag →
 * "Emacs · <tag>", no tag → "Elsewhere". Never a hardcoded machine name.
 * The app's own tag (`#pocket:`, another device of this app) is "Pocket"
 * (open item: the spec names only Emacs tags).
 */
export function otherSideLabel(subject: string): string {
  const tag = subjectTag(subject);
  if (tag === null) return 'Elsewhere';
  if (tag === 'pocket') return 'Pocket';
  return `Emacs · ${tag}`;
}

/** The user's side: "Your edit · iPhone" (iPhone, iPad or Browser, from the browser). */
export function yourSideLabel(device: string): string {
  return `Your edit · ${device}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "pushed 9:41" in the device's local time (24-hour, no leading zero on the
 * hour), with the date in front when it was not today: "pushed Dec 14, 9:41".
 * Empty when the time cannot be read.
 */
export function pushedLabel(iso: string, now: Date): string {
  return timeLabel('pushed', new Date(iso), now);
}

/**
 * "saved 9:39": when this device last saved its draft (epoch ms), in the
 * same form as {@link pushedLabel}, for the header of "Your edit" (C36).
 */
export function savedLabel(at: number, now: Date): string {
  return timeLabel('saved', new Date(at), now);
}

function timeLabel(verb: string, t: Date, now: Date): string {
  if (Number.isNaN(t.getTime())) return '';
  const time = `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  const sameDay =
    t.getFullYear() === now.getFullYear() &&
    t.getMonth() === now.getMonth() &&
    t.getDate() === now.getDate();
  return sameDay ? `${verb} ${time}` : `${verb} ${MONTHS[t.getMonth()]} ${t.getDate()}, ${time}`;
}

/** One line of a side, and whether it differs from the other side (C36's "+" gutter). */
export interface SideLine {
  text: string;
  changed: boolean;
}

/**
 * Both whole files, each line marked when it is not in the other side's
 * version at that place (the same line diff as {@link changedSections}).
 */
export function markedSides(
  mine: string,
  theirs: string,
): { mine: SideLine[]; theirs: SideLine[] } {
  const out = { mine: [] as SideLine[], theirs: [] as SideLine[] };
  for (const s of diffLines(mine, theirs)) {
    if (s.kind === 'same') {
      for (const text of s.lines) {
        out.mine.push({ text, changed: false });
        out.theirs.push({ text, changed: false });
      }
    } else {
      for (const text of s.mine) out.mine.push({ text, changed: true });
      for (const text of s.theirs) out.theirs.push({ text, changed: true });
    }
  }
  return out;
}

/** The lines of `text`, each with its own line break (the last may have none). */
export function linesOf(text: string): string[] {
  if (text === '') return [];
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      out.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

/** A run of lines both sides share, or a place where they differ. */
export type Segment =
  { kind: 'same'; lines: string[] } | { kind: 'changed'; mine: string[]; theirs: string[] };

/**
 * The most cells the line diff's table may have (round 1, JK): about 16 MB
 * and a few million comparisons, comfortable on a phone. Above it the middle
 * between the shared start and end is one changed block.
 */
export const MAX_DIFF_CELLS = 4_000_000;

/**
 * A line diff of `mine` against `theirs` (longest common subsequence, after
 * trimming the shared start and end). Joining every segment's lines (mine
 * side) gives `mine` back byte for byte; the theirs side gives `theirs`.
 * When the middle's table would pass `maxCells`, the middle is one changed
 * block instead (still exact on both sides).
 */
export function diffLines(mine: string, theirs: string, maxCells = MAX_DIFF_CELLS): Segment[] {
  const a = linesOf(mine);
  const b = linesOf(theirs);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let post = 0;
  while (
    post < a.length - pre &&
    post < b.length - pre &&
    a[a.length - 1 - post] === b[b.length - 1 - post]
  ) {
    post++;
  }
  const am = a.slice(pre, a.length - post);
  const bm = b.slice(pre, b.length - post);
  // LCS table over the middle only.
  const n = am.length;
  const m = bm.length;
  if ((n + 1) * (m + 1) > maxCells) {
    const segs: Segment[] = [];
    if (pre > 0) segs.push({ kind: 'same', lines: a.slice(0, pre) });
    segs.push({ kind: 'changed', mine: am, theirs: bm });
    if (post > 0) segs.push({ kind: 'same', lines: a.slice(a.length - post) });
    return segs;
  }
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  const at = (i: number, j: number) => dp[i * w + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = am[i] === bm[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const segs: Segment[] = [];
  const same = (line: string) => {
    const last = segs.at(-1);
    if (last?.kind === 'same') last.lines.push(line);
    else segs.push({ kind: 'same', lines: [line] });
  };
  const changed = (side: 'mine' | 'theirs', line: string) => {
    let last = segs.at(-1);
    if (last?.kind !== 'changed') {
      last = { kind: 'changed', mine: [], theirs: [] };
      segs.push(last);
    }
    last[side].push(line);
  };
  for (const line of a.slice(0, pre)) same(line);
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const x = am[i];
    const y = bm[j];
    if (x !== undefined && y !== undefined && x === y) {
      same(x);
      i++;
      j++;
    } else if (x !== undefined && (y === undefined || at(i + 1, j) >= at(i, j + 1))) {
      changed('mine', x);
      i++;
    } else if (y !== undefined) {
      changed('theirs', y);
      j++;
    }
  }
  for (const line of a.slice(a.length - post)) same(line);
  return segs;
}

/** "Changed section" mode: each changed place with up to `context` shared lines around it. */
export interface Hunk {
  before: string[];
  mine: string[];
  theirs: string[];
  after: string[];
}

export function changedSections(mine: string, theirs: string, context = 2): Hunk[] {
  const segs = diffLines(mine, theirs);
  const hunks: Hunk[] = [];
  segs.forEach((s, k) => {
    if (s.kind !== 'changed') return;
    const prev = segs[k - 1];
    const next = segs[k + 1];
    hunks.push({
      before: prev?.kind === 'same' ? prev.lines.slice(-context) : [],
      mine: s.mine,
      theirs: s.theirs,
      after: next?.kind === 'same' ? next.lines.slice(0, context) : [],
    });
  });
  return hunks;
}

/** The file's line break: CRLF when its first line ends so, else LF. */
export function lineBreakOf(text: string): string {
  const i = text.indexOf('\n');
  return i > 0 && text[i - 1] === '\r' ? '\r\n' : '\n';
}

/** A marker line: `<<<<<<<`, `=======` or `>>>>>>>` at the start, then a space, tab, CR or the end. */
export const MARKER_LINE = /^(?:<{7}|={7}|>{7})(?:[ \t\r]|$)/m;

export function hasMarkers(text: string): boolean {
  return MARKER_LINE.test(text);
}

/**
 * "Merge by hand": `mine` with every changed place wrapped in marker lines,
 * the user's lines first:
 *
 *     <<<<<<< Your edit · iPhone
 *     (my lines)
 *     =======
 *     (their lines)
 *     >>>>>>> Emacs · desktop
 *
 * Marker lines use the file's line break. A side whose last line has no line
 * break (the end of a file without a final newline) gets one before the next
 * marker line (open item: removing the markers by hand keeps it).
 */
export function markerText(
  mine: string,
  theirs: string,
  mineLabel: string,
  theirsLabel: string,
): string {
  const eol = lineBreakOf(mine || theirs);
  const block = (lines: string[]) => {
    const text = lines.join('');
    return text === '' || text.endsWith('\n') ? text : `${text}${eol}`;
  };
  return diffLines(mine, theirs)
    .map((s) =>
      s.kind === 'same'
        ? s.lines.join('')
        : `<<<<<<< ${mineLabel}${eol}${block(s.mine)}=======${eol}${block(s.theirs)}>>>>>>> ${theirsLabel}${eol}`,
    )
    .join('');
}
