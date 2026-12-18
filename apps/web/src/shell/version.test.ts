/** pocket-real-version, task 2.3: More > About's Version text. */
import { describe, expect, it } from 'vitest';
import { BUILD_VERSION, versionLabel } from './version';

describe('versionLabel (pocket-real-version)', () => {
  it('puts the short commit after the version', () => {
    expect(versionLabel('0.1.3', 'abc1234')).toBe('0.1.3 (abc1234)');
  });

  it('shows dev for a build with no known commit', () => {
    expect(versionLabel('0.1.3', 'dev')).toBe('0.1.3 (dev)');
  });

  it('labels this build from the stamped constants', () => {
    expect(BUILD_VERSION).toBe(`${__APP_VERSION__} (${__APP_COMMIT__})`);
  });
});
