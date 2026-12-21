/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SIDEBAR_TITLE,
  SIDEBAR_TITLE_KEY,
  SIDEBAR_TITLE_MAX,
  normalizeSidebarTitle,
  readSidebarTitle,
  refreshSidebarTitle,
  saveSidebarTitle,
  writeSidebarTitle,
} from './sidebar-title';

afterEach(() => window.localStorage.clear());

describe('normalizeSidebarTitle', () => {
  it('trims, and gives the default for nothing or only spaces', () => {
    expect(normalizeSidebarTitle('  Field Notes ')).toBe('Field Notes');
    expect(normalizeSidebarTitle('')).toBe(DEFAULT_SIDEBAR_TITLE);
    expect(normalizeSidebarTitle(' \t\n ')).toBe(DEFAULT_SIDEBAR_TITLE);
  });

  it('keeps at most 40 whole characters (never half an emoji), then trims again', () => {
    expect(SIDEBAR_TITLE_MAX).toBe(40);
    expect(normalizeSidebarTitle('a'.repeat(41))).toBe('a'.repeat(40));
    // Padding spaces never eat into the 40-character budget.
    expect(normalizeSidebarTitle(`   ${'a'.repeat(45)}`)).toBe('a'.repeat(40));
    expect(normalizeSidebarTitle('😀'.repeat(41))).toBe('😀'.repeat(40));
    expect(normalizeSidebarTitle(`${'a'.repeat(39)}  b`)).toBe('a'.repeat(39));
  });

  it('leaves markup alone (it is rendered as text)', () => {
    expect(normalizeSidebarTitle('<b>x</b>')).toBe('<b>x</b>');
  });
});

describe('the saved title', () => {
  it('is Notes when unset, and reads what was saved', () => {
    expect(readSidebarTitle()).toBe('Notes');
    expect(writeSidebarTitle(' Mine ')).toBe('Mine');
    expect(window.localStorage.getItem(SIDEBAR_TITLE_KEY)).toBe('Mine');
    expect(readSidebarTitle()).toBe('Mine');
  });

  it('removes the key when blank or the default is saved', () => {
    writeSidebarTitle('Mine');
    expect(writeSidebarTitle('   ')).toBe('Notes');
    expect(window.localStorage.getItem(SIDEBAR_TITLE_KEY)).toBeNull();
    writeSidebarTitle('Mine');
    writeSidebarTitle('Notes');
    expect(window.localStorage.getItem(SIDEBAR_TITLE_KEY)).toBeNull();
  });

  it('reads a hand-edited blank or over-long value safely, and a throwing storage as the default', () => {
    window.localStorage.setItem(SIDEBAR_TITLE_KEY, '   ');
    expect(readSidebarTitle()).toBe('Notes');
    window.localStorage.setItem(SIDEBAR_TITLE_KEY, 'z'.repeat(100));
    expect(readSidebarTitle()).toBe('z'.repeat(40));
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(readSidebarTitle(broken)).toBe('Notes');
    expect(writeSidebarTitle('Kept for now', broken)).toBe('Kept for now');
  });
});

describe('shared with the server', () => {
  const settingsApi = (sidebarTitle: string | null) => ({
    getSettings: () => Promise.resolve({ sidebarTitle }),
  });

  it('the server wins on refresh: its title replaces the device copy, and null clears it', async () => {
    writeSidebarTitle('Old copy');
    await refreshSidebarTitle(settingsApi('From server'));
    expect(readSidebarTitle()).toBe('From server');
    await refreshSidebarTitle(settingsApi(null));
    expect(readSidebarTitle()).toBe('Notes');
    expect(window.localStorage.getItem(SIDEBAR_TITLE_KEY)).toBeNull();
  });

  it('an unreachable server leaves the device copy (the first paint and offline show it)', async () => {
    writeSidebarTitle('Cached');
    await refreshSidebarTitle({ getSettings: () => Promise.reject(new TypeError('offline')) });
    expect(readSidebarTitle()).toBe('Cached');
    await refreshSidebarTitle({});
    expect(readSidebarTitle()).toBe('Cached');
  });

  it('a save applies at once, sends the normalized title, and keeps what the server answers', async () => {
    const sent: (string | null)[] = [];
    const api = {
      saveSidebarTitle: (t: string | null) => {
        sent.push(t);
        return Promise.resolve({
          kind: 'saved' as const,
          settings: { sidebarTitle: t === null ? null : t.toUpperCase() },
        });
      },
    };
    expect(await saveSidebarTitle(api, '  Mine ')).toEqual({ ok: true });
    expect(sent).toEqual(['Mine']);
    expect(readSidebarTitle()).toBe('MINE');
    // Blank means the default: sent as null.
    expect(await saveSidebarTitle(api, '   ')).toEqual({ ok: true });
    expect(sent).toEqual(['Mine', null]);
    expect(readSidebarTitle()).toBe('Notes');
  });

  it('offline or refused: the previous title comes back, with the reason', async () => {
    writeSidebarTitle('Before');
    const offline = await saveSidebarTitle(
      { saveSidebarTitle: () => Promise.resolve({ kind: 'offline' as const }) },
      'After',
    );
    expect(offline).toEqual({ ok: false, message: 'Offline. Connect to change the title.' });
    expect(readSidebarTitle()).toBe('Before');
    const refused = await saveSidebarTitle(
      { saveSidebarTitle: () => Promise.resolve({ kind: 'refused' as const, message: 'No.' }) },
      'After',
    );
    expect(refused).toEqual({ ok: false, message: 'No.' });
    expect(readSidebarTitle()).toBe('Before');
    // From the default, a failed save returns to the default, not to a stored "Notes".
    writeSidebarTitle('');
    await saveSidebarTitle(
      { saveSidebarTitle: () => Promise.resolve({ kind: 'offline' as const }) },
      'X',
    );
    expect(window.localStorage.getItem(SIDEBAR_TITLE_KEY)).toBeNull();
  });

  it('a refresh that lands while a save is in flight does not undo the typed title', async () => {
    let release: (v: { kind: 'saved'; settings: { sidebarTitle: string } }) => void = () =>
      undefined;
    const pending = saveSidebarTitle(
      { saveSidebarTitle: () => new Promise((res) => (release = res)) },
      'Typed',
    );
    await refreshSidebarTitle(settingsApi('Stale server value'));
    expect(readSidebarTitle()).toBe('Typed');
    release({ kind: 'saved', settings: { sidebarTitle: 'Typed' } });
    await pending;
    expect(readSidebarTitle()).toBe('Typed');
  });
});
