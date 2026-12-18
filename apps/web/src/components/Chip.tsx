import type { ReactNode } from 'react';

interface ChipProps {
  children: ReactNode;
  /** Filter chips toggle; without `onToggle` the chip is a static tag. */
  selected?: boolean;
  onToggle?: () => void;
  count?: number;
}

/**
 * Chips: a filter chip (toggle button, `aria-pressed`) or a static tag chip.
 * A filter chip's visible face is a compact pill (`--radius-pill`); a static
 * tag chip keeps the small tag radius (`--radius-sm`). Selected is ink with
 * surface text, otherwise surface with a 1px border and a muted count. The
 * button's hit area is 44px tall.
 */
export function Chip({ children, selected = false, onToggle, count }: ChipProps) {
  const face = `inline-flex items-center gap-1.5 ${
    onToggle ? 'rounded-pill' : 'rounded-sm'
  } border border-solid px-2.5 py-1 type-ui ${
    selected ? 'border-ink bg-ink text-surface' : 'border-border bg-surface text-ink'
  }`;
  const counter = count !== undefined && (
    <span className={selected ? 'text-surface' : 'text-muted'}>{count}</span>
  );
  if (!onToggle) {
    return (
      <span className={face}>
        {children}
        {counter}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className="inline-flex min-h-11 min-w-11 cursor-pointer justify-center items-center border-0 bg-transparent p-0"
    >
      <span className={face}>
        {children}
        {counter}
      </span>
    </button>
  );
}

/** A tag chip in org syntax colours (`:tag:` on notes). */
export function TagChip({ tag }: { tag: string }) {
  return (
    <span className="inline-flex items-center rounded-sm bg-sunken px-1.5 py-0.5 font-code fs-13 text-org-tag">
      :{tag}:
    </span>
  );
}
