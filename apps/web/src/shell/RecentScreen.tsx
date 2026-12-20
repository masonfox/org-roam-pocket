import { EmptyState } from '../components/EmptyState';
import type { NoteSummary } from '../read/lookup';
import { RecentList } from './RecentList';

export const RECENT_EMPTY = 'Nothing opened yet';

/**
 * The Recent tab (phones and iPad portrait): the sidebar's Recent list as a
 * screen. The shell draws its "Recent" eyebrow; there is no heading here.
 */
export function RecentScreen({ recent }: { recent: readonly NoteSummary[] }) {
  if (recent.length === 0) {
    return (
      <div data-recent-screen>
        <EmptyState message={RECENT_EMPTY} detail="Notes you open show up here." />
      </div>
    );
  }
  return (
    <section data-recent-screen aria-label="Recent notes">
      <RecentList recent={recent} />
    </section>
  );
}
