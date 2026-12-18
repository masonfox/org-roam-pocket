import type { TemplateKind } from '@org-roam-pocket/org';
import type { NotesApi } from '../../api/client';
import { useOnline } from '../../api/useOnline';
import { TemplateCards, TitleStep } from '../../create/CreateFlow';
import type { Created } from '../../create/useCreateNote';
import type { ClaimStatus } from '../../sync/status-owner';

/**
 * New (task 8.2): "Choose a template", the four template cards (C34) and the journal shortcut
 * (`#/new`, optionally `?title=` from Find's "Create note").
 */
export function NewScreen({
  onChoose,
  onJournal,
}: {
  onChoose: (kind: TemplateKind) => void;
  /** "Or add a topic to today's journal": Today with the new-topic field open (batch 9). */
  onJournal: () => void;
}) {
  const online = useOnline();
  return (
    <>
      {/* The display title under the NEW NOTE eyebrow (the page's h1, C34). */}
      <h2 data-display-title className="type-display m-0 mt-1 mb-5 text-ink">
        Choose a template
      </h2>
      <TemplateCards online={online} onChoose={onChoose} onJournal={onJournal} />
    </>
  );
}

interface NewTitleScreenProps {
  api: NotesApi;
  kind: TemplateKind;
  title: string;
  claimStatus: ClaimStatus;
  onCreated: (note: Created) => void;
  onOpenExisting: (id: string) => void;
  onBack: () => void;
}

/** New, title step (`#/new/<template>?title=`): title, preview, Create. */
export function NewTitleScreen({ kind, title, ...rest }: NewTitleScreenProps) {
  const online = useOnline();
  return <TitleStep key={kind} kind={kind} initialTitle={title} online={online} {...rest} />;
}
