/**
 * Commit messages (`sync-and-conflict` "Commit identity and message"; design D5):
 * subject `#pocket: <VERB> <file name[, file name]> - <YYYY-MM-DD HH:MM AM/PM>`
 * in server time, optional trailers in the body. The verb is `CREATE` when the
 * commit adds a file its parent does not have (Q113), else `UPDATE`; the
 * caller decides it from the parent tree (NotesRepo.verbFor).
 */
export const COMMIT_TAG = 'pocket';
export const COMMIT_PREFIX = `#${COMMIT_TAG}: `;

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD HH:MM AM/PM` in the process time zone (TZ). */
export function formatCommitTime(d: Date): string {
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(h12)}:${pad(
    d.getMinutes(),
  )} ${h < 12 ? 'AM' : 'PM'}`;
}

/** `CREATE` for a commit that adds a file (Q113), `UPDATE` for one that only edits, `DELETE` for one that removes a note. */
export type CommitVerb = 'CREATE' | 'UPDATE' | 'DELETE' | 'MOVE';

export interface CommitTrailers {
  /** Device label, e.g. iPhone, iPad or Browser. */
  device?: string | undefined;
  /** Offline-queue entry id, for idempotent replay. */
  queueId?: string | undefined;
  /** What the commit does, when Pocket must recognise it later (`link`: an undoable link to a MOC). */
  action?: 'link' | 'undo-link' | undefined;
  /** A link's two files (the note, then the MOC), so its Undo can check both. */
  linkPaths?: readonly [string, string] | undefined;
}

/** Characters that end or break a line somewhere: C0 and C1 controls, DEL, U+2028 and U+2029. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const LINE_BREAKING = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;

/** A trailer value on one line, without control characters. */
function trailerValue(v: string): string {
  return (
    v
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/gu, ' ')
      .trim()
      .slice(0, 200)
  );
}

export function commitMessage(
  files: readonly string[],
  when: Date,
  trailers: CommitTrailers = {},
  verb: CommitVerb = 'UPDATE',
): string {
  const names = files.map((f) => f.slice(f.lastIndexOf('/') + 1)).join(', ');
  const subject = `${COMMIT_PREFIX}${verb} ${names} - ${formatCommitTime(when)}`;
  const body: string[] = [];
  if (trailers.queueId) body.push(`Pocket-Queue-Id: ${trailerValue(trailers.queueId)}`);
  if (trailers.device) body.push(`Pocket-Device: ${trailerValue(trailers.device)}`);
  if (trailers.action) body.push(`Pocket-Action: ${trailers.action}`);
  // Paths are written whole or not at all (never cut or changed): a link
  // without them cannot be undone, which is the safe side.
  const paths = trailers.linkPaths;
  if (paths && !paths.some((p) => LINE_BREAKING.test(p) || p.trim() !== p)) {
    body.push(`Pocket-Link-Note: ${paths[0]}`, `Pocket-Link-Moc: ${paths[1]}`);
  }
  return body.length ? `${subject}\n\n${body.join('\n')}\n` : `${subject}\n`;
}

/**
 * The trailers of a commit message, parsed strictly: the last paragraph
 * only (lines split on LF alone), every line `Key: value`, else none at
 * all. A key may repeat; the caller decides what it accepts.
 */
export function finalTrailers(message: string): Map<string, string[]> | null {
  const paras = message.replace(/\n+$/u, '').split('\n\n');
  if (paras.length < 2) return null;
  const out = new Map<string, string[]>();
  for (const line of (paras.at(-1) as string).split('\n')) {
    const m = /^([A-Za-z0-9-]+): (.*)$/u.exec(line);
    if (!m) return null;
    out.set(m[1] as string, [...(out.get(m[1] as string) ?? []), m[2] as string]);
  }
  return out;
}

/**
 * The tag of a commit subject (`#desktop: ...` gives `desktop`), or null when
 * the subject carries none. Used to label the other side of a conflict.
 */
export function commitTag(subject: string): string | null {
  const m = /^#([A-Za-z0-9_-]+):/.exec(subject);
  return m?.[1] ?? null;
}
