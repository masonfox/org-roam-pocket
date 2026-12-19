import type { ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './icons';

/**
 * The pill icon button (Mason, 2026-12-19, "depth"): a 44 by 44 px hit box
 * holding a 32 by 26 px pill (`--radius-pill`) in `--raised`, with a 1 px
 * `--border` and the soft `--pill-shadow` of the theme. The icon stays muted.
 * The pill is drawn by `::before` and is what the focus ring follows.
 *
 * Hit geometry: two controls in a row overlap by 6 px (`follow`), and the later
 * one is on top there. Each pill sits inside its own box, so a tap on a pill
 * always reaches that pill's control and the pills never touch.
 */
export const ICON_BUTTON_BOX = 44;
export const ICON_BUTTON_OVERLAP = 6;

const BASE =
  'relative isolate inline-flex size-11 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-muted hover:text-ink disabled:cursor-default disabled:opacity-40 ' +
  "before:absolute before:left-1.5 before:top-1/2 before:-z-10 before:h-[26px] before:w-8 before:-translate-y-1/2 before:rounded-pill before:border before:border-border before:bg-raised before:shadow-[var(--pill-shadow)] before:content-[''] " +
  'focus-visible:outline-none focus-visible:before:outline-2 focus-visible:before:outline-offset-2 focus-visible:before:outline-accent';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Required: the icon is the only content. */
  'aria-label': string;
  /** `follow`: the second control of a row, over the first one's box by 6 px. */
  position?: 'lead' | 'follow';
  size?: number;
}

export function IconButton({
  icon,
  position = 'lead',
  size = 16,
  className = '',
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      data-icon-button={position}
      className={`${BASE} ${position === 'follow' ? '-ml-1.5' : ''} ${className}`.trim()}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
