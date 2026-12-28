import { ActionButton } from './AccessoryBar';
import { actionsFor, type ActionId } from './commands';
import { ScrollRow } from './ScrollRow';

interface InlineToolbarProps {
  onAction: (id: ActionId) => void;
  /** The actions to show (all when omitted). */
  actions?: readonly ActionId[] | undefined;
  /** The actions whose shortcuts the host binds, so only theirs are named (all when omitted). */
  shortcuts?: readonly ActionId[] | undefined;
}

/**
 * The wide-layout toolbar above the editor (decision record 6.6): the same
 * actions as the accessory bar, each with its shortcut (if any, and if the host
 * binds it: `shortcuts`) as a tooltip.
 */
export function InlineToolbar({ onAction, actions, shortcuts }: InlineToolbarProps) {
  return (
    <ScrollRow
      role="toolbar"
      aria-label="Formatting"
      data-inline-toolbar
      className="flex min-w-0 items-center gap-1 border-0 border-b border-solid border-border py-1"
    >
      {actionsFor(actions).map(({ key, ...a }) => (
        <ActionButton
          key={a.id}
          action={key && (!shortcuts || shortcuts.includes(a.id)) ? { ...a, key } : a}
          onAction={onAction}
          tooltip
        />
      ))}
    </ScrollRow>
  );
}
