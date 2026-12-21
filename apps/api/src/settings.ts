/**
 * App settings kept on the server (app-shell spec, "Sidebar title setting"):
 * a small JSON file under DATA_DIR, shared by every device that opens the app.
 * It is app configuration, not a note: it lives beside the cache and the
 * conflicts, never in the notes clone or the notes git repository.
 *
 * Writes are atomic (a temp file in the same directory, then a rename), so a
 * crash leaves the old file or the new one, never half of one.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The longest sidebar title kept, in characters. Mirrors the web app's rule. */
export const SIDEBAR_TITLE_MAX = 40;

export interface Settings {
  /** The sidebar's title, or null for the default ("Notes", which the app owns). */
  sidebarTitle: string | null;
}

/**
 * What a submitted title is kept as: trimmed, cut at SIDEBAR_TITLE_MAX whole
 * characters, and null when nothing is left (null, empty or only spaces mean
 * the default). Anything but a string or null is not a title: it throws.
 */
export function normalizeSidebarTitle(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== 'string') throw new TypeError('sidebarTitle must be a string or null');
  const kept = Array.from(raw.trim()).slice(0, SIDEBAR_TITLE_MAX).join('').trim();
  return kept === '' ? null : kept;
}

/** Where settings live; null keeps them in memory only (tests, review mode). */
export class SettingsStore {
  private current: Settings = { sidebarTitle: null };
  /** Writes run one at a time, in the order they were asked. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string | null = null) {
    if (file !== null) this.current = SettingsStore.load(file);
  }

  /** The file's settings; a missing, unreadable or malformed file is the defaults. */
  private static load(file: string): Settings {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      const title =
        parsed !== null && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>).sidebarTitle
          : null;
      return { sidebarTitle: typeof title === 'string' ? normalizeSidebarTitle(title) : null };
    } catch {
      return { sidebarTitle: null };
    }
  }

  get(): Settings {
    return { ...this.current };
  }

  /** Applies a change and persists it; resolves with the settings now in effect. */
  update(change: Partial<Settings>): Promise<Settings> {
    const run = async (): Promise<Settings> => {
      const next: Settings = { ...this.current };
      if ('sidebarTitle' in change) next.sidebarTitle = normalizeSidebarTitle(change.sidebarTitle);
      if (this.file !== null) {
        // A fresh unguessable name, created exclusively (`wx` fails on anything already there,
        // a planted symlink included), so the write can never follow a link out of DATA_DIR.
        const tmp = join(dirname(this.file), `.settings.${randomUUID()}.tmp`);
        try {
          mkdirSync(dirname(this.file), { recursive: true });
          writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
          renameSync(tmp, this.file);
        } catch (err) {
          rmSync(tmp, { force: true });
          throw err;
        }
      }
      this.current = next;
      return { ...next };
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
