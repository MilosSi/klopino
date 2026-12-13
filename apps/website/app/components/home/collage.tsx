/**
 * The food collage section ("Iz današnje vitrine") — four overlapping
 * food-art tiles at exact positions/rotations, an amber "pred zatvaranje" sticker, and a hover lift
 * that keeps each tile's baked-in rotation (see `.collage-tile` in app.css
 * for why that's a CSS custom property rather than a Tailwind
 * arbitrary-value class).
 */
import type { ComponentType, CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import { FoodArt, type FoodArtTone } from '../food-art';
import { BowlIcon, CakeIcon, CoffeeIcon, PizzaIcon, type FoodIconProps } from '../food-icons';

type TileStyle = CSSProperties & { '--tile-rotate': string };

interface CollageTile {
  icon: ComponentType<FoodIconProps>;
  tone: FoodArtTone;
  altKey: '1' | '2' | '3' | '4';
  style: TileStyle;
}

// Positions, sizes and rotations are fixed by the design.
const TILES: readonly CollageTile[] = [
  {
    icon: BowlIcon,
    tone: 'peach',
    altKey: '1',
    style: { left: 0, top: '4%', width: '52%', height: '64%', '--tile-rotate': '-4deg' },
  },
  {
    icon: CakeIcon,
    tone: 'amber',
    altKey: '2',
    style: { right: '2%', top: 0, width: '44%', height: '48%', '--tile-rotate': '3deg' },
  },
  {
    icon: PizzaIcon,
    tone: 'terracotta',
    altKey: '3',
    style: { right: '8%', bottom: '2%', width: '50%', height: '46%', '--tile-rotate': '-2deg' },
  },
  {
    icon: CoffeeIcon,
    tone: 'sand',
    altKey: '4',
    style: { left: '6%', bottom: 0, width: '34%', height: '34%', '--tile-rotate': '5deg' },
  },
];

export function Collage() {
  const { t } = useTranslation('website');

  return (
    <section className="overflow-hidden bg-ink text-dark-heading">
      <div
        className="mx-auto grid max-w-[1240px] items-center gap-[clamp(28px,4vw,56px)]"
        style={{
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,420px), 1fr))',
          padding: 'clamp(52px,6.5vw,92px) clamp(24px,5vw,64px)',
        }}
      >
        <div>
          <Reveal
            as="h2"
            index={0}
            className="font-display font-semibold"
            style={{
              fontSize: 'clamp(32px,4.4vw,58px)',
              lineHeight: 1.02,
              letterSpacing: '-0.03em',
            }}
          >
            {t('homepage.collage.titleLine1')}
            <br />
            <span className="text-amber">{t('homepage.collage.titleLine2')}</span>
          </Reveal>
          <Reveal
            as="p"
            index={1}
            className="mt-[18px] max-w-[400px] text-dark-body"
            style={{ fontSize: 16, lineHeight: 1.6 }}
          >
            {t('homepage.collage.paragraph')}
          </Reveal>
        </div>

        <Reveal
          as="div"
          index={1}
          className="relative"
          style={{ height: 'clamp(320px,34vw,400px)' }}
        >
          {TILES.map((tile) => (
            <div
              key={tile.altKey}
              className="collage-tile absolute overflow-hidden rounded-lg shadow-on-dark"
              style={tile.style}
            >
              <FoodArt
                icon={tile.icon}
                tone={tile.tone}
                label={t(`homepage.collage.alts.${tile.altKey}`)}
              />
            </div>
          ))}
          <div
            className="absolute z-[3] whitespace-nowrap rounded-full bg-amber px-[15px] py-[9px] font-mono text-[11.5px] font-bold uppercase tracking-[0.06em] text-ink shadow-sticker-amber"
            style={{
              left: '44%',
              top: '44%',
              transform: 'rotate(-6deg)',
              animation: 'fl3 7.5s ease-in-out infinite',
            }}
          >
            {t('homepage.collage.sticker')}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
