/**
 * A confirmed push (review round 1, JD): the server reports no unpushed
 * commit left, so every commit a save answered 202 for is on the remote.
 * Each live save flow reconciles the version it committed (see
 * SaveController.pushConfirmed): it is Saved again when nothing was typed
 * since, and stays as it is otherwise. Module level, like pending-saves.
 */

/** A writer's reconciliation: true when it still owes a save afterwards. */
type Listener = () => boolean;

const listeners = new Set<Listener>();

/** Registers a writer; the returned function unregisters it. */
export function onPushConfirmed(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tells every writer; true when one still owes a save (newer typing, a device-only draft). */
export function confirmPushed(): boolean {
  let owed = false;
  for (const fn of [...listeners]) if (fn()) owed = true;
  return owed;
}
