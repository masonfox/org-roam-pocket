import type { ReactNode } from 'react';

interface EmptyStateProps {
  /** A plain sentence saying why the screen is empty. */
  message: string;
  /** Optional second line. */
  detail?: string;
  /** The next useful action (usually one Button). */
  action?: ReactNode;
  /**
   * The whole screen is this state (a note that cannot be shown): the message
   * is the page's h1, same look (batch 13, heading order).
   */
  heading?: boolean;
}

/** One empty state for Today, Find, MOC lists and Linked-from (app-shell spec, "Empty states"). */
export function EmptyState({ message, detail, action, heading }: EmptyStateProps) {
  const Message = heading ? 'h1' : 'p';
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg bg-sunken px-6 py-8 text-center">
      <Message className="type-body m-0 text-ink">{message}</Message>
      {detail && <p className="type-ui m-0 text-muted">{detail}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
