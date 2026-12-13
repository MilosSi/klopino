import '@testing-library/jest-dom/vitest';

// jsdom has no IntersectionObserver. Most tests that render a component
// wrapped in `<Reveal>` don't care about scroll-reveal behavior itself (that
// is covered by use-reveal.test.ts, which stubs its own mock per-suite) —
// they just need `useReveal`'s effect not to throw when it constructs one.
class NoopIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = '';
  readonly scrollMargin = '';
  readonly thresholds: ReadonlyArray<number> = [];
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

if (typeof window !== 'undefined' && !window.IntersectionObserver) {
  window.IntersectionObserver = NoopIntersectionObserver as unknown as typeof IntersectionObserver;
}
