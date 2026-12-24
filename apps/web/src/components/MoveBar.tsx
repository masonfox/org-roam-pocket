/**
 * The docked bar shown while a heading is in move mode (section-actions
 * "Move mode"), shared by Today (`TodayScreen`'s `DayBody`) and the Note
 * view (`NoteScreen`): both screens' own copies duplicated this markup
 * near-verbatim (Multi Review conv-1), which is exactly how the status
 * line's wording (a11y-3) could drift between them.
 *
 * Matches the approved mockup (`section-actions-mockup.html`, `.movebar
 * .what small`): a live status line under the heading's name, telling a
 * screen-reader or low-vision user the move has registered and that Done
 * persists it, before Cancel and Done.
 */
export interface MoveBarProps {
  name: string;
  /** Net steps taken so far (`MoveMode.steps`); 0 before any step is taken. */
  steps: number;
  busy: boolean;
  onCancel: () => void;
  onDone: () => void;
}

/** The move bar's status line (mockup: "Use ↑ ↓ on the row" / "N place(s) up/down · saved on Done"). */
export function moveBarStatus(steps: number): string {
  if (steps === 0) return 'Use ↑ ↓ on the row';
  const n = Math.abs(steps);
  return `${n} place${n === 1 ? '' : 's'} ${steps < 0 ? 'up' : 'down'} · saved on Done`;
}

export function MoveBar({ name, steps, busy, onCancel, onDone }: MoveBarProps) {
  return (
    <div
      data-move-bar
      className="fixed inset-x-0 bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] z-20 flex items-center justify-end gap-2 border-0 border-t border-solid border-border bg-surface px-4 py-2 lg:static lg:border-0 lg:bg-transparent lg:px-0"
    >
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate type-ui text-ink">Moving “{name}”</p>
        <p data-move-status role="status" className="m-0 type-ui text-muted">
          {busy ? 'Saving…' : moveBarStatus(steps)}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        disabled={busy}
        className="min-h-11 cursor-pointer rounded-md border-0 bg-transparent px-4 type-ui text-ink disabled:cursor-default disabled:opacity-50"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={onDone}
        disabled={busy}
        aria-busy={busy}
        className="min-h-11 cursor-pointer rounded-pill border-0 bg-accent px-4 type-ui text-on-accent disabled:cursor-default disabled:opacity-60"
      >
        {busy ? 'Saving…' : 'Done'}
      </button>
    </div>
  );
}
