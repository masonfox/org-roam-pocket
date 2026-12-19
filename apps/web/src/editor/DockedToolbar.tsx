import { ActionButton } from './AccessoryBar';
import { actionsFor, type ActionId } from './commands';

interface DockedToolbarProps {
  onAction: (id: ActionId) => void;
  /** The actions to show (all seven when omitted). */
  actions?: readonly ActionId[] | undefined;
}

/**
 * The toolbar of a section field on a phone: a row of equal columns docked
 * inside the field's card, directly under the text (not fixed to the
 * keyboard, so it can never cover Save or Cancel). The same actions, role and
 * name as the accessory bar; it stays mounted while the text field loses focus
 * (the link picker and the tag prompt open over it).
 */
export function DockedToolbar({ onAction, actions }: DockedToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      data-docked-toolbar
      className="flex items-stretch gap-1 rounded-md border border-solid border-border bg-sunken p-1"
    >
      {actionsFor(actions).map((a) => (
        <ActionButton key={a.id} action={a} onAction={onAction} fill />
      ))}
    </div>
  );
}
