import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons';

interface EmptyStateProps {
  /** A plain sentence saying why the screen is empty. */
  message: ReactNode;
  /** Optional second line. */
  detail?: ReactNode;
  /** The next useful action (usually one Button, or a row of them). */
  action?: ReactNode;
  /** A 30px line icon above the message (the empty day's document). */
  icon?: IconName;
  /**
   * The whole screen is this state (a note that cannot be shown): the message
   * is the page's h1, same look (batch 13, heading order).
   */
  heading?: boolean;
}

/**
 * One empty state for Today, Find, MOC lists and Linked-from (app-shell spec,
 * "Empty states"). Left aligned on the page, no card (conformance C13): an
 * optional icon, the message in the reading face at about 23/600, the detail in
 * the body face, muted, then the actions.
 */
export function EmptyState({ message, detail, action, icon, heading }: EmptyStateProps) {
  const Message = heading ? 'h1' : 'p';
  return (
    <div
      data-empty-state
      className="flex flex-col items-start gap-(--space-3) py-(--space-2) text-left"
    >
      {icon && <Icon name={icon} size={30} className="text-muted" />}
      <Message className="type-title-sm m-0 fs-23 text-ink wrap-anywhere">{message}</Message>
      {detail && <p className="type-body m-0 text-muted wrap-anywhere">{detail}</p>}
      {action && <div className="mt-(--space-1) w-full">{action}</div>}
    </div>
  );
}
