/**
 * Writing an org link as Emacs' `org-link-make-string` writes it (moved here
 * from the web app's link insertion in batch 8, so the API's `roam:` link
 * rewrite and the picker share it): the description is trimmed, a `]` that
 * would end it early gets a zero-width space after it, and `[`, `]` and the
 * backslashes before them in the link part are escaped with a backslash.
 */

const ZWSP = '​';

/** `org-link-escape`: backslash-escape brackets, and the backslashes before a bracket or at the end. */
export function escapeLinkPath(path: string): string {
  // One pass: each backslash run is read once, then doubled only when a
  // bracket or the end of the path follows it (linear in the path length).
  let out = '';
  let i = 0;
  while (i < path.length) {
    const c = path.charAt(i);
    if (c === '[' || c === ']') {
      out += `\\${c}`;
      i++;
    } else if (c === '\\') {
      let j = i;
      while (j < path.length && path[j] === '\\') j++;
      const run = path.slice(i, j);
      const next = path[j];
      out += next === undefined || next === '[' || next === ']' ? run + run : run;
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/**
 * The description as `org-link-make-string` writes it: trimmed; no two
 * consecutive `]` and no trailing `]` (a zero-width space is put between /
 * after them). Empty after trimming: no description. A line break inside it
 * (a quoted alias may decode `\\n` into one) becomes one space, so a link is
 * always written on one line.
 */
export function cleanDescription(description: string): string {
  return guardBrackets(description.replace(/[\r\n]+/gu, ' ').trim());
}

/**
 * The description exactly as `org-link-make-string` writes it: `org-trim`
 * (spaces, tabs and line breaks at the ends) and the bracket guard, with
 * inner line breaks and indentation kept. Used where Emacs takes the
 * description from the buffer (`org-roam-link-replace-at-point`).
 */
export function emacsDescription(description: string): string {
  return guardBrackets(description.replace(/^[ \t\n\r]+|[ \t\n\r]+$/gu, ''));
}

function guardBrackets(trimmed: string): string {
  if (!trimmed) return '';
  return trimmed.replace(/\]$/u, `]${ZWSP}`).replace(/\](?=\])/gu, `]${ZWSP}`);
}

/**
 * `[[<path>][<description>]]`, or `[[<path>]]` when the description is empty,
 * for any link path (an `id:<ID>` or a URL), as `org-link-make-string` writes
 * it. `path` is the plain (unescaped) path; escaping happens here, in one
 * place. With `verbatim`, inner line breaks of the description are kept
 * ({@link emacsDescription}); otherwise it is written on one line.
 */
export function orgLink(
  target: { path: string; description: string },
  opts: { verbatim?: boolean } = {},
): string {
  const path = escapeLinkPath(target.path);
  const desc = opts.verbatim
    ? emacsDescription(target.description)
    : cleanDescription(target.description);
  return desc ? `[[${path}][${desc}]]` : `[[${path}]]`;
}

/**
 * `[[id:<ID>][<description>]]`, or `[[id:<ID>]]` when the description is
 * empty ({@link orgLink} with an `id:` path).
 */
export function orgIdLink(
  target: { id: string; description: string },
  opts: { verbatim?: boolean } = {},
): string {
  return orgLink({ path: `id:${target.id}`, description: target.description }, opts);
}
