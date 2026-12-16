/**
 * The shell's one sync status with an explicit owner (review rounds 2 and 3).
 * Any writer may `set` it; a create, which only shows a passing Saving on top
 * of someone else's state, `claim`s it instead and learns, when it ends, what
 * the status was before and whether anyone has written since. No side effects
 * in state updaters and no reliance on object identity: the owner keeps the
 * current value itself and a claim is a numbered token.
 *
 * There is at most one claim at a time (review M): while one is open, `claim`
 * returns null and the caller refuses its create, so a second create can never
 * take the first one's Saving for the status to put back.
 */
import type { StatusUpdate, SyncStatus } from './status';

/** A claim on the status, open from `claim` until its `set` or `end`. */
export interface StatusClaim {
  /** The status shown when the claim was made. */
  readonly before: SyncStatus;
  /** True while nobody has written the status since the claim. */
  owned(): boolean;
  /** Writes the status and closes the claim. */
  set(status: SyncStatus): void;
  /** Closes the claim without writing (someone else's status stays). */
  end(): void;
}

/** Claims the status showing `status`, or null while another claim is open. */
export type ClaimStatus = (status: SyncStatus) => StatusClaim | null;

export interface StatusOwner {
  current(): SyncStatus;
  /** A plain write (a value, or a function of the current value); takes ownership from any claim. */
  set(update: StatusUpdate): void;
  claim: ClaimStatus;
}

/** `apply` shows a value (the shell's React state setter). */
export function statusOwner(apply: (s: SyncStatus) => void, initial: SyncStatus): StatusOwner {
  let current = initial;
  /** The token whose write is showing (0: a plain write). */
  let owner = 0;
  /** The open claim's token (0: none). */
  let open = 0;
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
      if (open !== 0) return null;
      const token = ++tokens;
      const before = current;
      write(status);
      owner = token;
      open = token;
      const close = () => {
        if (open === token) open = 0;
      };
      return {
        before,
        owned: () => owner === token,
        set: (s) => {
          if (open !== token) return;
          close();
          write(s);
        },
        end: close,
      };
    },
  };
}
