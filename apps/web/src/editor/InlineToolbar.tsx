import { ActionButton } from './AccessoryBar';
import { actionsFor, type ActionId } from './commands';

interface InlineToolbarProps {
  onAction: (id: ActionId) => void;
  /** The actions to show (all seven when omitted). */
  actions?: readonly ActionId[] | undefined;
}

/**
 * The wide-layout toolbar above the editor (decision record 6.6): the same
 * seven actions as the accessory bar, each with its shortcut as a tooltip.
 */
export function InlineToolbar({ onAction, actions }: InlineToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      data-inline-toolbar
      className="flex flex-wrap items-center gap-1 border-0 border-b border-solid border-border py-1"
    >
      {actionsFor(actions).map((a) => (
        <ActionButton key={a.id} action={a} onAction={onAction} tooltip />
      ))}
    </div>
  );
}
