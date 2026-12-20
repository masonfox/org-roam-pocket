import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from './icons';

/**
 * Quiet icon buttons on one pill (Mason, 2026-12-19, "depth"; mockup v3).
 *
 * `IconButtonGroup` is the pill: one 88 by 28 px pill (plus its 1 px border)
 * in `--raised` with the soft `--pill-shadow` of the theme, holding two or
 * more `IconButton`s. Each `IconButton` is its own real button with its own
 * label and handler: a 44 px wide, 44 px tall half of the pill, sticking out
 * 7 px above and below it so the target stays 44 px tall. The icon stays
 * muted. A 1 px hairline divider sits on the left edge of every button after
 * the first.
 *
 * Hit geometry: the halves sit side by side with no overlap, so a tap in one
 * half never reaches the other control. The divider is the left edge of the
 * button on its right, so it belongs to that button.
 */
export const ICON_BUTTON_BOX = 44;

const GROUP =
  'relative isolate ml-1.5 inline-flex h-[30px] shrink-0 items-center rounded-pill border border-solid border-border bg-raised align-middle shadow-[var(--pill-shadow)]';

/**
 * The first and last half round off the pill's ends so the 2 px focus outline
 * follows them. A border radius clips a box's own corners out of hit-testing,
 * so an invisible `::after` covers the whole 44 by 44 px box: every pixel of
 * it is a hit on this button.
 */
const BUTTON =
  'relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 -my-2 text-muted hover:text-ink disabled:cursor-default disabled:opacity-40 ' +
  "not-first:before:absolute not-first:before:inset-y-[13px] not-first:before:left-0 not-first:before:w-px not-first:before:bg-border not-first:before:content-[''] " +
  "first:rounded-l-pill last:rounded-r-pill after:absolute after:inset-0 after:content-[''] " +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

/**
 * Ghost row actions (Today's redesign, Mason 2026-12-20, supersedes the pill
 * on Today): `RowActions` is a fixed right-hand column holding two or more
 * `RowAction`s. No pill, border or fill: the icon alone at about 55% opacity,
 * each action a real 44 by 44 px button with a 4 px gap between neighbours.
 * `dimmed` (another edit is open) takes the whole column down further.
 */
export function RowActions({
  dimmed = false,
  className = '',
  children,
  ...rest
}: IconButtonGroupProps) {
  return (
    <span
      data-icon-button-group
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

/** One ghost action of `RowActions`: a 44 by 44 px button, the icon centred. */
export function RowAction({
  icon,
  size = 20,
  className = '',
  type = 'button',
  ...rest
}: IconButtonProps) {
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

interface IconButtonGroupProps {
  /** The whole pill dims with its row (another edit is open), shadow included. */
  dimmed?: boolean;
  className?: string;
  children: ReactNode;
}

export function IconButtonGroup({
  dimmed = false,
  className = '',
  children,
  ...rest
}: IconButtonGroupProps) {
  return (
    <span
      data-icon-button-group
      data-dimmed={dimmed ? 'true' : undefined}
      className={`${GROUP} ${dimmed ? 'opacity-55 [&>button:disabled]:opacity-100' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Required: the icon is the only content. */
  'aria-label': string;
  size?: number;
}

/** One half of an `IconButtonGroup`: a 44 by 44 px button with the icon centred. */
export function IconButton({
  icon,
  size = 16,
  className = '',
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button type={type} data-icon-button className={`${BUTTON} ${className}`.trim()} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}
