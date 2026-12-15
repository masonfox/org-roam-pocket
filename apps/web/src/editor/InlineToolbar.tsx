import { ActionButton } from './AccessoryBar';
import { ACTIONS, type ActionId } from './commands';

interface InlineToolbarProps {
  onAction: (id: ActionId) => void;
}

/**
 * The wide-layout toolbar above the editor (decision record 6.6): the same
 * seven actions as the accessory bar, each with its shortcut as a tooltip.
 */
export function InlineToolbar({ onAction }: InlineToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      data-inline-toolbar
      className="flex flex-wrap items-center gap-1 border-0 border-b border-solid border-border py-1"
    >
      {ACTIONS.map((a) => (
        <ActionButton key={a.id} action={a} onAction={onAction} tooltip />
      ))}
    </div>
  );
}
