import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react';

/**
 * One row that scrolls sideways: the toolbar's actions. A side with more to
 * scroll to fades out (`data-more-left` / `data-more-right`, app.css).
 */
export function ScrollRow({ className = '', children, ...rest }: ComponentProps<'div'>) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // A pixel of slack: scroll positions are fractional on some screens.
    const left = el.scrollLeft > 1;
    const right = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  // The buttons change (offline, a conflict), and so does the room for them.
  useLayoutEffect(measure);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [measure]);
  return (
    <div
      {...rest}
      ref={ref}
      onScroll={measure}
      data-scroll-row=""
      data-more-left={more.left || undefined}
      data-more-right={more.right || undefined}
      className={`touch-pan-x overflow-x-auto overscroll-x-contain ${className}`}
    >
      {children}
    </div>
  );
}
