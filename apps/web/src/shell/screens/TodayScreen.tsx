import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Icon } from '../../components/icons';
import { ListRow, RowList } from '../../components/ListRow';
import type { NoteSummary } from '../../read/lookup';

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

interface TodayScreenProps {
  now: Date;
  recent: readonly NoteSummary[];
  /** Opens a recent note (rows with an `href`). */
  onOpen?: (id: string) => void;
}

/**
 * Today (placeholder until batch 9 builds the journal): the device-local date,
 * the empty state and the "Add to today" floating action on phones. Add to
 * today stays visible but disabled until the journal flow lands (batch 9).
 */
export function TodayScreen({ now, recent, onOpen }: TodayScreenProps) {
  return (
    <>
      <p className="type-label m-0 text-muted uppercase">Journal</p>
      <p className="type-display mt-1 mb-6 text-ink">{DATE_FORMAT.format(now)}</p>
      <EmptyState
        message="Nothing written today yet."
        detail="Adding to today's journal arrives in a later build."
        action={
          // Phones use the floating action below instead.
          <div className="hidden lg:block">
            <Button variant="primary" disabled>
              Add to today
            </Button>
          </div>
        }
      />
      <RowList label="Recently edited">
        {recent.slice(0, 3).map((n) => (
          <ListRow
            key={n.key}
            title={n.title}
            type={n.type}
            {...(n.href && onOpen ? { onSelect: () => onOpen(n.key) } : {})}
          />
        ))}
      </RowList>
      <button
        type="button"
        disabled
        className="fixed right-[max(16px,env(safe-area-inset-right))] bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+16px)] z-10 inline-flex min-h-14 cursor-pointer items-center gap-2 rounded-full border-0 bg-accent px-5 type-ui text-on-accent shadow-sheet disabled:cursor-not-allowed disabled:opacity-50 lg:hidden"
      >
        <Icon name="new" size={22} />
        Add to today
      </button>
    </>
  );
}
