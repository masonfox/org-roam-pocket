/**
 * "Merge by hand" (batch 10, task 10.2; design D6): the editor's own
 * CodeMirror setup (line separator `\n` only, so CRLF and mixed line breaks
 * survive byte for byte) on the text with both versions inside marker lines.
 * Done stays disabled while any marker line (`<<<<<<<`, `=======`,
 * `>>>>>>>`) remains, so markers cannot be committed; the server refuses
 * them too. Loaded lazily, like the editor.
 */
import { EditorView } from '@codemirror/view';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { createEditorState } from '../editor/setup';
import { hasMarkers } from './conflict-text';

export interface MergeEditorProps {
  title: string;
  initial: string;
  busy: boolean;
  /** Offline (batch 11): Done waits for a connection; the text stays here. */
  offline?: boolean;
  error: string | null;
  onDone: (text: string) => void;
  onCancel: () => void;
}

export const MARKERS_LEFT =
  'Remove every conflict marker line (<<<<<<<, =======, >>>>>>>) to finish.';

export default function MergeEditor({
  title,
  initial,
  busy,
  offline = false,
  error,
  onDone,
  onCancel,
}: MergeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [text, setText] = useState(initial);
  const hintId = useId();
  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      state: createEditorState(initial, { onChange: setText }),
      parent: host.current,
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The editor is made once, from the first text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const markers = hasMarkers(text);
  return (
    <section aria-label={`Merge by hand: ${title}`} className="flex flex-col gap-3">
      <h1 className="type-display m-0 text-ink">{title}</h1>
      <p className="type-ui m-0 text-muted">
        Both versions are in the text between marker lines. Keep what you want, delete the rest and
        the marker lines, then tap Done.
      </p>
      <div
        ref={host}
        data-merge-editor
        className="rounded-md border border-solid border-border px-3"
      />
      <p id={hintId} role="status" className="type-ui m-0 text-muted">
        {markers ? MARKERS_LEFT : 'No marker lines left.'}
      </p>
      {error && (
        <p role="alert" className="type-ui m-0 text-status-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={markers || busy || offline}
          aria-describedby={hintId}
          onClick={() => onDone(view.current?.state.doc.toString() ?? text)}
        >
          {busy ? 'Saving…' : 'Done'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {offline && (
        <p data-why className="type-ui m-0 text-muted">
          Resolving a conflict needs a connection. Both versions are kept.
        </p>
      )}
    </section>
  );
}
