import {
  BowlFood,
  Bread,
  Carrot,
  Clock,
  Coffee,
  Coins,
  Cookie,
  HandTap,
  Hamburger,
  Leaf,
  Pizza,
  UsersThree,
  type Icon,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * One slide: a brand-colour surface, the icon that carries its message, and
 * the i18n keys for its copy. Colours are the saturated and dark brand tones,
 * so the white caption stays legible under the bottom scrim; the panel is a
 * fixed showcase and does not follow the light/dark theme tokens.
 */
interface Slide {
  key: string;
  Icon: Icon;
  background: string;
  foreground: string;
}

const SLIDES: readonly Slide[] = [
  { key: 'waste', Icon: BowlFood, background: '#c7572f', foreground: '#fbf6ee' },
  { key: 'revenue', Icon: Coins, background: '#d98324', foreground: '#2a211a' },
  { key: 'closing', Icon: Clock, background: '#241d18', foreground: '#e89a2c' },
  { key: 'easy', Icon: HandTap, background: '#9a5b12', foreground: '#f2cdaf' },
  { key: 'guests', Icon: UsersThree, background: '#b34d28', foreground: '#fbefd9' },
  { key: 'greener', Icon: Leaf, background: '#33693f', foreground: '#f4ece1' },
];

// A faint scatter of food icons behind the main one; fixed positions so the
// layout is stable between renders.
const SCATTER: readonly { Icon: Icon; left: string; top: string; rotate: number }[] = [
  { Icon: Bread, left: '8%', top: '9%', rotate: -10 },
  { Icon: Coffee, left: '78%', top: '7%', rotate: 8 },
  { Icon: Pizza, left: '84%', top: '46%', rotate: -6 },
  { Icon: Cookie, left: '6%', top: '44%', rotate: 12 },
  { Icon: Carrot, left: '40%', top: '4%', rotate: -18 },
  { Icon: Hamburger, left: '62%', top: '58%', rotate: 6 },
];

const AUTOPLAY_MS = 5500;

const SCRIM =
  'linear-gradient(to top, rgba(18,13,9,0.62) 0%, rgba(18,13,9,0.18) 38%, rgba(18,13,9,0) 62%)';

/** The right-hand slider: crossfading brand illustrations with value-prop captions. */
export function AuthSlider() {
  const { t } = useTranslation('venue');
  const [active, setActive] = useState(0);

  // Autoplay; jumping via an indicator resets the cycle (the effect re-runs
  // whenever `active` changes because a click sets it directly).
  useEffect(() => {
    const id = window.setInterval(() => setActive((s) => (s + 1) % SLIDES.length), AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [active]);

  const indexLabel = `0${active + 1} / 0${SLIDES.length}`;

  return (
    <div
      style={{
        width: '56%',
        position: 'relative',
        overflow: 'hidden',
        background: '#15110d',
      }}
    >
      {SLIDES.map((slide, i) => (
        <div
          key={slide.key}
          data-slide={slide.key}
          aria-hidden={i !== active}
          style={{
            position: 'absolute',
            inset: 0,
            background: slide.background,
            color: slide.foreground,
            opacity: i === active ? 1 : 0,
            transition: 'opacity 1.15s ease',
          }}
        >
          <div
            data-part="art"
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              animation: i === active ? 'zken 8s ease-out forwards' : 'none',
              willChange: 'transform',
            }}
          >
            {SCATTER.map(({ Icon: SmallIcon, left, top, rotate }) => (
              <SmallIcon
                key={`${left}-${top}`}
                weight="light"
                size={56}
                style={{
                  position: 'absolute',
                  left,
                  top,
                  opacity: 0.16,
                  transform: `rotate(${rotate}deg)`,
                }}
              />
            ))}
            <slide.Icon
              weight="thin"
              size={220}
              style={{ position: 'absolute', left: '50%', top: '38%', translate: '-50% -50%' }}
            />
          </div>
          <div style={{ position: 'absolute', inset: 0, background: SCRIM }} />
          <div style={{ position: 'absolute', left: 48, bottom: 56, right: 48 }}>
            <div
              style={{
                fontFamily: "'Commissioner Variable', sans-serif",
                fontSize: '11.5px',
                fontWeight: 500,
                letterSpacing: '0.2em',
                textTransform: 'uppercase',
                color: 'rgba(255,255,255,0.66)',
                marginBottom: 12,
              }}
            >
              {t(`slider.${slide.key}.kicker`)}
            </div>
            <div
              style={{
                fontFamily: "'Bitter Variable', serif",
                fontStyle: 'italic',
                fontSize: '30px',
                fontWeight: 500,
                lineHeight: 1.2,
                color: '#fff',
                maxWidth: 440,
              }}
            >
              {t(`slider.${slide.key}.caption`)}
            </div>
          </div>
        </div>
      ))}

      {/* indicators */}
      <div
        style={{
          position: 'absolute',
          right: 48,
          bottom: 60,
          zIndex: 6,
          display: 'flex',
          alignItems: 'center',
          gap: 18,
        }}
      >
        <span
          style={{
            fontFamily: "'Commissioner Variable', sans-serif",
            fontSize: '12px',
            fontWeight: 500,
            letterSpacing: '0.08em',
            color: 'rgba(255,255,255,0.78)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {indexLabel}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          {SLIDES.map((slide, i) => (
            <button
              key={slide.key}
              type="button"
              onClick={() => setActive(i)}
              aria-label={t(`slider.${slide.key}.kicker`)}
              aria-current={i === active}
              style={{
                height: '2px',
                width: i === active ? '26px' : '14px',
                borderRadius: '2px',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                background: i === active ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.38)',
                transition: 'width .4s ease, background .4s ease',
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
