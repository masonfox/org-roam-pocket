/**
 * The entry chunk's budget (bundle-size.spec.ts). The limit and baseline live here; each
 * feature's allowance is its own file in bundle-allowances/, `<feature>.json`:
 *
 *   { "bytes": 400, "why": ["What the bytes are for, and the measurement behind them."] }
 *
 * Add a file for a new feature, or edit only your feature's file. There is deliberately no
 * index or total to update, so two changes never edit the same lines.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENTRY_BASELINE_GZ = 174_498;
/** What the entry may grow past the baseline and the allowances: strictly under this. */
export const ENTRY_LIMIT_GZ = 2_000;
export const ALLOWANCES_DIR = fileURLToPath(new URL('bundle-allowances', import.meta.url));

/** Sum of the allowance files. Anything else in the directory, or a malformed file, throws. */
export function totalAllowance(dir: string = ALLOWANCES_DIR): number {
  let total = 0;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) throw new Error(`${name}: only <feature>.json belongs here`);
    const file = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
    const { bytes, why, ...rest } = file;
    const unknown = Object.keys(rest);
    if (unknown.length > 0) throw new Error(`${name}: unknown keys ${unknown.join(', ')}`);
    if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0) {
      throw new Error(`${name}: "bytes" must be a positive integer`);
    }
    if (!Array.isArray(why) || !why.join('').trim()) {
      throw new Error(`${name}: "why" must say what the bytes are for`);
    }
    total += bytes;
  }
  return total;
}

/** How far a gzipped entry chunk of `size` bytes is past the baseline and the allowances. */
export function entryOverrun(size: number, dir: string = ALLOWANCES_DIR): number {
  return size - ENTRY_BASELINE_GZ - totalAllowance(dir);
}

/** The bundle-size spec's check: throws once the entry chunk is over its budget. */
export function assertEntryWithinBudget(size: number, dir: string = ALLOWANCES_DIR): void {
  const overrun = entryOverrun(size, dir);
  if (!(overrun < ENTRY_LIMIT_GZ)) {
    throw new Error(
      `entry chunk is ${size} B gz: ${overrun} B past the baseline and allowances, ` +
        `limit is under ${ENTRY_LIMIT_GZ} B`,
    );
  }
}
