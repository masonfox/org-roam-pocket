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
 * The halves are plain rectangles, so every pixel of the 44 by 44 px box is a
 * hit (a radius would clip the corners out of hit-testing). The focus ring is
 * drawn by `::after` over the half of the pill, rounded at the pill's ends.
 */
const BUTTON =
  'relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 -my-2 text-muted hover:text-ink disabled:cursor-default disabled:opacity-40 ' +
  "not-first:before:absolute not-first:before:inset-y-[13px] not-first:before:left-0 not-first:before:w-px not-first:before:bg-border not-first:before:content-[''] " +
  "focus-visible:outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-x-0 focus-visible:after:inset-y-2 focus-visible:after:border-2 focus-visible:after:border-solid focus-visible:after:border-accent focus-visible:after:content-[''] first:after:rounded-l-pill last:after:rounded-r-pill";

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
