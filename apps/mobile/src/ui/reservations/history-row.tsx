import type {
  BuyerDisputeResponse,
  BuyerReservationResponse,
  ReservationStatus,
} from '@so/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useErrorText } from '../../lib/error-text';
import { formatDate, formatPrice } from '../../lib/format';
import { useRateReservation } from '../../lib/ratings';
import { canRate } from '../../lib/reservation-view';
import { StarPicker, Stars } from '../stars';
import { StatusPill, type Tone } from '../status-pill';
import { useThemeColors } from '../theme-colors';

// Human status per outcome (never a raw enum in UI) — exhaustive over the
// domain. History pills stay QUIET (design 03B): success only for collected,
// everything unrealized is neutral, honey marks a still-active reservation.
const STATUS_TONE: Record<ReservationStatus, Tone> = {
  RESERVED: 'honey',
  CANCELLED_ON_TIME: 'neutral',
  CANCELLED_LATE: 'neutral',
  CANCELLED_BY_VENUE: 'neutral',
  COLLECTED: 'success',
  AUTO_CLOSED: 'neutral',
  NO_SHOW: 'neutral',
};

export function HistoryRow({
  reservation,
  dispute,
  now,
  reserveAgainOfferId,
}: {
  reservation: BuyerReservationResponse;
  dispute: BuyerDisputeResponse | null;
  now: Date;
  /** Today's live offer at this venue, when there is one to jump to. */
  reserveAgainOfferId: string | null;
}) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const errorText = useErrorText();
  const rate = useRateReservation();
  const c = useThemeColors();
  const reduced = useReducedMotion();
  const [rateOpen, setRateOpen] = useState(false);
  const [pickedStars, setPickedStars] = useState<number | null>(null);

  // S7a entry: a marked NO_SHOW is disputable until the API-provided deadline;
  // once reported, the row leads to the dispute status instead.
  const disputable =
    !dispute &&
    reservation.status === 'NO_SHOW' &&
    reservation.disputableUntil !== null &&
    now.getTime() <= reservation.disputableUntil.getTime();
  const onPress = dispute
    ? () => router.push({ pathname: '/dispute/[disputeId]', params: { disputeId: dispute.id } })
    : disputable
      ? () =>
          router.push({
            pathname: '/dispute/new/[reservationId]',
            params: { reservationId: reservation.id },
          })
      : null;

  const rateable = reservation.rating === null && canRate(reservation, now);

  // O14: rating is CONFIRMED — "Oceni kesu" expands a FULL-WIDTH panel
  // under the row (stars now, text one day, everything centered) and the
  // button submits; a tap on a star only selects.
  const ratePanel =
    rateable && rateOpen ? (
      <Animated.View entering={reduced ? undefined : FadeInDown.duration(220)}>
        <View className="mx-4 mb-3.5 items-center rounded-[14px] border border-border bg-surface-2 px-4 py-4">
          {rate.isSuccess ? (
            <Text className="font-sans-semibold text-[13.5px] text-success-ink">
              {t('rating.thanks')}
            </Text>
          ) : (
            <>
              <StarPicker value={pickedStars} onChange={setPickedStars} disabled={rate.isPending} />
              {rate.isError ? (
                <Text className="mt-2 text-center font-sans text-[12.5px] text-danger-ink">
                  {errorText(rate.error)}
                </Text>
              ) : null}
              <View className="mt-3.5 flex-row items-center justify-center gap-5">
                <Pressable
                  disabled={pickedStars === null || rate.isPending}
                  onPress={() =>
                    pickedStars !== null &&
                    rate.mutate({ reservationId: reservation.id, stars: pickedStars })
                  }
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: pickedStars === null || rate.isPending,
                    busy: rate.isPending,
                  }}
                  className={`h-10 items-center justify-center rounded-[12px] bg-primary-strong px-6 ${
                    pickedStars === null || rate.isPending ? 'opacity-50' : ''
                  }`}
                >
                  {rate.isPending ? (
                    <ActivityIndicator size="small" color={c.onPrimary} />
                  ) : (
                    <Text className="font-sans-semibold text-[14px] text-on-primary">
                      {t('rating.submit')}
                    </Text>
                  )}
                </Pressable>
                <Pressable
                  disabled={rate.isPending}
                  onPress={() => {
                    setRateOpen(false);
                    setPickedStars(null);
                  }}
                  accessibilityRole="button"
                >
                  <Text className="font-sans text-[13.5px] text-muted">{t('common.cancel')}</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </Animated.View>
    ) : null;

  const body = (
    <View className="flex-row items-center gap-3 px-4 py-3.5">
      <View className="min-w-0 flex-1">
        <Text className="font-display text-base text-ink" numberOfLines={1}>
          {reservation.venue.name}
        </Text>
        <Text className="mt-0.5 font-sans text-[13px] text-muted tabular-nums">
          {formatDate(reservation.windowStartUtc, i18n.language)} ·{' '}
          {t(`offer.category.${reservation.category}`)} ·{' '}
          {formatPrice(reservation.price, i18n.language)}
        </Text>
        {reservation.rating !== null ? (
          <View className="mt-1.5">
            <Stars value={reservation.rating} />
          </View>
        ) : rateable && !rateOpen ? (
          <Pressable
            onPress={() => setRateOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('rating.rate')}
          >
            <Text className="mt-1 font-sans-semibold text-[13px] text-primary-text">
              {t('rating.rate')}
            </Text>
          </Pressable>
        ) : null}
        {reservation.status === 'COLLECTED' && reserveAgainOfferId ? (
          // The satisfied-customer loop: this venue has bags TODAY.
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/offer/[dailyOfferId]',
                params: { dailyOfferId: reserveAgainOfferId },
              })
            }
            accessibilityRole="button"
            accessibilityLabel={`${t('reservations.reserveAgain')} · ${reservation.venue.name}`}
          >
            <Text className="mt-1 font-sans-semibold text-[13px] text-primary-text">
              {t('reservations.reserveAgain')}
            </Text>
          </Pressable>
        ) : null}
        {reservation.status === 'NO_SHOW' ? (
          // Why this matters: a no-show carries a strike — without this line the
          // buyer has no idea what happened to their account or why to react.
          <Text className="mt-1 font-sans text-[13px] leading-[1.45] text-warning-ink">
            {t('dispute.noShowNote')}
          </Text>
        ) : null}
        {onPress ? (
          <Text className="mt-1 font-sans-semibold text-[13px] text-primary-text">
            {dispute ? t('dispute.viewReport') : t('dispute.report')}
          </Text>
        ) : null}
      </View>
      <StatusPill
        tone={STATUS_TONE[reservation.status]}
        label={t(`reservationStatus.${reservation.status}`)}
        dot={false}
      />
    </View>
  );

  if (!onPress)
    return (
      <View>
        {body}
        {ratePanel}
      </View>
    );
  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${reservation.venue.name} · ${
          dispute ? t('dispute.viewReport') : t('dispute.report')
        }`}
      >
        {body}
      </Pressable>
      {ratePanel}
    </View>
  );
}
