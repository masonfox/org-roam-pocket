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

const CANDIDATES = 'a[href], button, input, select, textarea, [tabindex]';

/** A radio input with a group name; Tab reaches one radio per group. */
function groupedRadio(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.type === 'radio' && el.name !== '';
}

/** Radio groups are scoped by form owner and name, as in the browser. */
function groupOf(el: HTMLInputElement, root: HTMLElement): [HTMLElement, string] {
  return [el.form ?? root, el.name];
}

/** True when `a` and `b` are the same element or radios of the same group. */
function sameStop(a: Element | null, b: Element, root: HTMLElement): boolean {
  if (a === b) return true;
  if (!a || !groupedRadio(a) || !groupedRadio(b)) return false;
  const [fa, na] = groupOf(a, root);
  const [fb, nb] = groupOf(b, root);
  return fa === fb && na === nb;
}

/**
 * The controls in `node` that Tab can actually reach, in the browser's tab
 * order: enabled, not inert, in the tab order, and rendered (has boxes, not
 * visibility: hidden); one radio per group (form owner + name): the checked
 * one, else the first going forward or the last going backward (Shift+Tab
 * enters an unchecked group at its last radio); positive tabIndex values
 * first, ascending, then tabIndex 0, each in DOM order.
 */
function tabbables(node: HTMLElement, direction: 'forward' | 'backward'): HTMLElement[] {
  const reachable = [...node.querySelectorAll<HTMLElement>(CANDIDATES)].filter(
    (el) =>
      !el.matches(':disabled') &&
      el.closest('[inert]') === null &&
      el.tabIndex >= 0 &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== 'hidden',
  );
  const stops = new Map<HTMLElement, Map<string, HTMLInputElement>>();
  for (const el of reachable) {
    if (!groupedRadio(el)) continue;
    const [scope, name] = groupOf(el, node);
    const byName = stops.get(scope) ?? new Map<string, HTMLInputElement>();
    stops.set(scope, byName);
    const stop = byName.get(name);
    const replace =
      !stop ||
      (el.checked && !stop.checked) ||
      (direction === 'backward' && !stop.checked && !el.checked);
    if (replace) byName.set(name, el);
  }
  const items = reachable.filter((el) => {
    if (!groupedRadio(el)) return true;
    const [scope, name] = groupOf(el, node);
    return stops.get(scope)?.get(name) === el;
  });
  // Array sort is stable, so equal tabIndex values keep DOM order.
  const positive = items.filter((el) => el.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex);
  return [...positive, ...items.filter((el) => el.tabIndex === 0)];
}

/**
 * A modal bottom sheet (link picker, missing link, MOC chooser). Slides up
 * unless the OS asks for reduced motion (`motion-safe:` only), closes on
 * Escape, the backdrop or the close button, keeps Tab inside, makes the rest of
 * the page inert while open, and returns focus to where it was.
 */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    // Everything outside the sheet's layer (a body child) is inert while open.
    const inerted = [...document.body.children]
      .filter((el): el is HTMLElement => el instanceof HTMLElement && el !== layer.current)
      .map((el) => {
        const before = el.getAttribute('inert');
        el.setAttribute('inert', '');
        return [el, before] as const;
      });
    const first = node ? tabbables(node, 'forward')[0] : undefined;
    (first ?? node)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !node) return;
      // Forward wraps from the forward tail to the forward head; backward from
      // the backward head to the backward tail (they differ for unchecked radio
      // groups). Any radio of the tail's or head's group counts as that stop.
      const items = tabbables(node, e.shiftKey ? 'backward' : 'forward');
      const head = items[0];
      const tail = items.at(-1);
      if (!head || !tail) return;
      if (e.shiftKey && sameStop(document.activeElement, head, node)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && sameStop(document.activeElement, tail, node)) {
        e.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      for (const [el, before] of inerted) {
        if (before === null) el.removeAttribute('inert');
        else el.setAttribute('inert', before);
      }
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div ref={layer} className="fixed inset-0 z-40">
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
