import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';

/** Shown under the create actions while creating from a missing link is not built (batch 8). */
export const CREATE_LATER = 'Creating notes from a missing link arrives in a later build.';
/** Spec wording when the device is offline (read-view "Missing roam link", "Offline"). */
export const CREATE_OFFLINE = 'Creating notes needs a connection';

interface MissingLinkSheetProps {
  /** The missing `roam:` title, or null when the sheet is closed. */
  title: string | null;
  online: boolean;
  onClose: () => void;
}

/**
 * The missing-link sheet (task 4.3): names the missing title and offers
 * "Create as Note (permanent)", "Choose a template…" and "Cancel". Both create
 * actions are disabled stubs until note creation lands (batch 8, task 8.4),
 * and disabled with "Creating notes needs a connection" while offline.
 */
export function MissingLinkSheet({ title, online, onClose }: MissingLinkSheetProps) {
  return (
    <Sheet open={title !== null} onClose={onClose} title={`“${title ?? ''}” doesn't exist yet`}>
      <p className="type-ui m-0 mb-4 text-muted">
        No note has this title or alias. Create it to turn this link into a real one.
      </p>
      <div className="flex flex-col gap-2">
        <Button variant="primary" block disabled aria-describedby="missing-link-why">
          Create as Note (permanent)
        </Button>
        <Button variant="secondary" block disabled aria-describedby="missing-link-why">
          Choose a template…
        </Button>
        <p id="missing-link-why" data-why className="type-ui m-0 text-muted">
          {online ? CREATE_LATER : CREATE_OFFLINE}
        </p>
        <Button variant="quiet" block onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Sheet>
  );
}
