import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import sr from '../../i18n/locales/sr.json';
import { EXAMPLE_CODE, STORY_AUTOPLAY_MS, STORY_STATIONS } from '../../config/home-content';
import { Story } from './story';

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

function renderStory() {
  return render(
    <I18nextProvider i18n={i18n}>
      <Story />
    </I18nextProvider>,
  );
}

/** Finds a station's real <button>, the way an assistive-tech user would: by
    its accessible name (`${time} ${title}`). */
function stationButton(index: 0 | 1 | 2 | 3 | 4 | 5): HTMLElement {
  const station = STORY_STATIONS[index];
  const title = sr.homepage.story.steps[String(index + 1) as '1'].title;
  return screen.getByRole('button', { name: `${station.time} ${title}` });
}

describe('Story', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('sr');
    mockMatchMedia(false);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders all 6 stations as real buttons with time+title accessible names', () => {
    renderStory();
    STORY_STATIONS.forEach((_, index) => {
      expect(stationButton(index as 0 | 1 | 2 | 3 | 4 | 5)).toBeInTheDocument();
    });
  });

  it('starts on step 1 and shows its title/text in the detail panel', () => {
    renderStory();
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['1'].title,
    );
    expect(screen.getByTestId('story-panel-text')).toHaveTextContent(
      // The {{count}} interpolation resolves via home-content's EXAMPLE_ITEM_COUNT.
      'komada',
    );
    expect(stationButton(0)).toHaveAttribute('aria-current', 'step');
  });

  it('advances to step 2 after the autoplay interval elapses', () => {
    renderStory();
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['2'].title,
    );
    expect(stationButton(1)).toHaveAttribute('aria-current', 'step');
  });

  it('clicking station 5 jumps immediately and restarts the autoplay timer', () => {
    renderStory();

    fireEvent.click(stationButton(4));
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['5'].title,
    );

    // Timer restarted by the click: 2599ms after the jump is not enough for
    // another advance even though it would be enough since mount.
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS - 1);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['5'].title,
    );

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['6'].title,
    );
  });

  it('pauses autoplay on stage mouseenter and resumes on mouseleave', () => {
    const { container } = renderStory();
    const stage = container.querySelector('[data-story-stage]');
    expect(stage).not.toBeNull();
    if (!stage) return;

    fireEvent.mouseEnter(stage);
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS * 3);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['1'].title,
    );

    fireEvent.mouseLeave(stage);
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['2'].title,
    );
  });

  it('never auto-advances under prefers-reduced-motion', () => {
    mockMatchMedia(true);
    renderStory();
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS * 6);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['1'].title,
    );
  });

  it("renders EXAMPLE_CODE directly for step 4's chip value (no chipValue key in i18n)", () => {
    renderStory();
    fireEvent.click(stationButton(3));
    expect(screen.getByTestId('story-chip-value')).toHaveTextContent(EXAMPLE_CODE);
  });

  it("offsets the bag opposite its active station's labelSide, not by index parity", () => {
    renderStory();
    // Station 1 (index 0) has labelSide "below" -> its label sits below the
    // dot, so the bag goes above it: a NEGATIVE 46px shift.
    expect(STORY_STATIONS[0].labelSide).toBe('below');
    expect(screen.getByTestId('story-bag').getAttribute('style')).toContain('- 46px');

    // Station 2 (index 1) has labelSide "above" -> the bag goes below it: a
    // POSITIVE 46px shift. If this were still driven by index parity the
    // sign would happen to match too, but it's now read from labelSide.
    fireEvent.click(stationButton(1));
    expect(STORY_STATIONS[1].labelSide).toBe('above');
    expect(screen.getByTestId('story-bag').getAttribute('style')).toContain('+ 46px');
  });

  it('pauses autoplay while focus is inside the stage and resumes only once it leaves', () => {
    const { container } = renderStory();
    const stage = container.querySelector('[data-story-stage]');
    expect(stage).not.toBeNull();
    if (!stage) return;

    fireEvent.focus(stage);
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS * 2);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['1'].title,
    );

    // Blurring to a target that is still inside the stage (tabbing from one
    // station button to the next) must NOT resume autoplay.
    fireEvent.blur(stage, { relatedTarget: stationButton(1) });
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['1'].title,
    );

    // Blurring to a target outside the stage resumes autoplay.
    fireEvent.blur(stage, { relatedTarget: document.body });
    act(() => {
      vi.advanceTimersByTime(STORY_AUTOPLAY_MS);
    });
    expect(screen.getByTestId('story-panel-title')).toHaveTextContent(
      sr.homepage.story.steps['2'].title,
    );
  });
});
