import { useId, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/Button';
import { Icon } from '../../components/icons';
import { record } from '../reserved-shortcuts';
import {
  chordText,
  defaultChord,
  readChord,
  setShortcutChord,
  setShortcutOff,
  SHORTCUT_IDS,
  SHORTCUTS,
  useShortcut,
  type ShortcutId,
} from '../shortcuts';

const RECORDING_HINT = 'Hold Ctrl, Alt or Cmd and press a key. Esc cancels.';

/**
 * One shortcut: on or off, record another, or the default again. The record
 * button listens itself and stops the event, so nothing else acts on the keys
 * being recorded; Escape, Tab or leaving the button gives up.
 */
function ShortcutField({ id, hintId }: { id: ShortcutId; hintId: string }) {
  const { name } = SHORTCUTS[id];
  const { chord, off, blocked } = useShortcut(id);
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const blockedId = useId();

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
    const result = record(id, e);
    if (!result) return;
    if ('refused' in result) {
      setMessage({ text: result.refused, error: true });
      return;
    }
    setShortcutChord(id, result.chord);
    setRecording(false);
    setMessage({ text: `Shortcut set to ${chordText(result.chord)}.`, error: false });
  };
  const reset = () => {
    setRecording(false);
    const standard = defaultChord(id);
    const taken = SHORTCUT_IDS.find((other) => other !== id && readChord(other) === standard);
    if (taken) {
      setMessage({
        text: `${chordText(standard)} is used by “${SHORTCUTS[taken].name}”.`,
        error: true,
      });
      return;
    }
    setShortcutChord(id, null);
    setMessage({ text: `Shortcut set to ${chordText(standard)}.`, error: false });
  };

  return (
    <div
      role="group"
      aria-label={name}
      data-shortcut={id}
      className="border-0 border-t border-solid border-border py-3 type-ui first-of-type:border-t-0 first-of-type:pt-0"
    >
      <label className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-md text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
        {/* The box itself covers the row, so the whole 44px row is the target. */}
        <input
          type="checkbox"
          checked={!off}
          aria-describedby={blocked ? blockedId : undefined}
          onChange={(e) => {
            stop();
            setShortcutOff(id, !e.target.checked);
          }}
          className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          className="flex size-5 shrink-0 items-center justify-center rounded-sm border border-solid border-muted bg-sunken"
        >
          {!off && <Icon name="check" size={16} />}
        </span>
        {name}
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
            // Said in the live region: the button's new text alone is not announced.
            setMessage({ text: RECORDING_HINT, error: false });
            setRecording(true);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (recording) stop();
          }}
        >
          {recording ? 'Press the new shortcut…' : 'Change shortcut'}
          <span className="sr-only"> for {name}</span>
        </Button>
        <Button variant="secondary" disabled={off || chord === defaultChord(id)} onClick={reset}>
          Reset to default
          <span className="sr-only"> for {name}</span>
        </Button>
      </div>
      {blocked && (
        <p id={blockedId} data-shortcut-blocked className="mt-2 mb-0 text-status-error">
          {chordText(chord)} is used by “{SHORTCUTS[blocked].name}”, so this one does nothing.
          Change one of them.
        </p>
      )}
      {/* Always there, so what appears is announced. */}
      {/* Not role="status": Settings has one for Sync now's result. */}
      <p
        aria-live="polite"
        data-shortcut-message
        className={`mt-2 mb-0 empty:mt-0 ${message?.error ? 'text-status-error' : 'text-muted'}`}
      >
        {message?.text}
      </p>
    </div>
  );
}

/**
 * The "Keyboard shortcuts" section (app-shell spec, "Keyboard shortcuts
 * section"): every configurable shortcut. This device only.
 */
export function ShortcutSettings() {
  const hintId = useId();
  return (
    <>
      <p id={hintId} className="type-ui mt-0 mb-3 text-muted">
        This device only. They work while you type.
      </p>
      {SHORTCUT_IDS.map((id) => (
        <ShortcutField key={id} id={id} hintId={hintId} />
      ))}
    </>
  );
}
