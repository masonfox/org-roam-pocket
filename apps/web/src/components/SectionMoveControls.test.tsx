/** @vitest-environment jsdom */
/**
 * Multi Review security-note: `document.querySelector` on an unescaped
 * aria-label attribute selector throws a `DOMException` when the heading
 * name holds a literal `"` (ordinary org content). `CSS.escape` fixes it;
 * this is a regression test for the crash on move-mode exit.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushQueued } from '../test-utils';
import { SectionMoveControls } from './SectionMoveControls';

afterEach(cleanup);

describe('SectionMoveControls: a heading name with a literal quote', () => {
  it('does not throw on unmount (Done/Cancel), and focus still lands on Edit', async () => {
    const name = 'He said "hi"';
    const edit = document.createElement('button');
    edit.setAttribute('aria-label', `Edit “${name}”`);
    edit.textContent = 'edit';
    document.body.appendChild(edit);

    const { unmount } = render(
      <SectionMoveControls
        name={name}
        pos={{ canMoveUp: true, canMoveDown: true }}
        entryDir={null}
        onStep={vi.fn()}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(() => unmount()).not.toThrow();
    await flushQueued();
    expect(document.activeElement).toBe(edit);
  });
});
