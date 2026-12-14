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

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * A modal bottom sheet (link picker, missing link, MOC chooser). Slides up
 * unless the OS asks for reduced motion (`motion-safe:` only), closes on
 * Escape, the backdrop or the close button, keeps Tab inside, and returns focus
 * to where it was.
 */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    const first = node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const head = items[0];
      const tail = items.at(-1);
      if (!head || !tail) return;
      if (e.shiftKey && document.activeElement === head) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && document.activeElement === tail) {
        e.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40">
      <div
        data-testid="sheet-backdrop"
        className="absolute inset-0 bg-ink/40 motion-safe:animate-[fade-in_200ms_ease-out]"
        onClick={onClose}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100dvh-env(safe-area-inset-top)-24px)] max-w-xl flex-col pr-safe pl-safe motion-safe:animate-[sheet-in_240ms_cubic-bezier(0.2,0.8,0.2,1)]"
      >
        <SheetPanel title={title} titleId={titleId} onClose={onClose}>
          {children}
        </SheetPanel>
      </div>
    </div>,
    document.body,
  );
}
