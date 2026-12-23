/**
 * The `⋯` control (`section-actions`, replaces the add-under `RowAction`):
 * Add under, Move up, Move down and Delete. A bottom sheet on a phone (a
 * coarse pointer or a narrow, sub-768px width) and the app's `OverflowMenu`
 * on desktop (journal-today "Section actions menu").
 */
import { useEffect, useId, useState } from 'react';
import { RowAction, ROW_ACTION } from './IconButton';
import { Icon, type IconName } from './icons';
import { OverflowMenu, type MenuAction } from './OverflowMenu';
import { Sheet } from './Sheet';

function phoneSheet(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    !window.matchMedia('(min-width: 768px)').matches
  );
}

/** Re-renders when the pointer/width crosses the phone-sheet boundary. */
function usePhoneSheet(): boolean {
  const [phone, setPhone] = useState(phoneSheet);
  useEffect(() => {
    const update = () => setPhone(phoneSheet());
    const mqs =
      typeof window.matchMedia === 'function'
        ? [window.matchMedia('(pointer: coarse)'), window.matchMedia('(min-width: 768px)')]
        : [];
    for (const mq of mqs) mq.addEventListener?.('change', update);
    window.addEventListener('resize', update);
    update();
    return () => {
      for (const mq of mqs) mq.removeEventListener?.('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return phone;
}

export type SectionActionKind = 'add' | 'up' | 'down' | 'delete';

/** Each kind's icon and group on the phone sheet (groups are split by hairlines). */
const KINDS: Record<SectionActionKind, { icon: IconName; group: number }> = {
  add: { icon: 'addChild', group: 0 },
  up: { icon: 'up', group: 1 },
  down: { icon: 'down', group: 1 },
  delete: { icon: 'trash', group: 2 },
};

export interface SectionActionsMenuAction {
  kind: SectionActionKind;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  why?: string;
  destructive?: boolean;
}

export interface SectionActionsMenuProps {
  /** The heading's name, for the sheet's title and the button's accessible name. */
  name: string;
  /** How many descendant headings (sheet subheading, "N subtopics"); null: no own note heading. */
  subtopicCount: number;
  /** The heading itself has an `:ID:` ("its own note"). */
  ownNote: boolean;
  actions: readonly SectionActionsMenuAction[];
  disabled?: boolean;
}

/** The sheet/menu's subheading naming the heading and what it holds (AC7). */
export function sectionActionsSubtitle(subtopicCount: number, ownNote: boolean): string {
  const parts: string[] = [];
  if (subtopicCount > 0) parts.push(`${subtopicCount} subtopic${subtopicCount === 1 ? '' : 's'}`);
  if (ownNote) parts.push('its own note');
  return parts.join(' · ');
}

export function SectionActionsMenu({
  name,
  subtopicCount,
  ownNote,
  actions,
  disabled = false,
}: SectionActionsMenuProps) {
  const phone = usePhoneSheet();
  const id = useId();
  const [open, setOpen] = useState(false);
  const subtitle = sectionActionsSubtitle(subtopicCount, ownNote);
  /**
   * `actions` as they were the moment this menu most recently opened: Read's
   * own "follow the pulled HEAD" (NoteScreen) can refetch the note — and
   * with it this row's `onSelect` closures — while the menu sits open
   * between a tap and a choice, exactly the "bytes the user never saw" case
   * `useSectionActions`'s own contract refuses (design.md decision 3).
   * Frozen once per open (adjusted during render on the open/close edge, the
   * documented way to derive state from a changing prop without an extra
   * render), so every render while it stays open keeps using what opening
   * it showed; a fresh open reads live `actions` again.
   */
  const [prevOpen, setPrevOpen] = useState(open);
  const [frozen, setFrozen] = useState<readonly SectionActionsMenuAction[] | null>(null);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setFrozen(open ? actions : null);
  }
  /**
   * delta-11: `disabled` going true while the menu/sheet is open unmounts it
   * below (the early return) without ever running a close — `open` (and
   * `frozen`) stay exactly as the interruption found them. Reset here, the
   * same render-phase-derived-state way as the open/close edge above, so a
   * later `disabled` clearing starts from closed instead of resuming an
   * already-open sheet that still serves the pre-interruption snapshot (most
   * reachable via a real connectivity blip: both `NoteScreen`'s and
   * `TodayScreen`'s own `disabled` fold in `online`).
   */
  if (disabled && open) {
    setOpen(false);
    setPrevOpen(false);
    setFrozen(null);
  }
  const shown: readonly SectionActionsMenuAction[] = open ? (frozen ?? actions) : actions;
  // Disabled as a whole (another field open, offline, a kept draft, …): a
  // quiet, inert control, same as the pencil in the same state.
  if (disabled) {
    return <RowAction icon="ellipsis" aria-label={`More actions for “${name}”`} disabled />;
  }
  if (!phone) {
    const items: MenuAction[] = shown.map((a) => ({
      label: a.label,
      onSelect: a.onSelect,
      ...(a.disabled !== undefined ? { disabled: a.disabled } : {}),
      ...(a.why !== undefined ? { why: a.why } : {}),
      ...(a.destructive !== undefined ? { destructive: a.destructive } : {}),
    }));
    return (
      <OverflowMenu
        label={`More actions for “${name}”`}
        items={items}
        triggerClassName={ROW_ACTION}
        onOpenChange={setOpen}
      />
    );
  }
  return (
    <>
      <RowAction
        icon="ellipsis"
        aria-label={`More actions for “${name}”`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={name}
        layout="actions"
        {...(subtitle ? { subtitle } : {})}
      >
        {[0, 1, 2].map((group) => {
          const rows = shown.filter((a) => KINDS[a.kind].group === group);
          if (rows.length === 0) return null;
          return (
            <ul
              key={group}
              data-action-group
              className="m-0 flex list-none flex-col border-0 border-solid border-border p-0 py-1 [&+&]:border-t"
            >
              {rows.map((a) => {
                const reasonId = a.disabled && a.why ? `${id}-${a.kind}-why` : undefined;
                const tone = a.disabled
                  ? 'cursor-default text-muted'
                  : a.destructive
                    ? 'cursor-pointer text-status-error'
                    : 'cursor-pointer text-ink';
                return (
                  <li key={a.kind} className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-disabled={a.disabled ? true : undefined}
                      aria-describedby={reasonId}
                      onClick={() => {
                        if (a.disabled) return;
                        setOpen(false);
                        a.onSelect();
                      }}
                      className={`-mx-2 flex min-h-12 items-center gap-3.5 rounded-md border-0 bg-transparent px-2 py-1 text-left type-ui ${
                        reasonId ? 'shrink-0' : 'grow'
                      } ${tone}`}
                    >
                      <Icon
                        name={KINDS[a.kind].icon}
                        size={20}
                        className={`shrink-0 ${
                          a.disabled ? 'opacity-50' : a.destructive ? '' : 'text-muted'
                        }`}
                      />
                      {a.label}
                    </button>
                    {/* Beside the button, not in it: the button's name stays its label. */}
                    {reasonId && (
                      <span
                        id={reasonId}
                        className="type-ui fs-13 min-w-0 flex-1 text-right break-words text-muted"
                      >
                        {a.why}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="type-ui mt-1 flex min-h-12 w-full cursor-pointer items-center justify-center rounded-md border-0 bg-transparent font-semibold text-ink hover:bg-sunken"
        >
          Cancel
        </button>
      </Sheet>
    </>
  );
}
