/**
 * The column a writing surface takes over the visual viewport on a touch device
 * below 1024 px: Quick Add's (writing in place and full screen), and full screen
 * for a section field and Today's subtopic composer. Full screen only changes
 * class names on a frame that is already there, so the field in it keeps its
 * text, caret, focus and the iOS keyboard.
 */
import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';

/** A press must not take focus from the text (iOS would drop the keyboard). */
export const keepFocus = (e: SyntheticEvent) => e.preventDefault();

/** Tighter than the shared button's own, so the bar fits a narrow phone. */
export const COMPACT = 'px-2.5!';

/** Tighter still: a field's Cancel and Save beside Full screen, so the four chips stay whole. */
export const TIGHT_QUIET = 'px-1.5!';
export const TIGHT_PRIMARY = 'px-2!';

/** The frame's own classes in full screen. */
export const FULL_FRAME = 'fixed inset-x-0 top-0 z-[25] flex h-dvh flex-col bg-surface';

const toEnd = (box: HTMLElement) => {
  box.scrollTop = box.scrollHeight;
};

/**
 * While open: the column covers exactly the visual viewport (moved only on its
 * resize and scroll events), the page and the tab bar behind are out of reach,
 * and an inner scroller, where the column has one, goes to its end on open and
 * when the column or the field changes size. The page's scroll position comes
 * back on close.
 */
export function useColumn(
  open: boolean,
  frameRef: RefObject<HTMLElement | null>,
  pageYRef: RefObject<number>,
  scrollRef?: RefObject<HTMLDivElement | null>,
  fieldRef?: RefObject<HTMLTextAreaElement | null>,
) {
  useLayoutEffect(() => {
    const el = frameRef.current;
    const box = scrollRef?.current;
    if (!open || !el) return;
    const vv = window.visualViewport;
    let height = '';
    const fit = () => {
      el.style.top = `${vv?.offsetTop ?? 0}px`;
      const next = `${vv?.height ?? window.innerHeight}px`;
      if (next === height) return;
      height = next;
      el.style.height = next;
      // In the same step as the resize, so no frame shows the bar moved and the text not.
      if (box) toEnd(box);
    };
    const at = window.location.hash;
    const pageY = pageYRef.current;
    const navs = document.querySelectorAll('nav[aria-label="Primary"]');
    navs.forEach((n) => n.setAttribute('inert', ''));
    document.documentElement.style.overflow = 'hidden';
    window.scrollTo({ top: 0, behavior: 'instant' });
    fit();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    const sizes =
      !box || typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const text = fieldRef?.current;
            // Text growing under a caret in the middle must not jump to the end.
            if (text && text.selectionEnd === text.value.length) toEnd(box);
          });
    if (fieldRef?.current) sizes?.observe(fieldRef.current);
    // And when the bar under it changes height (its chunk arriving, a wrap).
    if (box) sizes?.observe(box);
    return () => {
      sizes?.disconnect();
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      el.style.top = '';
      el.style.height = '';
      navs.forEach((n) => n.removeAttribute('inert'));
      document.documentElement.style.overflow = '';
      // The classes are the page's again, so it is tall enough to go back.
      // Not after leaving the screen: that position belongs to this one.
      if (window.location.hash === at) window.scrollTo({ top: pageY, behavior: 'instant' });
    };
  }, [open, frameRef, pageYRef, scrollRef, fieldRef]);
}

/** Everything that is not `el` or around it takes no input; returns the undo. */
function isolate(el: Element): () => void {
  const made: Element[] = [];
  for (let at = el; at !== document.body && at.parentElement; at = at.parentElement)
    for (const other of at.parentElement.children)
      if (other !== at && !other.hasAttribute('inert')) {
        other.setAttribute('inert', '');
        made.push(other);
      }
  return () => made.forEach((n) => n.removeAttribute('inert'));
}

/**
 * Full screen for a field that sits in the page's own flow (a section field,
 * the subtopic composer). `available` false (a mouse, 1024 px) ends it. The
 * frame leaves the flow meanwhile, so the page keeps its height, and closing
 * from full screen (Save, Cancel) still returns to where the page was.
 */
export function useFullScreen(available: boolean) {
  const [wanted, setWanted] = useState(false);
  if (wanted && !available) setWanted(false);
  const full = wanted && available;
  const frameRef = useRef<HTMLElement | null>(null);
  const pageY = useRef(0);
  const pageHeight = useRef(0);
  const release = useRef(0);
  useColumn(full, frameRef, pageY);
  useLayoutEffect(() => {
    if (!full || !frameRef.current) return;
    // Open again within the frame: the last close's release must not undo this.
    cancelAnimationFrame(release.current);
    document.body.style.minHeight = `${pageHeight.current}px`;
    const undo = isolate(frameRef.current);
    return () => {
      undo();
      // After the frame is back in the page, or gone and replaced.
      release.current = requestAnimationFrame(() => (document.body.style.minHeight = ''));
    };
  }, [full]);
  const toggle = () => {
    if (!full) {
      pageY.current = window.scrollY;
      pageHeight.current = document.documentElement.scrollHeight;
    }
    setWanted(!full);
  };
  return { full, frameRef, toggle };
}

/** A frame around a field in the page: `contents` until it is full screen. */
export function FullFrame({
  available,
  label,
  children,
}: {
  available: boolean;
  label: string;
  children: (full: boolean, toggle: () => void) => ReactNode;
}) {
  const { full, frameRef, toggle } = useFullScreen(available);
  return (
    <div
      ref={(el) => {
        frameRef.current = el;
      }}
      data-full-screen={full || undefined}
      role={full ? 'dialog' : undefined}
      aria-modal={full || undefined}
      aria-label={full ? label : undefined}
      className={full ? FULL_FRAME : 'contents'}
    >
      {children(full, toggle)}
    </div>
  );
}

export function ExpandButton({
  full,
  backLabel,
  onClick,
}: {
  full: boolean;
  backLabel: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="quiet"
      className={COMPACT}
      aria-label={full ? backLabel : 'Full screen'}
      onClick={onClick}
    >
      <Icon name={full ? 'collapse' : 'expand'} size={20} />
    </Button>
  );
}

/** Full screen's header: Cancel, what is being written, and the primary action. */
export function FullHeader({
  shown,
  cancel,
  title,
  primary,
  clip = false,
}: {
  clip?: boolean;
  shown: boolean;
  cancel: ReactNode;
  title: string;
  primary: ReactNode;
}) {
  return (
    <div
      data-full-header=""
      className={
        shown
          ? 'flex shrink-0 touch-none items-center justify-between gap-2 border-0 border-b border-solid border-border px-3 pt-[calc(env(safe-area-inset-top,0px)+4px)] pb-1'
          : 'hidden'
      }
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
    >
      {shown && cancel}
      <span className={`type-ui text-ink ${clip ? 'min-w-0 truncate' : ''}`}>{title}</span>
      {shown && primary}
    </div>
  );
}
