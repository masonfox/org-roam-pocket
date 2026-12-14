import { useState } from 'react';
import { SAMPLE_RECENT } from './sample/sample-notes';
import { AppShell } from './shell/AppShell';
import { FindScreen } from './shell/screens/FindScreen';
import { MoreScreen } from './shell/screens/MoreScreen';
import { NewScreen } from './shell/screens/NewScreen';
import { TodayScreen } from './shell/screens/TodayScreen';
import { useHashRoute } from './shell/useHashRoute';
import type { SyncStatus } from './sync/status';

export function App() {
  const [route, navigate] = useHashRoute();
  // Static until the sync state machine lands (batch 10).
  const [status] = useState<SyncStatus>({ kind: 'saved' });
  return (
    <AppShell route={route} onNavigate={navigate} status={status} recent={SAMPLE_RECENT}>
      {route === 'today' && (
        <TodayScreen now={new Date()} recent={SAMPLE_RECENT} onAdd={() => undefined} />
      )}
      {route === 'find' && <FindScreen recent={SAMPLE_RECENT} />}
      {route === 'new' && <NewScreen />}
      {route === 'more' && <MoreScreen status={status} />}
    </AppShell>
  );
}
