import type { ButtonHTMLAttributes, ComponentPropsWithoutRef, Ref, ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/**
 * Ghost row actions (Today's redesign, Mason 2026-12-20; also the note view's
 * heading controls, which the pill no longer serves): `RowActions` is a fixed right-hand column holding two or more
 * `RowAction`s. No pill, border or fill: the icon alone at about 55% opacity,
 * each action a real 44 by 44 px button with a 4 px gap between neighbours.
 * `dimmed` (another edit is open) takes the whole column down further.
 */
export function RowActions({ dimmed = false, className = '', children, ...rest }: RowActionsProps) {
  return (
    <span
      data-row-actions
      data-dimmed={dimmed ? 'true' : undefined}
      className={`ml-auto inline-flex shrink-0 items-center gap-1 ${dimmed ? 'opacity-60' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}

const ROW_ACTION =
  // A border radius clips a box's corners out of hit-testing: an invisible ::after covers the whole 44 by 44 px box.
  "relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted opacity-55 after:absolute after:inset-0 after:content-[''] hover:text-ink hover:opacity-100 focus-visible:opacity-100 disabled:cursor-default disabled:opacity-35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
/** The 44 by 44 px ghost look of a `RowAction`, for a control that isn't one
 * (section-actions' desktop `⋯`: `OverflowMenu`'s own trigger otherwise). */
export { ROW_ACTION };

/** One ghost action of `RowActions`: a 44 by 44 px button, the icon centred. */
export function RowAction({
  icon,
  size = 20,
  className = '',
  type = 'button',
  ...rest
}: RowActionProps) {
  return (
    <button
      type={type}
      data-icon-button
      data-row-action
      className={`${ROW_ACTION} ${className}`.trim()}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

interface RowActionsProps extends ComponentPropsWithoutRef<'span'> {
  /** The whole column dims (another edit is open). */
  dimmed?: boolean;
  className?: string;
  children: ReactNode;
}

interface RowActionProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Required: the icon is the only content. */
  'aria-label': string;
  size?: number;
  ref?: Ref<HTMLButtonElement>;
}
