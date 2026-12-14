/**
 * Publishes a staged directory over a target directory with a rollback: the
 * current target moves aside to `backup`, `staging` is renamed into place, and
 * the backup is deleted only after the new set is in place. If that rename
 * fails the backup is renamed back; if the rollback fails too, the backup is
 * kept and the thrown error names its path, since it is the only copy left of
 * the previous set.
 */
import { existsSync, renameSync, rmSync } from 'node:fs';

/** The filesystem operations publishDir uses; injectable for fault tests. */
export interface DirOps {
  exists(path: string): boolean;
  rename(from: string, to: string): void;
  remove(path: string): void;
}

export const fsDirOps: DirOps = {
  exists: (path) => existsSync(path),
  rename: (from, to) => renameSync(from, to),
  remove: (path) => rmSync(path, { recursive: true, force: true }),
};

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function publishDir(
  staging: string,
  target: string,
  backup: string,
  ops: DirOps = fsDirOps,
): void {
  if (ops.exists(backup)) {
    throw new Error(`a backup already exists at ${backup}: move it away before publishing`);
  }
  const hadTarget = ops.exists(target);
  if (hadTarget) ops.rename(target, backup);
  try {
    ops.rename(staging, target);
  } catch (err) {
    if (!hadTarget) throw err;
    try {
      ops.rename(backup, target);
    } catch (rollbackErr) {
      throw new Error(
        `publishing ${staging} to ${target} failed (${message(err)}) and restoring the previous set failed (${message(rollbackErr)}); the previous set is kept at ${backup}`,
        { cause: rollbackErr },
      );
    }
    throw err;
  }
  ops.remove(backup);
}
