import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from '../src/index';

describe('@org-roam-pocket/org', () => {
  it('loads', () => {
    expect(PACKAGE_NAME).toBe('@org-roam-pocket/org');
  });
});
