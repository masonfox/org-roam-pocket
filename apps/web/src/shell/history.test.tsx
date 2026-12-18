/** @vitest-environment jsdom */
/**
 * Header Back (goBack) stays in the app only while the current history entry
 * has an in-app predecessor; on the deep-linked entry it goes to Today, also
 * after Back has returned there. Uses jsdom's real history traversal.
 */
import { describe, expect, it, vi } from 'vitest';

function nextHashChange(): Promise<void> {
  return new Promise((resolve) => {
    window.addEventListener('hashchange', () => resolve(), { once: true });
  });
}

describe('goBack', () => {
  it('goes back within the app, then to Today from the deep-linked entry', async () => {
    // Opened directly on a note: the module sees it as the first entry.
    window.history.replaceState(null, '', '#/note/a');
    const { goBack } = await import('./history');

    let changed = nextHashChange();
    window.location.hash = '#/note/b'; // follow an in-app link
    await changed;

    changed = nextHashChange();
    goBack();
    await changed;
    expect(window.location.hash).toBe('#/note/a');

    const back = vi.spyOn(window.history, 'back');
    changed = nextHashChange();
    goBack();
    await changed;
    expect(window.location.hash).toBe('#/today');
    // Today as a new entry, not a traversal out of the app.
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });
});

describe('rememberEntry / previousEntry (Back names the screen, C25)', () => {
  it('names the entry before this one, also for a hash change recorded before it is numbered', async () => {
    const { previousEntry, rememberEntry, hasInAppBack } = await import('./history');
    // The current entry is numbered: it records under its own depth.
    rememberEntry('first');
    let changed = nextHashChange();
    window.location.hash = '#/note/c';
    // A screen rendered from the router's popstate, before hashchange numbers the entry:
    // Back already names the entry the app was on.
    rememberEntry('second');
    // Not numbered yet, it still has an in-app predecessor: Back names it, not Today.
    expect(hasInAppBack()).toBe(true);
    expect(previousEntry()).toBe('first');
    await changed;
    expect(hasInAppBack()).toBe(true);
    expect(previousEntry()).toBe('first');
    // Numbered now, the early record belongs to the new entry.
    changed = nextHashChange();
    window.location.hash = '#/note/d';
    await changed;
    rememberEntry('third');
    expect(previousEntry()).toBe('second');
  });
});
