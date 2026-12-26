/**
 * Quick Add on a touch device below 1024 px (Today). Three views of one
 * composer:
 *
 * rest  : a round + button above the tab bar.
 * place : one fixed column over the visual viewport: an inner scroller (the
 *         day, then the new field where the heading will land) and the bar. The
 *         page itself has nothing to scroll meanwhile.
 * full  : the same column with the day hidden.
 *
 * The <textarea> never moves in the tree: only class names change, so its text,
 * selection, focus and the iOS keyboard survive a change of view. Elsewhere
 * this renders its children only.
 */
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Button } from '../components/Button';
import { Icon } from '../components/icons';

export type QuickAddMode = 'rest' | 'place' | 'full';

interface QuickAddProps {
  /** The day: a plain page at rest, scrolling with the new field while composing. */
  children: ReactNode;
  /** A touch device below 1024 px: elsewhere only the day is rendered. */
  active: boolean;
  /** Another composer's bar or move mode has the bottom of the screen. */
  hidden: boolean;
  mode: QuickAddMode;
  onMode: (mode: Exclude<QuickAddMode, 'rest'>) => void;
  /** The page's scroll position from before composing. */
  pageYRef: RefObject<number>;
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onText: (text: string) => void;
  onKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement>;
  sending: boolean;
  canSend: boolean;
  /** Another composer or section holds the day: + waits. */
  blocked: boolean;
  label: string;
  placeholder: string;
  dayName: string;
  /** The + button's name. */
  openLabel: string;
  /** Hints and errors, under the field. */
  notes: ReactNode;
  /** The formatting bar, given what goes at its end. */
  toolbar: (end: ReactNode) => ReactNode;
  onOpen: () => void;
  onCancel: () => void;
  onAdd: () => void;
}

/** A press must not take focus from the text (iOS would drop the keyboard). */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

/** Tighter than the shared button's own, so the bar fits a narrow phone. */
const COMPACT = 'px-2.5!';

/**
 * While composing: the column covers exactly the visual viewport (moved only on
 * its resize and scroll events), the page and the tab bar behind are out of
 * reach, and the inner scroller goes to its end on open and when the column or
 * the field changes size. The page's scroll position comes back on close.
 */
function useColumn(
  open: boolean,
  full: boolean,
  frameRef: RefObject<HTMLDivElement | null>,
  scrollRef: RefObject<HTMLDivElement | null>,
  fieldRef: RefObject<HTMLTextAreaElement | null>,
  pageYRef: RefObject<number>,
) {
  useLayoutEffect(() => {
    const el = frameRef.current;
    const box = scrollRef.current;
    if (!open || !el || !box) return;
    const vv = window.visualViewport;
    let height = '';
    const fit = () => {
      el.style.top = `${vv?.offsetTop ?? 0}px`;
      const next = `${vv?.height ?? window.innerHeight}px`;
      if (next === height) return;
      height = next;
      el.style.height = next;
      // In the same step as the resize, so no frame shows the bar moved and the text not.
      box.scrollTop = box.scrollHeight;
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
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const text = fieldRef.current;
            // Text growing under a caret in the middle must not jump to the end.
            if (text && text.selectionEnd === text.value.length) box.scrollTop = box.scrollHeight;
          });
    if (fieldRef.current) sizes?.observe(fieldRef.current);
    // And when the bar under it changes height (its chunk arriving, a wrap).
    sizes?.observe(box);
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
  }, [open, frameRef, scrollRef, fieldRef, pageYRef]);

  // To the end as it opens (before the focus) and on the way back from full screen.
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (open && !full && box) box.scrollTop = box.scrollHeight;
  }, [open, full, scrollRef]);
}

export function QuickAdd(props: QuickAddProps) {
  const { active, mode, fieldRef, sending, onMode } = props;
  const full = active && mode === 'full';
  const open = active && mode !== 'rest';

  const frameRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  useColumn(open, full, frameRef, scrollRef, fieldRef, props.pageYRef);

  const cancel = (
    <Button variant="quiet" className={COMPACT} onClick={props.onCancel} disabled={sending}>
      Cancel
    </Button>
  );
  const add = (
    <Button
      variant="primary"
      className={COMPACT}
      data-quick-add-send
      onClick={props.onAdd}
      disabled={!props.canSend}
    >
      {sending ? 'Adding…' : 'Add'}
    </Button>
  );
  const end = (
    <div data-composer-actions className="flex items-center justify-end gap-0.5">
      <Button
        variant="quiet"
        className={COMPACT}
        aria-label={full ? 'Back to the day' : 'Full screen'}
        onClick={() => onMode(full ? 'place' : 'full')}
      >
        <Icon name={full ? 'collapse' : 'expand'} size={20} />
      </Button>
      {!full && cancel}
      {!full && add}
    </div>
  );

  // The wrappers are always there (`contents` at rest), so nothing remounts.
  return (
    <div
      ref={frameRef}
      data-quick-add={open ? mode : undefined}
      className={open ? 'fixed inset-x-0 top-0 z-[25] flex h-dvh flex-col bg-surface' : 'contents'}
    >
      <div
        ref={scrollRef}
        data-quick-add-scroller
        className={
          !open
            ? 'contents'
            : full
              ? 'min-h-0 flex-1 overflow-hidden'
              : 'min-h-0 flex-1 overflow-y-auto overscroll-contain pt-[calc(env(safe-area-inset-top,0px)+var(--space-4))] pr-[max(var(--space-5),env(safe-area-inset-right))] pl-[max(var(--space-5),env(safe-area-inset-left))]'
        }
      >
        {/* A pixel taller than the scroller, so a drag never moves the page instead. */}
        <div className={!open ? 'contents' : full ? 'h-full' : 'min-h-[calc(100%+1px)]'}>
          {/* Composing, the day is there to read, not to act on. */}
          <div className={full ? 'hidden' : 'contents'} inert={open}>
            {props.children}
          </div>
          {active && (
            <div
              role={full ? 'dialog' : undefined}
              aria-label={full ? props.label : undefined}
              className={!open || props.hidden ? 'hidden' : full ? 'flex h-full flex-col' : 'pb-2'}
            >
              <div
                className={
                  full
                    ? 'flex shrink-0 touch-none items-center justify-between gap-2 border-0 border-b border-solid border-border px-3 pt-[calc(env(safe-area-inset-top,0px)+4px)] pb-1'
                    : 'hidden'
                }
                onPointerDown={keepFocus}
                onMouseDown={keepFocus}
              >
                {full && cancel}
                <span className="type-ui text-ink">{props.dayName}</span>
                {full && add}
              </div>
              {/* The same indent in both views: the text does not move sideways. */}
              <div
                className={
                  full
                    ? 'flex min-h-0 flex-1 flex-col pt-3 pr-[max(var(--space-5),env(safe-area-inset-right))] pl-[max(var(--space-5),env(safe-area-inset-left))]'
                    : 'mt-4'
                }
              >
                <div
                  className={`org-body pl-(--org-indent) ${full ? 'flex min-h-0 flex-1 flex-col' : ''}`}
                >
                  <div
                    className={`section-edit ${full ? 'flex min-h-0 flex-1 flex-col' : ''}`}
                    style={{ '--section-level': 1 } as CSSProperties}
                  >
                    <div className={full ? 'relative flex min-h-0 flex-1 flex-col' : 'relative'}>
                      <span
                        aria-hidden="true"
                        className="org-stars composer-stars"
                        data-org="stars"
                        style={
                          { '--org-line': 'calc(17 * var(--type-unit) * 1.4)' } as CSSProperties
                        }
                      >
                        *
                      </span>
                      <textarea
                        ref={(el) => {
                          fieldRef.current = el;
                        }}
                        rows={1}
                        aria-label={props.label}
                        placeholder={props.placeholder}
                        enterKeyHint="enter"
                        readOnly={sending}
                        aria-busy={sending}
                        value={props.text}
                        onChange={(e) => props.onText(e.target.value)}
                        onKeyDown={props.onKeyDown}
                        className={`touch-field resize-none border-0 bg-transparent px-0 py-2 font-reading fs-17 leading-[1.4] text-ink placeholder:font-ui placeholder:fs-15 placeholder:leading-[calc(17*var(--type-unit)*1.4)] placeholder:text-muted focus-visible:outline-none ${
                          full
                            ? 'h-full! min-h-0 w-full flex-1 overflow-y-auto'
                            : 'auto-grow block min-h-11 w-full'
                        }`}
                      />
                    </div>
                    {props.notes}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {active && mode === 'rest' && !props.hidden && (
        <Button
          variant="primary"
          aria-label={props.openLabel}
          data-quick-add-open
          disabled={props.blocked}
          onClick={props.onOpen}
          className="fixed right-[max(var(--space-4),env(safe-area-inset-right))] bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+12px)] z-10 size-14 px-0! shadow-sheet"
        >
          <Icon name="new" size={26} />
        </Button>
      )}
      {open && props.toolbar(end)}
    </div>
  );
}
