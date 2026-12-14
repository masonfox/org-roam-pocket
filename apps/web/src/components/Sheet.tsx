import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

interface SheetPanelProps {
  title: string;
  titleId?: string;
  onClose?: () => void;
  children: ReactNode;
}

/**
 * The sheet's surface: grab handle, title, close button, content. Presentational.
 * Inside a height-capped parent the handle, title and close button stay put and
 * only the content scrolls; inline (story page) it takes its natural height.
 */
export function SheetPanel({ title, titleId, onClose, children }: SheetPanelProps) {
  return (
    <div className="flex max-h-full min-h-0 flex-col rounded-t-lg bg-raised text-ink shadow-sheet">
      <div className="flex shrink-0 justify-center pt-2" aria-hidden="true">
        <span className="h-1 w-9 rounded-full bg-border" />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-1">
        <h2 id={titleId} className="type-title-sm m-0">
          {title}
        </h2>
        {onClose && (
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mr-2 flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted hover:bg-sunken"
          >
            <Icon name="close" size={20} />
          </button>
        )}
      </div>
      <div
        data-sheet-content
        className="min-h-0 overflow-y-auto px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]"
      >
        {children}
      </div>
    </div>
  );
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/**
 * A modal bottom sheet (link picker, missing link, MOC chooser) on the native
 * modal `<dialog>`: `showModal()` makes the rest of the page inert and keeps
 * focus inside, so there is no hand-written Tab trap. Slides up unless the OS
 * asks for reduced motion (`motion-safe:` only); closes on Escape (the
 * dialog's `cancel` event, mapped to `onClose` so React state stays the source
 * of truth), a click on the backdrop or the close button; focuses the first
 * control and returns focus to where it was.
 */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  /** Whether the current press went down and came up on the backdrop (the dialog itself). */
  const pressedBackdrop = useRef(false);
  const releasedBackdrop = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const previous = document.activeElement as HTMLElement | null;
    if (!node.open) node.showModal();
    // showModal focuses the first focusable control; this covers engines that
    // do not (and keeps focus inside when there is none).
    if (!node.contains(document.activeElement)) {
      (node.querySelector<HTMLElement>('button, [href], input, select, textarea') ?? node).focus();
    }
    const onCancel = (e: Event) => {
      e.preventDefault();
      onCloseRef.current();
    };
    node.addEventListener('cancel', onCancel);
    return () => {
      node.removeEventListener('cancel', onCancel);
      if (node.open) node.close();
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    // A click whose target is the dialog itself landed on the backdrop: the
    // panel fills the dialog box, so everything inside targets the panel. A
    // press that starts or ends on the panel (a drag, a text selection) also
    // clicks the dialog, their common ancestor, so the press must go down and
    // come up on the dialog too.
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
        releasedBackdrop.current = false;
      }}
      onPointerUp={(e) => {
        // A touch keeps its pointerdown target (implicit pointer capture), so
        // ask where the pointer physically ended; the backdrop hit-tests as
        // the dialog itself.
        const ended =
          (typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(e.clientX, e.clientY)
            : null) ?? e.target;
        releasedBackdrop.current = ended === e.currentTarget;
      }}
      onClick={(e) => {
        const onBackdrop = pressedBackdrop.current && releasedBackdrop.current;
        pressedBackdrop.current = false;
        releasedBackdrop.current = false;
        if (onBackdrop && e.target === e.currentTarget) onClose();
      }}
      className="inset-x-0 top-auto bottom-0 mx-auto my-0 max-h-[calc(100dvh-env(safe-area-inset-top)-24px)] w-auto max-w-xl flex-col overflow-visible border-0 bg-transparent py-0 pr-safe pl-safe text-ink open:flex backdrop:bg-ink/40 motion-safe:animate-[sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)] motion-safe:backdrop:animate-[fade-in_200ms_ease-out]"
    >
      <SheetPanel title={title} titleId={titleId} onClose={onClose}>
        {children}
      </SheetPanel>
    </dialog>,
    document.body,
  );
}
