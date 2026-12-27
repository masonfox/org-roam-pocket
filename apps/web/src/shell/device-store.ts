/** Values that belong to this device (localStorage), read synchronously so the first paint is right. */

const listeners = new Set<() => void>();
/** What was last set here: it still applies when storage is blocked or full. */
const session = new Map<string, string | null>();

export function deviceRead(key: string): string | null {
  const set = session.get(key);
  if (set !== undefined) return set;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function deviceWrite(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    session.delete(key);
  } catch {
    session.set(key, value);
  }
  for (const listener of listeners) listener();
}

export function deviceSubscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab of this device changed it.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
