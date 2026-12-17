/**
 * Commit messages (`sync-and-conflict` "Commit identity and message"; design D5):
 * subject `#pocket: UPDATE <file name[, file name]> - <YYYY-MM-DD HH:MM AM/PM>`
 * in server time, optional trailers in the body.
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

export interface CommitTrailers {
  /** Device label, e.g. iPhone, iPad or Browser. */
  device?: string | undefined;
  /** Offline-queue entry id, for idempotent replay. */
  queueId?: string | undefined;
  /** What the commit does, when Pocket must recognise it later (`link`: an undoable link to a MOC). */
  action?: 'link' | 'undo-link' | undefined;
}

/** A trailer value on one line, without control characters. */
function trailerValue(v: string): string {
  return (
    v
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .trim()
      .slice(0, 200)
  );
}

export function commitMessage(
  files: readonly string[],
  when: Date,
  trailers: CommitTrailers = {},
): string {
  const names = files.map((f) => f.slice(f.lastIndexOf('/') + 1)).join(', ');
  const subject = `${COMMIT_PREFIX}UPDATE ${names} - ${formatCommitTime(when)}`;
  const body: string[] = [];
  if (trailers.queueId) body.push(`Pocket-Queue-Id: ${trailerValue(trailers.queueId)}`);
  if (trailers.device) body.push(`Pocket-Device: ${trailerValue(trailers.device)}`);
  if (trailers.action) body.push(`Pocket-Action: ${trailers.action}`);
  return body.length ? `${subject}\n\n${body.join('\n')}\n` : `${subject}\n`;
}

/**
 * The tag of a commit subject (`#desktop: ...` gives `desktop`), or null when
 * the subject carries none. Used to label the other side of a conflict.
 */
export function commitTag(subject: string): string | null {
  const m = /^#([A-Za-z0-9_-]+):/.exec(subject);
  return m?.[1] ?? null;
}
