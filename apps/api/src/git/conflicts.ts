/**
 * Conflict capture (task 2.4; `sync-and-conflict` "Conflict view" > "Both
 * versions kept"; `deployment` "Data volume").
 *
 * Each conflict is a directory `<conflictsDir>/<id>/` holding the texts
 * `base` (absent when the file was new), `mine`, `theirs` (absent when the
 * remote deleted the file) and `meta.json`. The directory lives in the data
 * volume (default `/data/conflicts`), outside the clone, so nothing in it can
 * be committed. Directories are 700 and files 600.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConflictInput, ConflictSink } from './repo';

export interface ConflictMeta {
  id: string;
  path: string;
  createdAt: string;
  baseRev: string | null;
  theirsRev: string;
  theirsSubject: string;
  theirsTime: string;
  device?: string;
  /** The records this one replaces (round 2, MB), newest first. */
  replaces?: string[];
  hasBase: boolean;
  hasTheirs: boolean;
}

export interface StoredConflict extends ConflictMeta {
  base: string | null;
  mine: string;
  theirs: string | null;
}

const ID_RE = /^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$/;

export class FileConflictStore implements ConflictSink {
  constructor(
    readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private newId(): string {
    const stamp = this.now()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d+Z$/, 'Z');
    return `${stamp}-${randomBytes(4).toString('hex')}`;
  }

  async capture(input: ConflictInput): Promise<string> {
    // A rebuild interrupted after its capture runs again at startup: the same
    // divergence is the same conflict, never a second record (round 1, JI).
    for (const open of await this.list()) {
      const c = await this.get(open);
      if (c && sameCapture(c, input)) return c.id;
    }
    const id = this.newId();
    const dir = join(this.dir, id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const write = (name: string, text: string) =>
      writeFile(join(dir, name), text, { encoding: 'utf8', mode: 0o600 });
    if (input.base !== null) await write('base', input.base);
    await write('mine', input.mine);
    if (input.theirs !== null) await write('theirs', input.theirs);
    const meta: ConflictMeta = {
      id,
      path: input.path,
      createdAt: this.now().toISOString(),
      baseRev: input.baseRev,
      theirsRev: input.theirsRev,
      theirsSubject: input.theirsSubject,
      theirsTime: input.theirsTime,
      ...(input.device ? { device: input.device } : {}),
      ...(input.replaces?.length ? { replaces: input.replaces } : {}),
      hasBase: input.base !== null,
      hasTheirs: input.theirs !== null,
    };
    // meta.json last: a directory without it is an incomplete capture.
    await write('meta.json', `${JSON.stringify(meta, null, 2)}\n`);
    return id;
  }

  /** Ids of complete captures, oldest first. */
  async list(): Promise<string[]> {
    if (!existsSync(this.dir)) return [];
    const names = await readdir(this.dir);
    return names.filter((n) => ID_RE.test(n) && existsSync(join(this.dir, n, 'meta.json'))).sort();
  }

  async get(id: string): Promise<StoredConflict | null> {
    if (!ID_RE.test(id)) return null;
    const dir = join(this.dir, id);
    if (!existsSync(join(dir, 'meta.json'))) return null;
    const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8')) as ConflictMeta;
    const read = (name: string) => readFile(join(dir, name), 'utf8');
    return {
      ...meta,
      base: meta.hasBase ? await read('base') : null,
      mine: await read('mine'),
      theirs: meta.hasTheirs ? await read('theirs') : null,
    };
  }

  /** Deletes a capture once the user has resolved it (batch 10). */
  async remove(id: string): Promise<void> {
    if (!ID_RE.test(id)) return;
    await rm(join(this.dir, id), { recursive: true, force: true });
  }
}

/** True when `c` holds exactly the versions `input` would capture. */
export function sameCapture(c: StoredConflict, input: ConflictInput): boolean {
  return (
    c.path === input.path &&
    c.base === input.base &&
    c.mine === input.mine &&
    c.theirs === input.theirs &&
    c.baseRev === input.baseRev &&
    c.theirsRev === input.theirsRev
  );
}
