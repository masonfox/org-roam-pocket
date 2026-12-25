/**
 * The moving heading's own controls in move mode (section-actions "Move
 * mode"): the pencil and `⋯` become up/down arrows, shared by Today
 * (`TodayScreen`'s `DayBody`) and the Note view (`NoteScreen`).
 *
 * Each step reorders the page under these buttons, so after every one this
 * component takes focus back (a moved or disabled button drops it to the
 * body) and keeps the moved heading in view. Where focus goes when move mode
 * ends is `useSectionActions`'s job: only it knows which order won.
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
  /** `MoveMode.focusDir`: the arrow to focus. */
  focusDir: 1 | -1;
  /** `MoveMode.steps`: changes with every step. */
  steps: number;
  onStep: (dir: 1 | -1) => void;
  onDone: () => void;
  onCancel: () => void;
}

/** Screen height the header, move bar and tab bar take, roughly. */
const CHROME_PX = 220;

export function SectionMoveControls({
  name,
  pos,
  focusDir,
  steps,
  onStep,
  onDone,
  onCancel,
}: SectionMoveControlsProps) {
  const upRef = useRef<HTMLButtonElement | null>(null);
  const downRef = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const up = upRef.current;
    const down = downRef.current;
    const active = document.activeElement;
    if (active && active !== document.body && active !== up && active !== down) return;
    const [primary, other] = focusDir === 1 ? [down, up] : [up, down];
    const target = primary && !primary.disabled ? primary : other && !other.disabled ? other : null;
    target?.focus({ preventScroll: true });
  }, [steps, focusDir, pos?.canMoveUp, pos?.canMoveDown]);
  useLayoutEffect(() => {
    if (steps === 0) return;
    const section = upRef.current?.closest('[data-section]');
    if (!section) return;
    // The whole subtree when it fits, else its heading row.
    const fits = section.getBoundingClientRect().height <= window.innerHeight - CHROME_PX;
    const row = upRef.current?.closest('[data-heading-row]');
    (fits || !row ? section : row).scrollIntoView?.({ block: 'nearest' });
  }, [steps]);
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
