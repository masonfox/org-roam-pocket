import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConformanceError, isImageArg, main } from './run';

describe('isImageArg', () => {
  it('accepts docker image references, leaving their grammar to Docker', () => {
    for (const ref of [
      'org-roam-pocket-oracle:local',
      'debian',
      'library/debian:bookworm-slim',
      'registry.example.com:5000/team/image:v1.2',
      `debian@sha256:${'0'.repeat(64)}`,
      '[::1]:5000/sample:tag',
      'Upper/Case',
      'image:',
    ])
      expect(isImageArg(ref), ref).toBe(true);
  });

  it('rejects empty, option-shaped, whitespace and control-character input', () => {
    for (const ref of [
      '--privileged',
      '-v',
      '',
      'a b',
      'image\nx',
      'image\tx',
      'image\u0000x',
      'x\u007f',
    ])
      expect(isImageArg(ref), ref).toBe(false);
  });

  it('fails a rejected --image with fixed text that does not echo the value', () => {
    // A valid notes directory, so the run gets past notes-dir validation.
    const notesDir = mkdtempSync(join(tmpdir(), 'conformance-image-'));
    try {
      for (const image of ['--synthetic-secret', 'synthetic secret']) {
        let err: unknown;
        try {
          main([`--notes-dir=${notesDir}`, `--image=${image}`]);
        } catch (e) {
          err = e;
        }
        expect(err).toBeInstanceOf(ConformanceError);
        expect((err as Error).message).toBe(
          '--image must be non-empty, not start with "-", and hold no whitespace or control characters',
        );
      }
    } finally {
      rmSync(notesDir, { recursive: true, force: true });
    }
  });
});
