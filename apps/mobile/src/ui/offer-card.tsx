import type { BuyerOfferResponse, VenueType } from '@so/contracts';
import { Image } from 'expo-image';
import {
  Bread,
  Cake,
  Clock,
  ForkKnife,
  Heart,
  SealCheck,
  Star,
  Storefront,
  type IconProps,
} from 'phosphor-react-native';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import {
  CURRENCY_UNIT,
  formatAmount,
  formatDistance,
  formatStars,
  formatWindow,
  haversineMeters,
  pluralCategory,
  type LatLng,
} from '../lib/format';
import { totalRemaining } from '../lib/discover-view';
import { useThemeColors } from './theme-colors';

export const VENUE_TYPE_ICON: Record<VenueType, ComponentType<IconProps>> = {
  BAKERY: Bread,
  RESTAURANT: ForkKnife,
  MARKET: Storefront,
  PASTRY: Cake,
};

/**
 * Offer card. The 146px visual is a quiet type-tinted block
 * with the venue-type icon — venues carry no photos in the MVP data model, and
 * stock photos would misrepresent them; real venue photography can slot in later.
 * `following`/`onToggleFollow` render the favorites heart on the visual.
 */
export function OfferCard({
  offer,
  origin,
  following,
  closingSoon,
  onToggleFollow,
}: {
  offer: BuyerOfferResponse;
  origin: LatLng | null;
  following: boolean;
  /** Window ends within 45min — the urgency pill on the visual. */
  closingSoon?: boolean;
  onToggleFollow: () => void;
}) {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const TypeIcon = VENUE_TYPE_ICON[offer.venue.type];

  const window = formatWindow(offer.windowStartUtc, offer.windowEndUtc, i18n.language);
  const distance = origin
    ? formatDistance(haversineMeters(origin, offer.venue), i18n.language)
    : null;
  // One card per venue — the pill counts ALL its categories together.
  const remaining = totalRemaining(offer);
  const bagsKey = `discover.bags.${pluralCategory(i18n.language, remaining)}`;
  const low = remaining <= 1;
  const multiCategory = offer.offers.length > 1;
  const singlePrice = offer.offers[0]?.price ?? offer.priceFrom;

  return (
    <View
      className="overflow-hidden rounded-[18px] border border-border bg-surface"
      style={{
        shadowColor: '#2a211a',
        shadowOpacity: 0.05,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
        elevation: 2,
      }}
    >
      <View className="h-[146px] items-center justify-center bg-accent-soft">
        {offer.venue.logoUrl ? (
          // Full-bleed visual: the photo fills the whole block.
          <Image
            source={{ uri: offer.venue.logoUrl }}
            style={{ position: 'absolute', width: '100%', height: '100%' }}
            contentFit="cover"
            transition={150}
          />
        ) : (
          <TypeIcon size={44} color={c.muted} weight="duotone" />
        )}
        <View className="absolute left-3 top-3 rounded-full bg-white/90 px-[11px] py-[5px]">
          <Text className="font-sans-semibold text-xs text-[#2a211a]">
            {t(`venueType.${offer.venue.type}`)}
          </Text>
        </View>
        <View
          className={`absolute right-3 top-3 rounded-full px-[11px] py-[5px] ${
            low ? 'bg-warning' : 'bg-white/90'
          }`}
        >
          <Text className={`font-sans-semibold text-xs ${low ? 'text-white' : 'text-[#2a211a]'}`}>
            {t(bagsKey, { count: remaining })}
          </Text>
        </View>
        {closingSoon ? (
          <View className="absolute bottom-3 left-3 rounded-full bg-danger px-[11px] py-[5px]">
            <Text className="font-sans-semibold text-xs text-white">
              {t('discover.closingSoon')}
            </Text>
          </View>
        ) : null}
        {/* Favorites heart — same on-photo pill language as the badges above. */}
        <Pressable
          onPress={onToggleFollow}
          accessibilityRole="button"
          accessibilityLabel={following ? t('offer.unfollowLabel') : t('offer.followLabel')}
          className="absolute bottom-3 right-3 h-9 w-9 items-center justify-center rounded-full bg-white/90"
        >
          <Heart
            size={18}
            color={following ? '#c7572f' : '#2a211a'}
            weight={following ? 'fill' : 'regular'}
          />
        </Pressable>
      </View>

      <View className="px-4 pb-4 pt-3.5">
        <Text className="font-display text-[19px] leading-[1.15] text-ink">{offer.venue.name}</Text>
        {/* O14/O15 social proof: the >=20-ratings average and the carrot-only
            reliable badge — both computed server-side, absent = render nothing. */}
        {offer.venue.rating || offer.venue.reliable ? (
          <View className="mt-[7px] flex-row items-center gap-2.5">
            {offer.venue.rating ? (
              <View className="flex-row items-center gap-1">
                <Star size={14} color={c.accent} weight="fill" />
                <Text className="font-sans-semibold text-[13px] text-ink tabular-nums">
                  {formatStars(offer.venue.rating.avg, i18n.language)}
                </Text>
                <Text className="font-sans text-[12.5px] text-muted tabular-nums">
                  ({offer.venue.rating.count})
                </Text>
              </View>
            ) : null}
            {offer.venue.reliable ? (
              <View className="flex-row items-center gap-1 rounded-full bg-success-soft px-2 py-[3px]">
                <SealCheck size={13} color={c.successInk} weight="fill" />
                <Text className="font-sans-semibold text-[12px] text-success-ink">
                  {t('rating.reliable')}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <View className="mt-[7px] flex-row items-center gap-2">
          <Clock size={15} color={c.muted} weight="regular" />
          <Text className="font-sans text-[13.5px] text-muted">
            {t('discover.windowToday', { window })}
            {distance ? ` · ${distance}` : ''}
          </Text>
        </View>
        <View className="my-[13px] h-px bg-border" />
        <View className="flex-row items-end justify-between">
          {multiCategory ? (
            // Several categories → the card advertises the entry price („od
            // 400 RSD"); the detail's picker does the rest.
            <Text className="font-display-bold text-[22px] text-ink tabular-nums">
              {t('offer.priceFrom', { price: formatAmount(offer.priceFrom, i18n.language) })}
            </Text>
          ) : (
            <View className="flex-row items-baseline gap-1.5">
              <Text className="font-display-bold text-[26px] text-ink tabular-nums">
                {formatAmount(singlePrice, i18n.language)}
              </Text>
              <Text className="font-sans-semibold text-sm text-muted">{CURRENCY_UNIT}</Text>
            </View>
          )}
          <View className="rounded-full bg-accent-soft px-[11px] py-1.5">
            <Text className="font-sans-semibold text-[12.5px] text-accent-ink">
              {t('discover.value')}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}
