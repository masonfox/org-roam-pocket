import { Sheet } from '../components/Sheet';

interface LinkPlaceholderProps {
  open: boolean;
  /** Text typed after `[[` so far: the picker's would-be initial query. */
  query?: string;
  onClose: () => void;
}

/**
 * Stand-in for the link picker (batch 7), opened by the Link button, `Mod-k`
 * and typing `[[`. Shows the would-be query so the hand-off point is visible.
 */
export function LinkPlaceholder({ open, query = '', onClose }: LinkPlaceholderProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Insert link">
      <p className="type-body m-0 text-ink">Link picker arrives in batch 7</p>
      <p className="type-ui mt-2 mb-0 text-muted">
        Query:{' '}
        {query ? (
          <code data-testid="link-query" className="font-code text-ink">
            {query}
          </code>
        ) : (
          <span data-testid="link-query">(empty)</span>
        )}
      </p>
    </Sheet>
  );
}
