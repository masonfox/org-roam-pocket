import type { TemplateKind } from '@org-roam-pocket/org';
import type { NotesApi } from '../../api/client';
import { useOnline } from '../../api/useOnline';
import { TemplateCards, TitleStep } from '../../create/CreateFlow';
import type { Created } from '../../create/useCreateNote';
import type { StatusUpdate } from '../../sync/status';

/**
 * New (task 8.2): the four template cards and the journal shortcut
 * (`#/new`, optionally `?title=` from Find's "Create note").
 */
export function NewScreen({ onChoose }: { onChoose: (kind: TemplateKind) => void }) {
  const online = useOnline();
  return (
    <>
      <p className="type-ui m-0 text-muted">Pick a template.</p>
      <TemplateCards online={online} onChoose={onChoose} journal />
    </>
  );
}

interface NewTitleScreenProps {
  api: NotesApi;
  kind: TemplateKind;
  title: string;
  onStatus: (s: StatusUpdate) => void;
  onCreated: (note: Created) => void;
  onOpenExisting: (id: string) => void;
  onBack: () => void;
}

/** New, title step (`#/new/<template>?title=`): title, preview, Create. */
export function NewTitleScreen({ kind, title, ...rest }: NewTitleScreenProps) {
  const online = useOnline();
  return <TitleStep key={kind} kind={kind} initialTitle={title} online={online} {...rest} />;
}
