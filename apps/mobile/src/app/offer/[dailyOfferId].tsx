import type { BuyerCategoryOffer } from '@so/contracts';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  CalendarX,
  CheckCircle,
  // Alone among the icons here, plain `Circle` has no legacy alias export.
  CircleIcon,
  Clock,
  Heart,
  MapPin,
  SealCheck,
  ShareNetwork,
  Star,
  Target,
  Tote,
  X,
} from 'phosphor-react-native';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../../lib/api-client';
import { useErrorText } from '../../lib/error-text';
import { useFollowVenue, useMyFollows, useUnfollowVenue } from '../../lib/follows';
import {
  freeToken,
  tokenArmedAt,
  useArmToken,
  useDisarmToken,
  useMyPriorityTokens,
} from '../../lib/priority-tokens';
import {
  CURRENCY_UNIT,
  formatAmount,
  formatDistance,
  formatPrice,
  formatStars,
  formatTime,
  formatWindow,
  haversineMeters,
  pluralCategory,
} from '../../lib/format';
import { useDeviceLocation } from '../../lib/location';
import { detailSelection, totalRemaining } from '../../lib/discover-view';
import { useOffers } from '../../lib/offers';
import { useReserve } from '../../lib/reservations';
import { useNow } from '../../lib/use-now';
import { PriorityConfirm } from '../../ui/priority-confirm';
import { Button } from '../../ui/button';
import { MonoLabel } from '../../ui/mono-label';
import { VENUE_TYPE_ICON } from '../../ui/offer-card';
import { sheetShadow } from '../../ui/shadows';
import { useThemeColors } from '../../ui/theme-colors';

/** Round floating control over the hero (back / share). */
function HeroCircle({
  onPress,
  label,
  children,
}: {
  onPress: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface"
    >
      {children}
    </Pressable>
  );
}

/**
 * Offer detail. Two taps from the list to a reservation:
 * card → this screen → "Rezerviši kesu". The hero is the chain logo / venue-type
 * glyph (no venue photos in the MVP model). Payment happens at pickup — the
 * sticky bottom says so, twice.
 */
export default function OfferDetailScreen() {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const errorText = useErrorText();
  const location = useDeviceLocation();
  const now = useNow();
  const { dailyOfferId } = useLocalSearchParams<{ dailyOfferId: string }>();

  // The category the buyer picked; null until they tap the picker, so the
  // routed offer (list tap / push, both land on a concrete category line)
  // stands in. The whole LINE is kept, not just its id: if the venue closes
  // that category mid-session it must stay on screen as unavailable rather
  // than the buyer being switched onto another price.
  const [picked, setPicked] = useState<BuyerCategoryOffer | null>(null);
  const pickedId = picked?.dailyOfferId ?? dailyOfferId;

  // The browse list is the source (cached ≤30s); no per-offer endpoint in MVP.
  // Groups are per venue — find the one CONTAINING the routed offer id
  // (or the picked one, which outlives a routed line that has closed).
  const offers = useOffers(null);
  const offer = offers.data?.find((group) =>
    group.offers.some(
      (line) => line.dailyOfferId === dailyOfferId || line.dailyOfferId === pickedId,
    ),
  );
  const selection = offer ? detailSelection(offer, dailyOfferId, picked) : null;
  const selected = selection?.line;
  const vanished = selection?.vanished ?? false;

  const reserve = useReserve();
  const follows = useMyFollows();
  const followVenue = useFollowVenue();
  const unfollowVenue = useUnfollowVenue();
  const priorityTokens = useMyPriorityTokens();
  const armToken = useArmToken();
  const disarmToken = useDisarmToken();
  const [failCode, setFailCode] = useState<unknown>(null);
  const [priorityConfirmOpen, setPriorityConfirmOpen] = useState(false);
  const following = follows.data?.some((follow) => follow.venueId === offer?.venue.id) ?? false;

  if (offers.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }

  if (!offer || !selected) {
    return (
      <View className="flex-1 items-center justify-center gap-6 bg-bg px-8">
        <Text className="text-center font-display text-xl text-ink">
          {t('offer.unavailableTitle')}
        </Text>
        <Text className="text-center font-sans text-[15px] leading-[1.55] text-muted">
          {t('offer.unavailableBody')}
        </Text>
        <Button label={t('common.back')} variant="outline" onPress={() => router.back()} />
      </View>
    );
  }

  const TypeIcon = VENUE_TYPE_ICON[offer.venue.type];
  const window = formatWindow(offer.windowStartUtc, offer.windowEndUtc, i18n.language);
  const distance = location.coords
    ? formatDistance(haversineMeters(location.coords, offer.venue), i18n.language)
    : null;
  const bagsKey = `offer.remaining.${pluralCategory(i18n.language, selected.bagCountRemaining)}`;
  // The hero pill speaks for the whole venue day; the button for the SELECTED bag.
  const allSoldOut = totalRemaining(offer) === 0;
  const soldOut = selected.bagCountRemaining <= 0;
  // The picker lists the group's live lines PLUS the buyer's pick when the
  // venue has closed it — so the row they chose never just disappears.
  const pickerLines = vanished ? [...offer.offers, selected] : offer.offers;
  const cancellable = offer.cancellableUntil.getTime() > now.getTime();

  const onReserve = () => {
    setFailCode(null);
    reserve.mutate(
      { dailyOfferId: selected.dailyOfferId },
      {
        onSuccess: () => router.replace('/reservations'),
        onError: (error) => {
          // No verified email → the reserve gate: send them to fix it.
          if (error instanceof ApiError && error.code === 'RESERVATION_EMAIL_UNVERIFIED') {
            router.push('/verify-email');
            return;
          }
          setFailCode(error);
        },
      },
    );
  };

  return (
    <View className="flex-1 bg-bg">
      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1 }}>
        {/* Hero 300px: full-bleed chain visual (runs under the sheet), or the
            type glyph on the accent-soft block when the chain has no logo. */}
        <View className="h-[300px] items-center justify-center bg-accent-soft">
          {offer.venue.logoUrl ? (
            <Image
              source={{ uri: offer.venue.logoUrl }}
              style={{ position: 'absolute', width: '100%', height: '100%' }}
              contentFit="cover"
              transition={150}
            />
          ) : (
            <TypeIcon size={64} color={c.muted} weight="duotone" />
          )}
          {allSoldOut ? (
            <View className="absolute bottom-9 rounded-full bg-warning px-[13px] py-[6px]">
              <Text className="font-sans-semibold text-[13px] text-white">
                {t('offer.soldOut')}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Sheet over the hero (radius 24, −22px overlap, upward shadow). */}
        <View
          className="-mt-[22px] flex-1 rounded-t-[24px] bg-surface px-[22px] pb-[22px] pt-6"
          style={sheetShadow}
        >
          <Text className="font-mono text-[11px] uppercase tracking-[0.09em] text-primary-text">
            {t(`venueType.${offer.venue.type}`)}
          </Text>
          <Text className="mt-[7px] font-display-bold text-[28px] leading-[1.12] text-ink">
            {offer.venue.name}
          </Text>
          {/* O14/O15 social proof — server-computed; absent = nothing shown. */}
          {offer.venue.rating || offer.venue.reliable ? (
            <View className="mt-2.5 flex-row items-center gap-3">
              {offer.venue.rating ? (
                <View className="flex-row items-center gap-1.5">
                  <Star size={16} color={c.accent} weight="fill" />
                  <Text className="font-sans-semibold text-[15px] text-ink tabular-nums">
                    {formatStars(offer.venue.rating.avg, i18n.language)}
                  </Text>
                  <Text className="font-sans text-[13.5px] text-muted tabular-nums">
                    ({offer.venue.rating.count})
                  </Text>
                </View>
              ) : null}
              {offer.venue.reliable ? (
                <View className="flex-row items-center gap-1 rounded-full bg-success-soft px-2.5 py-1">
                  <SealCheck size={14} color={c.successInk} weight="fill" />
                  <Text className="font-sans-semibold text-[12.5px] text-success-ink">
                    {t('rating.reliable')}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <View className="mt-5 gap-3">
            <View className="flex-row items-center gap-[11px]">
              <MapPin size={19} color={c.muted} weight="regular" />
              <Text className="flex-1 font-sans text-[15px] text-ink">
                {offer.venue.address}
                {distance ? <Text className="text-muted"> · {distance}</Text> : null}
              </Text>
            </View>
            <View className="flex-row items-center gap-[11px]">
              <Clock size={19} color={c.muted} weight="regular" />
              <Text className="flex-1 font-sans text-[15px] text-ink">
                {t('offer.windowToday')} <Text className="font-sans-semibold">{window}</Text>
              </Text>
            </View>
            <View className="flex-row items-center gap-[11px]">
              <Tote size={19} color={c.muted} weight="regular" />
              <Text className="flex-1 font-sans text-[15px] text-ink">
                {vanished
                  ? t('offer.categoryGone')
                  : t(bagsKey, { count: selected.bagCountRemaining })}
              </Text>
            </View>
            {/* O13: aim a free priority token at THIS venue (any venue — not
                just followed ones); its next publish auto-reserves. */}
            {(() => {
              const tokenList = priorityTokens.data ?? [];
              const armed = tokenArmedAt(tokenList, offer.venue.id);
              if (armed) {
                return (
                  <View className="flex-row items-center gap-[11px]">
                    <Target size={19} color={c.accent} weight="fill" />
                    <Text className="flex-1 font-sans text-[15px] text-ink">
                      {t('offer.priorityArmed')}
                    </Text>
                    <Pressable
                      onPress={() => disarmToken.mutate(armed.id)}
                      accessibilityRole="button"
                      accessibilityLabel={t('profile.priorityDisarm')}
                      className="h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-2"
                    >
                      <X size={14} color={c.muted} weight="bold" />
                    </Pressable>
                  </View>
                );
              }
              const free = freeToken(tokenList);
              if (!free) return null;
              return (
                <>
                  <Pressable
                    onPress={() => setPriorityConfirmOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel={t('offer.priorityUse')}
                    className="flex-row items-center gap-[11px]"
                  >
                    <Target size={19} color={c.primary} weight="bold" />
                    <Text className="flex-1 font-sans-semibold text-[15px] text-primary-text">
                      {t('offer.priorityUse')}
                    </Text>
                  </Pressable>
                  <PriorityConfirm
                    visible={priorityConfirmOpen}
                    token={free}
                    tokenList={tokenList}
                    venueName={offer.venue.name}
                    loading={armToken.isPending}
                    onConfirm={() =>
                      armToken.mutate(
                        { tokenId: free.id, venueId: offer.venue.id },
                        { onSettled: () => setPriorityConfirmOpen(false) },
                      )
                    }
                    onCancel={() => setPriorityConfirmOpen(false)}
                  />
                </>
              );
            })()}
            {/* The cancel rule, BEFORE reserving — deadline arrives as data. */}
            <View className="flex-row items-center gap-[11px]">
              <CalendarX size={19} color={c.muted} weight="regular" />
              <Text className="flex-1 font-sans text-[15px] text-ink">
                {cancellable ? (
                  <Trans
                    i18nKey="offer.cancelUntil"
                    values={{ time: formatTime(offer.cancellableUntil, i18n.language) }}
                    components={{ strong: <Text className="font-sans-semibold" /> }}
                  />
                ) : (
                  t('offer.cancelClosed')
                )}
              </Text>
            </View>
          </View>

          <View className="my-5 h-px bg-border" />

          <MonoLabel className="mb-2.5">{t('offer.whatYouGet')}</MonoLabel>
          <Text className="font-sans text-[15px] leading-[1.6] text-ink">
            {/* O12: the venue's own copy when it wrote one; otherwise the
                platform per-type description. */}
            {offer.venue.bagDescription ?? t(`offer.description.${offer.venue.type}`)}
          </Text>

          {/* Several categories → the „Izaberi kesu" picker above the
              price card. Single-category days render exactly as before. */}
          {pickerLines.length > 1 ? (
            <>
              <View className="mt-5">
                <MonoLabel className="mb-2.5">{t('offer.chooseBag')}</MonoLabel>
              </View>
              <View
                accessibilityRole="radiogroup"
                className="overflow-hidden rounded-[16px] border border-border bg-surface"
              >
                {pickerLines.map((line, index) => {
                  const active = line.dailyOfferId === selected.dailyOfferId;
                  // The buyer's own pick, withdrawn by the venue: same disabled
                  // treatment as sold out, its own (accurate) reason.
                  const lineGone = active && vanished;
                  const lineSoldOut = !lineGone && line.bagCountRemaining <= 0;
                  const lineBagsKey = `offer.remaining.${pluralCategory(
                    i18n.language,
                    line.bagCountRemaining,
                  )}`;
                  return (
                    <View key={line.dailyOfferId}>
                      {index > 0 ? <View className="h-px bg-border" /> : null}
                      <Pressable
                        disabled={lineSoldOut || lineGone}
                        onPress={() => setPicked(line)}
                        accessibilityRole="radio"
                        accessibilityState={{
                          selected: active,
                          disabled: lineSoldOut || lineGone,
                        }}
                        accessibilityLabel={t(`offer.category.${line.category}`)}
                        className={`flex-row items-center gap-[11px] px-4 py-3.5 ${
                          active ? 'bg-surface-2' : ''
                        } ${lineSoldOut || lineGone ? 'opacity-50' : ''}`}
                      >
                        {active ? (
                          <CheckCircle size={20} color={c.primary} weight="fill" />
                        ) : (
                          <CircleIcon size={20} color={c.muted} weight="regular" />
                        )}
                        <View className="min-w-0 flex-1">
                          <Text className="font-sans-semibold text-[15px] text-ink">
                            {t(`offer.category.${line.category}`)}
                          </Text>
                          <Text className="mt-0.5 font-sans text-[13px] text-muted">
                            {lineGone
                              ? t('offer.categoryGone')
                              : lineSoldOut
                                ? t('offer.soldOutCategory')
                                : t(lineBagsKey, { count: line.bagCountRemaining })}
                          </Text>
                        </View>
                        <Text className="font-sans-semibold text-[15px] text-ink tabular-nums">
                          {formatPrice(line.price, i18n.language)}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </>
          ) : null}

          {/* Price card: the amount + "you pay at the venue" + the honey value pill. */}
          <View className="mt-5 flex-row items-center justify-between rounded-[16px] border border-border bg-surface-2 px-[18px] py-4">
            <View>
              <View className="flex-row items-baseline gap-1.5">
                <Text className="font-display-bold text-[34px] text-ink tabular-nums">
                  {formatAmount(selected.price, i18n.language)}
                </Text>
                <Text className="font-sans-semibold text-base text-muted">{CURRENCY_UNIT}</Text>
              </View>
              <Text className="mt-0.5 font-sans text-[13px] text-muted">
                {t('offer.payAtVenue')}
              </Text>
            </View>
            <View className="rounded-full bg-accent-soft px-[13px] py-2">
              <Text className="font-sans-semibold text-[13px] text-accent-ink">
                {t('offer.value')}
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Floating hero controls (over the scroll, below the status bar). */}
      <View
        pointerEvents="box-none"
        className="absolute left-5 right-5 flex-row justify-between"
        style={{ top: insets.top + 8 }}
      >
        <HeroCircle onPress={() => router.back()} label={t('common.back')}>
          <ArrowLeft size={22} color={c.ink} weight="regular" />
        </HeroCircle>
        <View className="flex-row gap-2.5">
          {/* Favorites: follow this venue → push the moment it publishes. */}
          <HeroCircle
            onPress={() =>
              following ? unfollowVenue.mutate(offer.venue.id) : followVenue.mutate(offer.venue.id)
            }
            label={following ? t('offer.unfollowLabel') : t('offer.followLabel')}
          >
            <Heart
              size={20}
              color={following ? c.primary : c.ink}
              weight={following ? 'fill' : 'regular'}
            />
          </HeroCircle>
          <HeroCircle
            onPress={() =>
              void Share.share({
                message: t('offer.shareMessage', {
                  venue: offer.venue.name,
                  price: selected.price,
                }),
              })
            }
            label={t('offer.share')}
          >
            <ShareNetwork size={20} color={c.ink} weight="regular" />
          </HeroCircle>
        </View>
      </View>

      {/* Sticky bottom: free-reservation note + the ONE terracotta action. */}
      <View
        className="border-t border-border bg-surface px-[22px] pt-3"
        style={{ paddingBottom: insets.bottom + 14 }}
      >
        {failCode ? (
          <Text className="mb-2 text-center font-sans-medium text-[13px] text-danger-ink">
            {errorText(failCode)}
          </Text>
        ) : null}
        <Text className="mb-[9px] text-center font-sans text-[12.5px] text-muted">
          {vanished ? t('offer.categoryGone') : t('offer.freeNote')}
        </Text>
        <Button
          label={t('offer.reserve')}
          onPress={onReserve}
          loading={reserve.isPending}
          disabled={soldOut || vanished}
        />
      </View>
    </View>
  );
}
