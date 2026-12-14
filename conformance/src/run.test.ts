import { describe, expect, it } from 'vitest';
import { isImageRef } from './run';

describe('isImageRef', () => {
  it('accepts docker image references', () => {
    for (const ref of [
      'org-roam-pocket-oracle:local',
      'debian',
      'library/debian:bookworm-slim',
      'registry.example.com:5000/team/image:v1.2',
      `debian@sha256:${'0'.repeat(64)}`,
    ])
      expect(isImageRef(ref), ref).toBe(true);
  });

  it('rejects option-shaped and malformed input', () => {
    for (const ref of ['--privileged', '-v', '', 'Upper/Case', 'image:', 'a b', 'image\nx'])
      expect(isImageRef(ref), ref).toBe(false);
  });
});
