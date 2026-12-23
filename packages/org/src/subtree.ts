/**
 * Delete and move a heading with its subtree (`journal-today`, section
 * actions). Pure: text in, text out, byte exact.
 *
 * A subtree is the heading line up to the next heading of the same or a higher
 * level, or the end of the file, blank lines included, as Emacs takes it
 * (`org-cut-subtree`, `org-move-subtree-up/down`, org 9.7). Siblings are the
 * headings of the same level reached without passing a higher one
 * (`org-get-next-sibling` / `org-get-previous-sibling`).
 *
 * Every function takes a `TopicTarget` and returns null when the file has no
 * such heading.
 */
import { findHeadingIdDrawers } from './indexer';
import {
  journalHeadings,
  lineEndingOf,
  sourceLines,
  type TopicSite,
  type TopicTarget,
} from './journal';

/** A heading with the offsets of its subtree in the text. */
export interface Subtree extends TopicSite {
  /** Start of the heading line. */
  from: number;
  /** Start of the next heading of the same or a higher level, or the end of the file. */
  to: number;
}

interface Located {
  heads: TopicSite[];
  site: TopicSite;
  /** The subtree of any heading of `heads`. */
  subtree: (h: TopicSite) => Subtree;
}

function locate(text: string, target: TopicTarget): Located | null {
  const heads = journalHeadings(text);
  const site = heads[target.ordinal];
  if (!site || site.line !== target.line) return null;
  const lines = sourceLines(text);
  // A heading line the parser does not read (one holding U+2028, say) would be
  // taken for body text and go with another heading's subtree: refuse instead.
  if (lines.filter((l) => /^\*+ /u.test(l.text)).length !== heads.length) return null;
  const offset = (lineNo: number) => lines[lineNo]?.start ?? text.length;
  return {
    heads,
    site,
    subtree: (h) => ({ ...h, from: offset(h.lineNo), to: offset(h.endLine) }),
  };
}

export function findSubtree(text: string, target: TopicTarget): Subtree | null {
  const found = locate(text, target);
  return found && found.subtree(found.site);
}

/** The siblings of `site` (itself included), in file order, and its parent. */
function family(heads: readonly TopicSite[], site: TopicSite) {
  const siblings = [site];
  let parent: TopicSite | null = null;
  for (let i = site.ordinal - 1; i >= 0; i--) {
    const h = heads[i] as TopicSite;
    if (h.level < site.level) {
      parent = h;
      break;
    }
    if (h.level === site.level) siblings.unshift(h);
  }
  const index = siblings.length - 1;
  for (let i = site.ordinal + 1; i < heads.length; i++) {
    const h = heads[i] as TopicSite;
    if (h.level < site.level) break;
    if (h.level === site.level) siblings.push(h);
  }
  return { siblings, index, parent };
}

export interface SiblingPosition {
  /** 0-based place among the siblings. */
  index: number;
  count: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** The nearest heading above with a lower level, or null at the top. */
  parent: TopicTarget | null;
}

export function siblingPosition(text: string, target: TopicTarget): SiblingPosition | null {
  const found = locate(text, target);
  if (!found) return null;
  const { siblings, index, parent } = family(found.heads, found.site);
  return {
    index,
    count: siblings.length,
    canMoveUp: index > 0,
    canMoveDown: index < siblings.length - 1,
    parent: parent && { ordinal: parent.ordinal, line: parent.line },
  };
}

/**
 * The text with the subtree moved `steps` siblings down (negative: up), and
 * the heading's target there. Null past the first or last sibling. A subtree
 * that ended the file without a line break gets one when it moves away from
 * the end (as org does).
 */
export function moveSubtree(
  text: string,
  target: TopicTarget,
  steps: number,
): { text: string; target: TopicTarget } | null {
  const found = locate(text, target);
  if (!found || !Number.isInteger(steps)) return null;
  const { siblings, index } = family(found.heads, found.site);
  const to = index + steps;
  if (to < 0 || to >= siblings.length) return null;
  if (steps === 0) return { text, target };
  // Sibling subtrees are contiguous, so a move reorders one run of the file.
  const run = siblings.slice(Math.min(index, to), Math.max(index, to) + 1).map(found.subtree);
  const moving = found.subtree(found.site);
  const passed = run.filter((s) => s.ordinal !== moving.ordinal);
  const order = steps > 0 ? [...passed, moving] : [moving, ...passed];
  const eol = lineEndingOf(text);
  const block = (s: Subtree, last: boolean) => {
    const own = text.slice(s.from, s.to);
    return last || /[\r\n]$/u.test(own) ? own : own + eol;
  };
  const from = (run[0] as Subtree).from;
  const end = (run.at(-1) as Subtree).to;
  const moved = order.map((s, i) => block(s, i === order.length - 1)).join('');
  // The headings passed: every heading of the run outside the moving subtree.
  const passedHeadings = passed.reduce((n, s) => n + headingCount(found.heads, s), 0);
  return {
    text: text.slice(0, from) + moved + text.slice(end),
    target: {
      ordinal: target.ordinal + Math.sign(steps) * passedHeadings,
      line: target.line,
    },
  };
}

/**
 * For the text `moveSubtree` returns: the ordinal each of its headings had in
 * `text`, by new ordinal. Null when the move is refused. Duplicate heading
 * lines are told apart by this, never by their text.
 */
export function moveOrder(text: string, target: TopicTarget, steps: number): number[] | null {
  const found = locate(text, target);
  if (!found || !Number.isInteger(steps)) return null;
  const { siblings, index } = family(found.heads, found.site);
  const to = index + steps;
  if (to < 0 || to >= siblings.length) return null;
  const order = found.heads.map((h) => h.ordinal);
  if (steps === 0) return order;
  const run = siblings.slice(Math.min(index, to), Math.max(index, to) + 1);
  const passed = run.filter((s) => s.ordinal !== found.site.ordinal);
  const moved = steps > 0 ? [...passed, found.site] : [found.site, ...passed];
  const ordinals = moved.flatMap((s) => {
    const n = headingCount(found.heads, found.subtree(s));
    return Array.from({ length: n }, (_, i) => s.ordinal + i);
  });
  order.splice((run[0] as TopicSite).ordinal, ordinals.length, ...ordinals);
  return order;
}

/** How many headings a subtree holds, its own included. */
function headingCount(heads: readonly TopicSite[], s: TopicSite): number {
  let n = 1;
  while ((heads[s.ordinal + n]?.lineNo ?? Infinity) < s.endLine) n++;
  return n;
}

/** What a delete wrote, and what Undo needs. */
export interface SubtreeDelete {
  before: string;
  after: string;
  /** Headings removed below the deleted one. */
  subtopics: number;
}

export function deleteSubtree(text: string, target: TopicTarget): SubtreeDelete | null {
  const found = locate(text, target);
  if (!found) return null;
  const s = found.subtree(found.site);
  return {
    before: text,
    after: text.slice(0, s.from) + text.slice(s.to),
    subtopics: headingCount(found.heads, s) - 1,
  };
}

/** The text before the delete, or null when `text` is no longer what the delete wrote. */
export function undoDelete(
  text: string,
  edit: Pick<SubtreeDelete, 'before' | 'after'>,
): string | null {
  return text === edit.after ? edit.before : null;
}

/** The `:ID:` of every heading in the subtree that has one, in file order. */
export function subtreeNodeIds(text: string, target: TopicTarget): string[] | null {
  const s = findSubtree(text, target);
  if (!s) return null;
  return findHeadingIdDrawers(sourceLines(text).map((l) => l.text))
    .filter((d) => d.heading >= s.lineNo && d.heading < s.endLine)
    .map((d) => d.id);
}

/**
 * True when the heading itself (not a descendant) carries a `:ID:` property:
 * it is a note of its own in org-roam, distinct from "has subtopics". Null
 * when `target` names no heading in `text`.
 */
export function headingHasOwnId(text: string, target: TopicTarget): boolean | null {
  const found = locate(text, target);
  if (!found) return null;
  const drawers = findHeadingIdDrawers(sourceLines(text).map((l) => l.text));
  return drawers.some((d) => d.heading === found.site.lineNo && d.id !== '');
}
