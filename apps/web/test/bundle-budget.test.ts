import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ALLOWANCES_DIR,
  ENTRY_BASELINE_GZ,
  ENTRY_LIMIT_GZ,
  assertEntryWithinBudget,
  totalAllowance,
} from '../e2e/bundle-budget';

/** The largest entry chunk the committed allowances let through. */
const largest = ENTRY_BASELINE_GZ + totalAllowance() + ENTRY_LIMIT_GZ - 1;

describe('entry chunk budget', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'allowances-'));
    cpSync(ALLOWANCES_DIR, dir, { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const add = (name: string, value: unknown): void =>
    writeFileSync(join(dir, name), JSON.stringify(value));

  it('keeps the baseline and limit where they are', () => {
    expect([ENTRY_BASELINE_GZ, ENTRY_LIMIT_GZ]).toEqual([174_498, 2_000]);
  });

  it('passes at the limit and fails one byte past it', () => {
    expect(() => assertEntryWithinBudget(largest)).not.toThrow();
    expect(() => assertEntryWithinBudget(largest + 1)).toThrow(/limit is under 2000 B/);
  });

  it('counts a new feature file, and only its bytes', () => {
    add('new-feature.json', { bytes: 100, why: ['A new feature.'] });
    expect(() => assertEntryWithinBudget(largest + 100, dir)).not.toThrow();
    expect(() => assertEntryWithinBudget(largest + 101, dir)).toThrow();
  });

  it.each([
    ['notes.txt', { bytes: 1, why: ['x'] }, /only <feature>\.json/],
    ['a.json', { bytes: -1, why: ['x'] }, /positive integer/],
    ['a.json', { bytes: 0, why: ['x'] }, /positive integer/],
    ['a.json', { bytes: '100', why: ['x'] }, /positive integer/],
    ['a.json', { bytes: 1.5, why: ['x'] }, /positive integer/],
    ['a.json', { bytes: 100, why: [] }, /what the bytes are for/],
    ['a.json', { bytes: 100, why: ['x'], byte: 1 }, /unknown keys byte/],
  ])('rejects a bad entry %s %o', (name, value, message) => {
    add(name, value);
    expect(() => totalAllowance(dir)).toThrow(message);
  });
});
