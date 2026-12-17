/**
 * Batch 12: the link picker restricted for MOC linking (a lazy chunk: the
 * read view's first paint does not load it). "Link to MOC" and "Choose a
 * different MOC" offer only MOC-tagged notes and the root note (spec "Picker
 * restriction"); "Add a note to this map" offers every file note. The current
 * note is offered too, so picking it says "A note can't be its own MOC".
 */
import { useCallback, useMemo } from 'react';
import type { IndexNode } from '../api/client';
import { LinkPicker } from '../editor/LinkPicker';
import type { Viewed } from '../read/recent';
import { canParent, isFileNote, parentRows, recentNoteRows } from './moc-model';

export const PICK_PARENT_TITLE = 'Link to MOC';
export const PICK_NOTE_TITLE = 'Add a note to this map';
export const PARENTS_LABEL = 'Maps of content';
export const RECENT_LABEL = 'Recent';

export interface MocPickerProps {
  /** `parent`: choose this note's MOC; `add`: choose a note for this map. */
  mode: 'parent' | 'add' | null;
  nodes: readonly IndexNode[] | null;
  rootId: string | null;
  /** The note on screen (the map, in `add` mode). */
  noteId: string;
  viewed: readonly Viewed[];
  indexError?: boolean;
  onRetryIndex?: () => void;
  onPick: (node: IndexNode) => void;
  onClose: () => void;
}

export default function MocPicker({
  mode,
  nodes,
  rootId,
  noteId,
  viewed,
  indexError = false,
  onRetryIndex,
  onPick,
  onClose,
}: MocPickerProps) {
  const only = useCallback(
    (n: IndexNode) => (mode === 'parent' ? canParent(n, rootId) : isFileNote(n)),
    [mode, rootId],
  );
  const related = useMemo(() => {
    if (!nodes) return [];
    return mode === 'parent' ? parentRows(nodes, rootId) : recentNoteRows(nodes, viewed, noteId);
  }, [mode, nodes, rootId, viewed, noteId]);
  return (
    <LinkPicker
      open={mode !== null}
      nodes={nodes}
      indexError={indexError}
      {...(onRetryIndex ? { onRetryIndex } : {})}
      related={related}
      title={mode === 'add' ? PICK_NOTE_TITLE : PICK_PARENT_TITLE}
      only={only}
      relatedLabel={mode === 'add' ? RECENT_LABEL : PARENTS_LABEL}
      allowCreate={false}
      chips={mode === 'add'}
      onPick={() => undefined}
      onPickNode={onPick}
      onClose={onClose}
    />
  );
}
