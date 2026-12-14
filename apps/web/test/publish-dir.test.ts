/** Fault-injection tests for the screenshot publish step (scripts/publish-dir.ts). */
import { describe, expect, it } from 'vitest';
import { publishDir, type DirOps } from '../scripts/publish-dir.ts';

/** An in-memory set of directories (path -> contents) with injectable rename faults. */
function fakeFs(
  initial: Record<string, string>,
  failRename: (from: string, to: string) => boolean,
) {
  const dirs = new Map(Object.entries(initial));
  const ops: DirOps = {
    exists: (p) => dirs.has(p),
    rename: (from, to) => {
      if (failRename(from, to)) throw new Error(`rename ${from} -> ${to} refused`);
      const contents = dirs.get(from);
      if (contents === undefined || dirs.has(to)) throw new Error(`bad rename ${from} -> ${to}`);
      dirs.delete(from);
      dirs.set(to, contents);
    },
    remove: (p) => {
      dirs.delete(p);
    },
  };
  return { dirs, ops };
}

describe('publishDir', () => {
  it('puts the new set in place and only then deletes the backup', () => {
    const { dirs, ops } = fakeFs({ out: 'old', staging: 'new' }, () => false);
    publishDir('staging', 'out', 'backup', ops);
    expect(Object.fromEntries(dirs)).toEqual({ out: 'new' });
  });

  it('publishes when there is no previous set', () => {
    const { dirs, ops } = fakeFs({ staging: 'new' }, () => false);
    publishDir('staging', 'out', 'backup', ops);
    expect(Object.fromEntries(dirs)).toEqual({ out: 'new' });
  });

  it('restores the previous set when the staging rename fails', () => {
    const { dirs, ops } = fakeFs({ out: 'old', staging: 'new' }, (from) => from === 'staging');
    expect(() => publishDir('staging', 'out', 'backup', ops)).toThrow(/staging -> out refused/);
    expect(dirs.get('out')).toBe('old');
    expect(dirs.has('backup')).toBe(false);
  });

  it('keeps the backup and names it when the rollback fails too', () => {
    const { dirs, ops } = fakeFs(
      { out: 'old', staging: 'new' },
      (from) => from === 'staging' || from === 'backup',
    );
    expect(() => publishDir('staging', 'out', 'backup', ops)).toThrow(
      /restoring the previous set failed.*kept at backup/,
    );
    expect(dirs.get('backup')).toBe('old');
    expect(dirs.has('out')).toBe(false);
  });

  it('refuses to overwrite an existing backup', () => {
    const { dirs, ops } = fakeFs({ out: 'old', staging: 'new', backup: 'older' }, () => false);
    expect(() => publishDir('staging', 'out', 'backup', ops)).toThrow(/already exists/);
    expect(Object.fromEntries(dirs)).toEqual({ out: 'old', staging: 'new', backup: 'older' });
  });
});
