import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { createElement } from 'react';
import { useReveal, Reveal } from './use-reveal';

/** Minimal IntersectionObserver mock: records instances so a test can
    trigger an intersection and assert `unobserve` was called (one-shot). */
class MockIntersectionObserver implements IntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  readonly root = null;
  readonly rootMargin = '';
  readonly scrollMargin = '';
  readonly thresholds: ReadonlyArray<number> = [];
  observedTargets: Element[] = [];
  unobservedTargets: Element[] = [];
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observedTargets.push(target);
  }

  unobserve(target: Element): void {
    this.unobservedTargets.push(target);
  }

  disconnect(): void {}

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  intersect(target: Element): void {
    const entry = { isIntersecting: true, target } as IntersectionObserverEntry;
    this.callback([entry], this);
  }
}

function mockMatchMedia(reducedMotion: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  })) as unknown as typeof window.matchMedia;
}

function Probe() {
  const { ref, revealed } = useReveal<HTMLDivElement>();
  return createElement('div', { ref, 'data-testid': 'probe' }, revealed ? 'revealed' : 'hidden');
}

describe('useReveal', () => {
  beforeEach(() => {
    MockIntersectionObserver.instances = [];
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts unrevealed and reveals + unobserves once the target intersects', () => {
    const { getByTestId } = render(createElement(Probe));

    expect(getByTestId('probe').textContent).toBe('hidden');

    const [observer] = MockIntersectionObserver.instances;
    expect(observer).toBeDefined();
    const target = getByTestId('probe');
    expect(observer.observedTargets).toContain(target);

    act(() => observer.intersect(target));

    expect(getByTestId('probe').textContent).toBe('revealed');
    expect(observer.unobservedTargets).toContain(target);
  });

  it('reveals immediately without an observer when prefers-reduced-motion is set', () => {
    mockMatchMedia(true);

    const { getByTestId } = render(createElement(Probe));

    expect(getByTestId('probe').textContent).toBe('revealed');
    expect(MockIntersectionObserver.instances).toHaveLength(0);
  });
});

describe('Reveal', () => {
  beforeEach(() => {
    MockIntersectionObserver.instances = [];
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies a transition-delay of index * 90ms and starts with the reveal-hidden marker class', () => {
    const { getByTestId } = render(
      createElement(
        Reveal,
        { index: 2, className: 'block' },
        createElement('span', { 'data-testid': 'child' }, 'hi'),
      ),
    );

    const child = getByTestId('child').parentElement;
    expect(child).not.toBeNull();
    expect(child?.style.transitionDelay).toBe('180ms');
    // `reveal-hidden` only hides content under `html.js` (see app.css) — its
    // presence here is not itself a visibility assertion, just the marker
    // this component is responsible for toggling.
    expect(child?.className).toContain('reveal-hidden');
  });

  it('drops the reveal-hidden marker class once the wrapper intersects', () => {
    const { getByTestId } = render(
      createElement(Reveal, {}, createElement('span', { 'data-testid': 'child2' }, 'hi')),
    );

    const wrapper = getByTestId('child2').parentElement;
    expect(wrapper).not.toBeNull();
    expect(wrapper?.className).toContain('reveal-hidden');

    const [observer] = MockIntersectionObserver.instances;
    if (wrapper) act(() => observer.intersect(wrapper));

    expect(wrapper?.className).not.toContain('reveal-hidden');
  });
});
