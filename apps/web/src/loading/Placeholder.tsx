/**
 * Placeholders and the status region (design.md D9, loading-feedback spec
 * "Static themed placeholders", "Waits are accessible"): plain shapes in the
 * theme's own tokens, no animation, hidden from assistive technology; one
 * always-mounted status element a screen reader announces once, filled only
 * when a wait reaches its 2 s step (`useWait` returning `'status'`).
 */
import type { ReactNode } from 'react';

export type PlaceholderVariant = 'note' | 'day' | 'tasks' | 'results' | 'rows';

const BLOCK = 'rounded-md border border-solid border-border bg-sunken';

function Bar({ className = '' }: { className?: string }) {
  return <div className={`${BLOCK} ${className}`} />;
}

function NoteBody({ lines = 5 }: { lines?: number }) {
  const widths = ['w-full', 'w-full', 'w-5/6', 'w-full', 'w-2/3', 'w-full', 'w-3/4'];
  return (
    <div className="mt-4 flex flex-col gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <Bar key={i} className={`h-4 ${widths[i % widths.length]}`} />
      ))}
    </div>
  );
}

function RowGroup({ groups = 2, rows = 3 }: { groups?: number; rows?: number }) {
  return (
    <div className="mt-4 flex flex-col gap-4">
      {Array.from({ length: groups }, (_, g) => (
        <div key={g} className="flex flex-col gap-2">
          <Bar className="h-4 w-1/4" />
          {Array.from({ length: rows }, (_, r) => (
            <Bar key={r} className="h-10 w-full" />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The shape of a screen's content while it loads: `note`/`day` a title and
 * paragraph lines, `tasks` grouped rows under a group heading, `results` and
 * `rows` flat lists (search results and simple pickers). Known real parts
 * (the screen's own header) are drawn for real by the caller, never here.
 */
export function Placeholder({
  variant,
  rows = 4,
  className = '',
}: {
  variant: PlaceholderVariant;
  /** Row count for `results`/`rows`; ignored by `note`/`day`/`tasks`. */
  rows?: number;
  className?: string;
}) {
  return (
    <div aria-hidden="true" data-placeholder={variant} className={className}>
      {variant === 'note' && (
        <>
          <Bar className="h-6 w-2/3" />
          <NoteBody />
        </>
      )}
      {variant === 'day' && (
        <>
          <Bar className="h-4 w-1/3" />
          <Bar className="mt-2 h-6 w-1/2" />
          <NoteBody lines={4} />
        </>
      )}
      {variant === 'tasks' && <RowGroup />}
      {(variant === 'results' || variant === 'rows') && (
        <div className="mt-2 flex flex-col gap-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Bar className="h-4 w-2/3" />
              {variant === 'results' && <Bar className="h-3 w-1/3" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Marks the region a placeholder or status sits in as busy (loading-feedback "accessible"). */
export function WaitRegion({
  busy,
  className,
  children,
}: {
  busy: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div aria-busy={busy} className={className}>
      {children}
    </div>
  );
}

/**
 * The one status line for a wait: always mounted (so a screen reader has
 * somewhere to pick up the announcement), filled only when `show` is true
 * (the wait clock's `status` step) and empty otherwise.
 */
export function WaitStatus({ show, text }: { show: boolean; text: string }) {
  return (
    <p role="status" data-wait-status className="sr-only">
      {show ? text : ''}
    </p>
  );
}
