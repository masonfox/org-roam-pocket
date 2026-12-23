/**
 * The desktop (1024px and above) Settings page's section nav (app-shell spec,
 * "Settings on wide screens"): it scrolls to a section and focuses it, marks
 * the section being read, and does the same for `#/settings/<section>`.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { isPlainClick } from '../links';
import { moveFocus } from '../move-focus';
import { WIDE_SECTIONS, type WideSection } from '../nav';

const IDS = Object.keys(WIDE_SECTIONS) as WideSection[];

export interface SectionBox {
  id: WideSection;
  /** Its top edge, from the viewport's top. */
  top: number;
}

/**
 * The section being read: the last one whose top has reached `line` (the foot of
 * the sticky header), or the last of all once the page cannot scroll further.
 * `chosen` (from the nav or the address) wins where scrolling cannot tell:
 * beside another section on one row, or in view at the foot of the page.
 */
export function currentSection(
  boxes: readonly SectionBox[],
  {
    line,
    atEnd,
    viewport,
    chosen,
  }: { line: number; atEnd: boolean; viewport: number; chosen: WideSection | null },
): WideSection {
  const reached = atEnd ? boxes.at(-1) : boxes.filter((b) => b.top <= line).at(-1);
  const pick = reached ?? boxes[0];
  if (!pick) return 'sync';
  const wanted = boxes.find((b) => b.id === chosen);
  if (wanted && (wanted.top === pick.top || (atEnd && wanted.top < viewport))) return wanted.id;
  return pick.id;
}

const elementOf = (root: HTMLElement | null, id: WideSection) =>
  root?.querySelector<HTMLElement>(`[data-settings-section="${id}"]`) ?? null;

const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Keys that scroll the page: the user is moving, so the choice no longer holds. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/**
 * `root` holds the sections. `target` is the section the address names; it is
 * scrolled to and focused, and again when `settled` changes (content above it
 * arrived) while the focus is still there.
 */
export function useSectionNav(
  rootRef: RefObject<HTMLDivElement | null>,
  { active, target, settled }: { active: boolean; target: WideSection | null; settled: string },
): { current: WideSection; choose: (id: WideSection) => void } {
  const [current, setCurrent] = useState<WideSection>(target ?? 'sync');
  const chosen = useRef<WideSection | null>(null);

  const update = useCallback(() => {
    const boxes = IDS.flatMap((id) => {
      const el = elementOf(rootRef.current, id);
      return el ? [{ id, top: Math.round(el.getBoundingClientRect().top) }] : [];
    });
    const first = elementOf(rootRef.current, 'sync');
    if (!first) return;
    const viewport = window.innerHeight;
    setCurrent(
      currentSection(boxes, {
        // Where a section lands when scrolled to (its scroll margin), and a little.
        line: (parseFloat(getComputedStyle(first).scrollMarginTop) || 0) + 8,
        atEnd:
          window.scrollY > 0 &&
          window.scrollY + viewport >= document.documentElement.scrollHeight - 2,
        viewport,
        chosen: chosen.current,
      }),
    );
  }, [rootRef]);

  const go = useCallback(
    (id: WideSection, behavior: ScrollBehavior) => {
      const el = elementOf(rootRef.current, id);
      if (!el) return;
      chosen.current = id;
      setCurrent(id);
      moveFocus(el, { preventScroll: true });
      el.scrollIntoView({ block: 'start', behavior });
    },
    [rootRef],
  );
  const choose = useCallback(
    (id: WideSection) => go(id, reducedMotion() ? 'auto' : 'smooth'),
    [go],
  );

  useEffect(() => {
    if (!active) return;
    const release = (e: Event) => {
      if (e instanceof KeyboardEvent && !SCROLL_KEYS.has(e.key)) return;
      chosen.current = null;
    };
    const inputs = ['wheel', 'touchstart', 'keydown'] as const;
    for (const type of inputs) window.addEventListener(type, release, { passive: true });
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      for (const type of inputs) window.removeEventListener(type, release);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [active, update]);

  const landed = useRef<WideSection | null>(null);
  useEffect(() => {
    if (!active || !target) return;
    if (landed.current !== target) {
      landed.current = target;
      go(target, 'auto');
    } else if (chosen.current === target) {
      const el = elementOf(rootRef.current, target);
      if (el && document.activeElement === el) el.scrollIntoView({ block: 'start' });
    }
  }, [active, target, settled, go, rootRef]);

  return { current, choose };
}

/** The sticky list of sections; on a narrow column (large text) a row above the page. */
export function SectionNav({
  current,
  onChoose,
}: {
  current: WideSection;
  onChoose: (id: WideSection) => void;
}) {
  return (
    <nav
      aria-label="Settings sections"
      className="flex flex-wrap gap-1 self-start @2xl:sticky @2xl:top-[calc(env(safe-area-inset-top,0px)+var(--spacing)*20)] @2xl:flex-col"
    >
      {IDS.map((id) => (
        <a
          key={id}
          href={`#/settings/${id}`}
          aria-current={id === current ? 'location' : undefined}
          onClick={(e: MouseEvent) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            onChoose(id);
          }}
          className={`flex min-h-11 items-center rounded-md px-3 type-ui no-underline ${
            id === current ? 'bg-sunken font-semibold text-ink' : 'text-muted hover:bg-sunken'
          }`}
        >
          {WIDE_SECTIONS[id]}
        </a>
      ))}
    </nav>
  );
}

/** One section of the page: its header row (heading and controls) and its card. */
export function WideSectionBlock({
  id,
  header,
  children,
}: {
  id: WideSection;
  /** Sits beside the heading. */
  header?: ReactNode;
  children: ReactNode;
}) {
  const headingId = `settings-section-${id}`;
  return (
    <section
      data-settings-section={id}
      aria-labelledby={headingId}
      tabIndex={-1}
      className="min-w-0 scroll-mt-[calc(env(safe-area-inset-top,0px)+var(--spacing)*20)] rounded-md"
    >
      <div className="mb-2 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id={headingId} className="type-label m-0 min-w-24 text-muted uppercase">
          {WIDE_SECTIONS[id]}
        </h2>
        {header}
      </div>
      <div className="@container rounded-md border border-solid border-border bg-raised p-3">
        {children}
      </div>
    </section>
  );
}
