/**
 * Scroll reveal. A plain
 * `IntersectionObserver` — one-shot, unobserving after the first
 * intersection — that flips `revealed` from false to true once an element
 * crosses ~90% of the viewport height. `prefers-reduced-motion: reduce`
 * short-circuits straight to `revealed: true` with no observer at all, so
 * reduced-motion users see final content immediately instead of a
 * transition.
 *
 * A plain `.ts` file (not `.tsx`) — `Reveal`
 * below is built with `createElement` rather than JSX for that reason.
 */
import {
  createElement,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
  type ReactNode,
  type RefObject,
} from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export interface UseRevealResult<T extends HTMLElement> {
  ref: RefObject<T | null>;
  revealed: boolean;
}

export function useReveal<T extends HTMLElement = HTMLDivElement>(): UseRevealResult<T> {
  const ref = useRef<T | null>(null);
  const [revealed, setRevealed] = useState(() => prefersReducedMotion());

  useEffect(() => {
    if (revealed) return;
    const node = ref.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          setRevealed(true);
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.04 },
    );
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once; `revealed` is read only to skip setup when already true.
  }, []);

  return { ref, revealed };
}

// The `.reveal-hidden` marker class carries no styling of its own here — it
// only means anything under `html.js .reveal-hidden` (app.css). Prerendered
// HTML has no `js` class on <html> (that's added by an inline script in
// root.tsx's <head> once real JS runs), so the class can freely appear in
// static/no-JS output without ever hiding content: no-JS visitors and
// crawlers always see the fully visible end state. Once JS is running, the
// class starts the element hidden/offset and `revealed` removes it, driving
// the opacity/transform transition below.
const HIDDEN_CLASS = 'reveal-hidden';
const TRANSITION_CLASS = 'transition ease-[cubic-bezier(0.22,0.68,0.3,1)] duration-700';

export interface RevealProps {
  /** Stagger index (0-4) — becomes `transition-delay: index * 90ms`. */
  index?: number;
  as?: ElementType;
  className?: string;
  /**
   * Extra inline styles for the wrapper (e.g. the clamp() type-scale values
   * this codebase sets inline rather than as Tailwind arbitrary classes).
   * `transitionDelay` always wins — callers must not set it themselves.
   */
  style?: CSSProperties;
  children?: ReactNode;
}

export function Reveal({ index = 0, as = 'div', className, style, children }: RevealProps) {
  const { ref, revealed } = useReveal<HTMLElement>();
  const classes = [TRANSITION_CLASS, revealed ? null : HIDDEN_CLASS, className]
    .filter(Boolean)
    .join(' ');

  return createElement(
    as,
    {
      ref,
      className: classes,
      style: { ...style, transitionDelay: `${index * 90}ms` },
      'data-reveal': index,
    },
    children,
  );
}
