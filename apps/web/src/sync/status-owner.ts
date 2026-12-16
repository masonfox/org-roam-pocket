/**
 * The shell's one sync status with an explicit owner (review round 2). Any
 * writer may `set` it; a writer that only shows a passing state on top of
 * someone else's (a create's Saving) `claim`s it instead and learns, when it
 * ends, what the status was before and whether anyone has written since. No
 * side effects in state updaters and no reliance on object identity: the
 * owner keeps the current value itself and a claim is a numbered token.
 */
import { isActionable, type StatusUpdate, type SyncStatus } from './status';

/** A claim on the status, from `claim` until another write or the claim's own `set`. */
export interface StatusClaim {
  /** The status shown when the claim was made. */
  readonly before: SyncStatus;
  /** True while nobody has written the status since the claim. */
  owned(): boolean;
  /** Writes the status (ends the claim). */
  set(status: SyncStatus): void;
}

export type ClaimStatus = (status: SyncStatus) => StatusClaim;

export interface StatusOwner {
  current(): SyncStatus;
  /** A plain write (a value, or a function of the current value); ends any claim. */
  set(update: StatusUpdate): void;
  claim: ClaimStatus;
}

/** `apply` shows a value (the shell's React state setter). */
export function statusOwner(apply: (s: SyncStatus) => void, initial: SyncStatus): StatusOwner {
  let current = initial;
  let owner = 0;
  let tokens = 0;
  const write = (s: SyncStatus) => {
    owner = 0;
    current = s;
    apply(s);
  };
  return {
    current: () => current,
    set: (update) => write(typeof update === 'function' ? update(current) : update),
    claim(status) {
      const token = ++tokens;
      const before = current;
      write(status);
      owner = token;
      return { before, owned: () => owner === token, set: write };
    },
  };
}

/**
 * States more urgent than Saved that a passing write must not hide: work
 * still queued, a commit not pushed, a conflict.
 */
export function isUrgent(status: SyncStatus): boolean {
  return isActionable(status) || status.kind === 'queued';
}
