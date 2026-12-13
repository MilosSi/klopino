/**
 * "Aplikacija" — a centered header, an orbit ring
 * behind the phone (the visual device that makes the 4 benefits read as
 * orbiting the product), and a real app screenshot of the reservation-detail
 * screen (4-digit code + QR) inside the phone bezel.
 */
import { useTranslation } from 'react-i18next';
import { Reveal } from '../use-reveal';
import appReservation from '../../images/app-reservation.png';
import { FoodArt } from '../food-art';
import { CakeIcon } from '../food-icons';

export function AppSection() {
  const { t } = useTranslation('website');

  return (
    <section id="app" className="bg-cream">
      <div
        className="mx-auto max-w-[1240px]"
        style={{ padding: 'clamp(56px,7vw,104px) clamp(24px,5vw,64px)' }}
      >
        <Reveal as="div" index={0} className="mx-auto max-w-[640px] text-center">
          <div className="font-mono text-xs uppercase tracking-[0.14em] text-muted-2">
            {t('homepage.appSection.eyebrow')}
          </div>
          <h2
            className="mt-3.5 font-display font-semibold"
            style={{
              fontSize: 'clamp(30px,4vw,52px)',
              lineHeight: 1.05,
              letterSpacing: '-0.025em',
            }}
          >
            {t('homepage.appSection.title')}
          </h2>
        </Reveal>

        <div
          className="flex flex-wrap items-center justify-center"
          style={{ gap: 'clamp(24px,4vw,52px)', marginTop: 'clamp(34px,5vw,60px)' }}
        >
          <div className="flex flex-1 flex-col gap-[26px]" style={{ maxWidth: 280, minWidth: 220 }}>
            {/* text-center below the flex-wrap breakpoint: this row wraps to
                a single column around ~900px viewport (2 * 220px min columns
                + the 296px phone + gaps no longer fit) -- `lg:` (1024px) is
                the smallest Tailwind breakpoint that's still comfortably
                above that wrap point, so the right-aligned desktop flank
                layout below it never applies while the column is still
                wrapped (which is what made it look broken: right-aligned
                text with nothing to flank). */}
            <Reveal as="div" index={0} className="text-center lg:text-right">
              <div className="font-display text-lg font-semibold">
                {t('homepage.appSection.benefits.1.title')}
              </div>
              <p className="mt-[5px] text-[14.5px] leading-[1.5] text-body-text">
                {t('homepage.appSection.benefits.1.text')}
              </p>
            </Reveal>
            <Reveal as="div" index={1} className="text-center lg:text-right">
              <div className="font-display text-lg font-semibold">
                {t('homepage.appSection.benefits.2.title')}
              </div>
              <p className="mt-[5px] text-[14.5px] leading-[1.5] text-body-text">
                {t('homepage.appSection.benefits.2.text')}
              </p>
            </Reveal>
          </div>

          <Reveal as="div" index={1} className="relative flex-none">
            {/* Orbit ring: the visual device that makes the
                benefits read as orbiting the product. */}
            <div
              aria-hidden="true"
              className="absolute rounded-full border-2 border-dashed border-border-4"
              style={{ inset: -26 }}
            />

            <div
              className="relative rounded-[40px] bg-ink p-[9px] shadow-phone-light"
              style={{ width: 296 }}
            >
              <div className="overflow-hidden rounded-[32px] bg-cream" style={{ height: 552 }}>
                <img
                  src={appReservation}
                  alt={t('homepage.appSection.phone.alt')}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover object-top"
                />
              </div>
            </div>

            <div
              className="absolute rounded-full bg-ink px-[13px] py-2 font-mono text-[11px] uppercase tracking-[0.08em] text-cream"
              style={{
                top: -16,
                left: -34,
                whiteSpace: 'nowrap',
                transform: 'rotate(-7deg)',
                animation: 'fl3 8s ease-in-out infinite',
              }}
            >
              {t('homepage.appSection.phone.stickerNoCard')}
            </div>
            <div
              className="absolute flex items-center gap-[9px] rounded-full border border-border-1 bg-cream px-3.5 py-2.5"
              style={{
                bottom: 64,
                right: -40,
                whiteSpace: 'nowrap',
                transform: 'rotate(4deg)',
                animation: 'fl1 9s ease-in-out infinite .4s',
                // One-off shadow, lighter
                // than the shared `shadow-sticker` token, deliberately not
                // tokenized.
                boxShadow: '0 12px 26px rgba(42,33,26,0.16)',
              }}
            >
              <span className="block h-7 w-7 flex-none overflow-hidden rounded-full">
                <FoodArt icon={CakeIcon} tone="peach" scatter={false} />
              </span>
              <span className="text-[13px] font-semibold text-ink">
                {t('homepage.appSection.phone.stickerLastBag')}
              </span>
            </div>
          </Reveal>

          <div className="flex flex-1 flex-col gap-[26px]" style={{ maxWidth: 280, minWidth: 220 }}>
            {/* Same wrap-breakpoint reasoning as the left column above --
                `text-left` is the desktop flank default (unset before this
                change), made explicit here so the `lg:` variant reads as a
                pair with `text-center`. */}
            <Reveal as="div" index={0} className="text-center lg:text-left">
              <div className="font-display text-lg font-semibold">
                {t('homepage.appSection.benefits.3.title')}
              </div>
              <p className="mt-[5px] text-[14.5px] leading-[1.5] text-body-text">
                {t('homepage.appSection.benefits.3.text')}
              </p>
            </Reveal>
            <Reveal as="div" index={1} className="text-center lg:text-left">
              <div className="font-display text-lg font-semibold">
                {t('homepage.appSection.benefits.4.title')}
              </div>
              <p className="mt-[5px] text-[14.5px] leading-[1.5] text-body-text">
                {t('homepage.appSection.benefits.4.text')}
              </p>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
