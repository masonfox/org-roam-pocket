import type { ReactNode } from 'react';

interface EmptyStateProps {
  /** A plain sentence saying why the screen is empty. */
  message: string;
  /** Optional second line. */
  detail?: string;
  /** The next useful action (usually one Button). */
  action?: ReactNode;
}

/** One empty state for Today, Find, MOC lists and Linked-from (app-shell spec, "Empty states"). */
export function EmptyState({ message, detail, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg bg-sunken px-6 py-8 text-center">
      <p className="type-body m-0 text-ink">{message}</p>
      {detail && <p className="type-ui m-0 text-muted">{detail}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
