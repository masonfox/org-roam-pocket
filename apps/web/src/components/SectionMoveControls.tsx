/**
 * The moving heading's own controls in move mode (section-actions "Move
 * mode"): the pencil and `⋯` become up/down arrows, shared by Today
 * (`TodayScreen`'s `DayBody`) and the Note view (`NoteScreen`).
 *
 * All of this row's keyboard focus bookkeeping lives here, in its own
 * refs and effects, rather than in a ref the host screen passes down and
 * this component writes to: a prop a child mutates is one the React
 * Compiler cannot prove is safe, no matter when the mutation actually runs.
 * This component mounts exactly once per move-mode session (when the
 * pencil/`⋯` row becomes the arrows) and unmounts exactly once (when Done
 * or Cancel takes the row back to the pencil and `⋯`), so its own mount
 * and unmount are precisely the two moments focus needs help:
 *
 * - On mount, `entryDir` (`MoveMode.keyboardEntryDir`, read once) says
 *   whether — and which way — the keyboard asked to enter move mode; the
 *   effect focuses the matching new arrow, or the other one when that
 *   direction is itself disabled (an edge reached in the very step that
 *   opened move mode is not rare: with two siblings, the first step can
 *   already be the last possible one).
 * - On every later step, disabling a focused arrow blurs it to the body (a
 *   disabled control cannot hold focus, in a real browser or jsdom); the
 *   second effect, re-run whenever `pos` changes, hops focus to the arrow
 *   that is still enabled.
 * - On unmount (Done or Cancel), the first effect's cleanup puts focus back
 *   on this heading's pencil, if nothing has claimed it since.
 */
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { RowAction, RowActions } from './IconButton';
import { sectionActionsKeyDown } from '../journal/useSectionActions';

export interface MovePosition {
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export interface SectionMoveControlsProps {
  name: string;
  pos: MovePosition | null;
  /** `MoveMode.keyboardEntryDir`: read once, at mount, never after. */
  entryDir: 1 | -1 | null;
  onStep: (dir: 1 | -1) => void;
  onDone: () => void;
  onCancel: () => void;
}

export function SectionMoveControls({
  name,
  pos,
  entryDir,
  onStep,
  onDone,
  onCancel,
}: SectionMoveControlsProps) {
  const upRef = useRef<HTMLButtonElement | null>(null);
  const downRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (entryDir !== null) {
      const primary = entryDir === 1 ? downRef.current : upRef.current;
      const fallback = entryDir === 1 ? upRef.current : downRef.current;
      const target =
        primary && !primary.disabled ? primary : fallback && !fallback.disabled ? fallback : null;
      target?.focus();
    }
    const up = upRef.current;
    const down = downRef.current;
    return () => {
      // Move mode just ended for this heading: the arrows are gone, so
      // nothing of this row can hold the focus they had — give it back to
      // the pencil, unless something else already claimed it (a dialog, a
      // toast's action). This cleanup runs before the replacement pencil
      // row's own DOM exists (React detaches the old subtree before it
      // mounts the new one in the same commit), so the lookup is deferred
      // to a microtask, after the commit has finished.
      const active = document.activeElement;
      const hadFocus = !active || active === document.body || active === up || active === down;
      if (!hadFocus) return;
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        document
          .querySelector<HTMLButtonElement>(`[aria-label="Edit “${CSS.escape(name)}”"]`)
          ?.focus();
      });
    };
    // Mount/unmount only: `entryDir` names how *this* move-mode session
    // started, never a value a later step should re-apply; `name` cannot
    // change without this heading losing the move (a fresh mount), either.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active === upRef.current && upRef.current?.disabled) downRef.current?.focus();
    else if (active === downRef.current && downRef.current?.disabled) upRef.current?.focus();
  }, [pos?.canMoveUp, pos?.canMoveDown]);
  return (
    <RowActions
      dimmed={false}
      onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) =>
        sectionActionsKeyDown(e, { inMove: true, onStep, onDone, onCancel })
      }
    >
      <RowAction
        icon="chevron"
        className="-rotate-90"
        style={pos?.canMoveUp ? { color: 'var(--accent)', opacity: 1 } : undefined}
        aria-label={`Move “${name}” up`}
        disabled={!pos?.canMoveUp}
        onClick={() => onStep(-1)}
        ref={upRef}
      />
      <RowAction
        icon="chevron"
        className="rotate-90"
        style={pos?.canMoveDown ? { color: 'var(--accent)', opacity: 1 } : undefined}
        aria-label={`Move “${name}” down`}
        disabled={!pos?.canMoveDown}
        onClick={() => onStep(1)}
        ref={downRef}
      />
    </RowActions>
  );
}
