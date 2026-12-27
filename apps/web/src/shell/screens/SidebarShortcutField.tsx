import { useId, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/Button';
import { record } from '../reserved-shortcuts';
import {
  chordText,
  defaultChord,
  setShortcutChord,
  setShortcutOff,
  useSidebarShortcut,
} from '../sidebar-prefs';

/**
 * The sidebar's keyboard shortcut (app-shell spec, "Sidebar shortcut setting"):
 * on or off, record another, or the default again. This device only. The record
 * button listens itself and stops the event, so nothing else acts on the keys
 * being recorded; Escape, Tab or leaving the button gives up.
 */
export function SidebarShortcutField() {
  const { chord, off } = useSidebarShortcut();
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const hintId = useId();

  const stop = () => {
    setRecording(false);
    setMessage(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) return;
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
    // Tab keeps moving focus: recording is no keyboard trap.
    if (e.key === 'Tab' && plain) return stop();
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape' && plain) return stop();
    if (e.repeat || e.nativeEvent.isComposing || e.getModifierState('AltGraph')) return;
    const result = record(e);
    if (!result) return;
    if ('refused' in result) {
      setMessage({ text: result.refused, error: true });
      return;
    }
    setShortcutChord(result.chord);
    setRecording(false);
    setMessage({ text: `Shortcut set to ${chordText(result.chord)}.`, error: false });
  };

  return (
    <div
      data-sidebar-shortcut
      className="mt-4 border-0 border-t border-solid border-border pt-3 type-ui"
    >
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-ink">
        <input
          type="checkbox"
          checked={!off}
          onChange={(e) => {
            stop();
            setShortcutOff(!e.target.checked);
          }}
          className="size-5 shrink-0 accent-accent"
        />
        Keyboard shortcut to hide or show the sidebar
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <kbd
          data-shortcut-value
          className={`min-w-16 rounded-md border border-solid border-border bg-sunken px-3 py-2 text-center font-ui ${
            off ? 'text-muted' : 'text-ink'
          }`}
        >
          {off ? 'Off' : chordText(chord)}
        </kbd>
        <Button
          variant="secondary"
          disabled={off}
          aria-describedby={hintId}
          onClick={(e) => {
            // Safari does not focus a clicked button, and this one must have the keys.
            e.currentTarget.focus();
            setMessage(null);
            setRecording(true);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (recording) stop();
          }}
        >
          {recording ? 'Press the new shortcut…' : 'Change shortcut'}
        </Button>
        <Button
          variant="secondary"
          disabled={off || chord === defaultChord()}
          onClick={() => {
            setShortcutChord(null);
            setRecording(false);
            setMessage({ text: `Shortcut set to ${chordText(defaultChord())}.`, error: false });
          }}
        >
          Reset to default
        </Button>
      </div>
      <p id={hintId} className="mt-2 mb-0 text-muted">
        {recording
          ? 'Hold Ctrl, Alt or Cmd and press a key. Esc cancels.'
          : 'This device only. Works while you type.'}
      </p>
      {/* Always there, so what appears is announced. */}
      <p
        role="status"
        className={`mt-1 mb-0 empty:mt-0 ${message?.error ? 'text-status-error' : 'text-muted'}`}
      >
        {message?.text}
      </p>
    </div>
  );
}
