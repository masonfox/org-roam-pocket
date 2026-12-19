/** @vitest-environment jsdom */
import { parseOrgDocument } from '@org-roam-pocket/org';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OrgBlocks } from './OrgView';

afterEach(cleanup);

const ELISP = '(defun greet () ; hi\n  (message "Hello" 42))';
const NOTE = (lang: string, body = ELISP): string =>
  `#+begin_src ${lang}\n${body}\n#+end_src\n`.replace('#+begin_src \n', '#+begin_src\n');

function renderNote(text: string) {
  return render(<OrgBlocks blocks={parseOrgDocument(text).blocks} />);
}

describe('highlighted source blocks in the read view', () => {
  it('renders plain text first, then upgrades to token spans without changing the text', async () => {
    const { container } = renderNote(NOTE('emacs-lisp'));
    const code = container.querySelector('pre code')!;
    const before = code.textContent;
    expect(code.querySelector('span')).toBeNull();
    await waitFor(() => expect(code.querySelector('span')).not.toBeNull());
    const after = container.querySelector('pre code')!;
    expect(after.textContent).toBe(before);
    const cls = (c: string) =>
      [...after.querySelectorAll(`span.${c}`)].map((s) => s.textContent).join('|');
    expect(cls('text-syn-keyword')).toContain('defun');
    expect(cls('text-syn-string')).toBe('"Hello"');
    expect(cls('text-syn-number')).toBe('42');
    expect(cls('text-syn-comment')).toBe('; hi');
    expect(after.querySelector('span.text-syn-comment')!.className).toContain('italic');
  });

  it('uses only var()-backed utilities, so every Pocket theme gets its own colors', async () => {
    // The six text-syn-* utilities resolve to var(--syn-*), and tokens.css
    // defines all six in each of light, sepia and dark (also enforced AA by
    // contrast.test.ts); the browser check is e2e/read-highlight.spec.ts.
    const { container } = renderNote(NOTE('elisp'));
    await waitFor(() => expect(container.querySelector('pre code span')).not.toBeNull());
    for (const span of container.querySelectorAll('pre code span')) {
      expect(span.className).toMatch(/^text-syn-(keyword|string|function|number|type|comment)\b/u);
    }
  });

  it.each(['brainfuck', 'text'])('leaves a %s block plain', async (lang) => {
    const { container } = renderNote(NOTE(lang));
    await new Promise((r) => setTimeout(r, 30));
    expect(container.querySelector('pre code span')).toBeNull();
    expect(container.querySelector('pre code')!.textContent).toBe(ELISP);
  });

  it('leaves example blocks and unlabelled source blocks plain', async () => {
    const { container } = renderNote(`#+begin_example\n${ELISP}\n#+end_example\n` + NOTE(''));
    await new Promise((r) => setTimeout(r, 30));
    expect(container.querySelector('span')).toBeNull();
  });

  it('leaves a block over 200 lines plain, without error', async () => {
    const big = Array.from({ length: 201 }, (_, i) => `(setq x${i} ${i})`).join('\n');
    const { container } = renderNote(NOTE('emacs-lisp', big));
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector('pre code span')).toBeNull();
    expect(container.querySelector('pre code')!.textContent).toBe(big);
  });
});
