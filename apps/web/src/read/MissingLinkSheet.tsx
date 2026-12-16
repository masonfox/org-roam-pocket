import { titleProblem, TITLE_PROBLEMS, wallClockOf } from '@org-roam-pocket/org';
import { useState } from 'react';
import type { NotesApi } from '../api/client';
import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';
import { CreateFlow } from '../create/CreateFlow';
import { useCreateNote, type Created } from '../create/useCreateNote';
import type { StatusUpdate } from '../sync/status';

/** Spec wording when the device is offline (read-view "Missing roam link", "Offline"). */
export const CREATE_OFFLINE = 'Creating notes needs a connection';
/** The note's text on screen is not yet the server's (a save on the way out is settling). */
export const CREATE_WAIT_SAVE = 'This note is still saving. Try again in a moment.';

/** The tapped `roam:` link: its title, its text as written and its place in render order. */
export interface MissingRoamLink {
  title: string;
  raw: string;
  ordinal: number;
}

interface MissingLinkSheetProps {
  /** The tapped missing link, or null when the sheet is closed. */
  link: MissingRoamLink | null;
  online: boolean;
  api: NotesApi;
  /** The note holding the link, at the revision its shown text came from; null while saving. */
  source: { id: string; rev: string } | null;
  onStatus?: ((s: StatusUpdate) => void) | undefined;
  /** The note exists and the link was rewritten: open the new note. */
  onCreated: (note: Created) => void;
  /** Open an existing note (the one that already has the file name). */
  onOpen: (id: string) => void;
  onClose: () => void;
  /** Device-local clock; injectable for tests. */
  now?: () => Date;
}

/**
 * The missing-link sheet (tasks 4.3 and 8.4): names the missing title and
 * offers "Create as Note (permanent)", "Choose a template…" and "Cancel".
 * Creating also rewrites the tapped `roam:` link as an id link to the new
 * note, in the same commit. Offline both create actions are disabled with
 * "Creating notes needs a connection".
 */
export function MissingLinkSheet(props: MissingLinkSheetProps) {
  const { link, onClose } = props;
  return (
    <Sheet
      open={link !== null}
      onClose={onClose}
      title={`“${link?.title ?? ''}” doesn't exist yet`}
    >
      {/* A new body per tapped link: no step or message carries over. */}
      {link && <MissingLinkBody key={`${link.ordinal}\u0000${link.raw}`} {...props} link={link} />}
    </Sheet>
  );
}

function MissingLinkBody({
  link,
  online,
  api,
  source,
  onStatus,
  onCreated,
  onOpen,
  onClose,
  now = () => new Date(),
}: MissingLinkSheetProps & { link: MissingRoamLink }) {
  const [choosing, setChoosing] = useState(false);
  const { state, create } = useCreateNote(api, onStatus, onCreated);
  const roam = source
    ? { sourceId: source.id, baseRev: source.rev, ordinal: link.ordinal, raw: link.raw }
    : undefined;
  const problem = titleProblem('note', link.title);
  const why = !online
    ? CREATE_OFFLINE
    : !source
      ? CREATE_WAIT_SAVE
      : problem
        ? TITLE_PROBLEMS[problem]
        : null;
  const pending = state.kind === 'pending';

  if (choosing && roam) {
    return (
      <CreateFlow
        api={api}
        initialTitle={link.title}
        online={online}
        onStatus={onStatus}
        onCreated={onCreated}
        onOpenExisting={onOpen}
        roam={roam}
        now={now}
      />
    );
  }
  return (
    <>
      <p className="type-ui m-0 mb-4 text-muted">
        No note has this title or alias. Create it to turn this link into a real one.
      </p>
      <div className="flex flex-col gap-2">
        <Button
          variant="primary"
          block
          disabled={why !== null || pending}
          aria-describedby={why ? 'missing-link-why' : undefined}
          onClick={() => {
            if (roam)
              void create({ kind: 'note', title: link.title, now: wallClockOf(now()), roam });
          }}
        >
          {pending ? 'Creating…' : 'Create as Note (permanent)'}
        </Button>
        <Button
          variant="secondary"
          block
          disabled={!online || !source || pending}
          aria-describedby={!online || !source ? 'missing-link-why' : undefined}
          onClick={() => setChoosing(true)}
        >
          Choose a template…
        </Button>
        {why && (
          <p id="missing-link-why" data-why className="type-ui m-0 text-muted">
            {why}
          </p>
        )}
        {state.kind === 'exists' && (
          <div role="alert" data-duplicate className="flex flex-col gap-2">
            <p className="type-ui m-0 text-ink">
              {state.existing
                ? `“${state.existing.title}” already has this file name (${state.path}). Nothing was created.`
                : `A file named ${state.path} already exists. Nothing was created.`}
            </p>
            {state.existing && (
              <Button block onClick={() => state.existing && onOpen(state.existing.id)}>
                Open “{state.existing.title}”
              </Button>
            )}
          </div>
        )}
        {state.kind === 'error' && (
          <p role="alert" className="type-ui m-0 text-status-error">
            {state.message}
          </p>
        )}
        <Button variant="quiet" block onClick={onClose}>
          Cancel
        </Button>
      </div>
    </>
  );
}
