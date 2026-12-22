import { useSyncExternalStore } from 'react';

/** Tailwind's `lg`, where the sidebar replaces the tab bar. */
export const WIDE_QUERY = '(min-width: 64rem)';

const query = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY) : null;

function subscribe(onChange: () => void): () => void {
  const q = query();
  q?.addEventListener('change', onChange);
  return () => q?.removeEventListener('change', onChange);
}

/** True at 1024px and above, kept current as the window resizes. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => query()?.matches ?? false);
}
