import type { BuyerReservationResponse } from '@so/contracts';
import { Check, Clock, MapPin } from 'phosphor-react-native';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useErrorText } from '../../lib/error-text';
import {
  formatDate,
  formatDistance,
  formatPrice,
  formatTime,
  formatWindow,
  haversineMeters,
  isSameBelgradeDay,
} from '../../lib/format';
import { currentCoords, useDeviceLocation } from '../../lib/location';
import { mapUrl } from '../../lib/maps';
import { canCancel, formatCountdown, reservationPhase } from '../../lib/reservation-view';
import { useCancelReservation, useSwipeReservation } from '../../lib/reservations';
import { useNow } from '../../lib/use-now';
import { Button } from '../button';
import { cardShadow } from '../shadows';
import { VenueThumb } from '../venue-thumb';
import { SwipeConfirm } from '../swipe-confirm';
import { useThemeColors } from '../theme-colors';

/**
 * Post-swipe confirmation — the collect must not end in a silent list refresh:
 * the karta hands over to this quiet success moment (this is the minimal honest signal).
 */
export function CollectedCard({ venueName, onDone }: { venueName: string; onDone: () => void }) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const reduced = useReducedMotion();
  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(260)}>
      <View
        className="items-center rounded-[22px] border border-border bg-surface px-6 pb-7 pt-9"
        style={cardShadow}
      >
        <View className="h-[72px] w-[72px] items-center justify-center rounded-full bg-success-soft">
          <Check size={36} color={c.successInk} weight="bold" />
        </View>
        <Text className="mt-5 font-display-bold text-[26px] text-ink">
          {t('reservations.collectedTitle')}
        </Text>
        <Text className="mt-2.5 text-center font-sans text-[15px] leading-[1.55] text-muted">
          {t('reservations.collectedBody', { venue: venueName })}
        </Text>
        {/* O14 heads-up: the rating happens LATER, from history, once the bag
            is actually opened — never at the counter. */}
        <Text className="mt-3 text-center font-sans text-[13px] leading-[1.5] text-muted">
          {t('reservations.collectedRateHint')}
        </Text>
        <View className="mt-6 self-stretch">
          <Button label={t('reservations.collectedCta')} variant="outline" onPress={onDone} />
        </View>
      </View>
    </Animated.View>
  );
}

/** The active reservation "karta" — one signature: the big 4-digit code. */
export function ActiveCard({
  reservation,
  onCollected,
}: {
  reservation: BuyerReservationResponse;
  onCollected: (reservation: BuyerReservationResponse) => void;
}) {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const now = useNow();
  const errorText = useErrorText();
  const location = useDeviceLocation();
  const cancel = useCancelReservation();
  const swipe = useSwipeReservation();
  const [actionError, setActionError] = useState<string | null>(null);

  const phase = reservationPhase(reservation, now);
  const window = formatWindow(reservation.windowStartUtc, reservation.windowEndUtc, i18n.language);
  const cancellable = canCancel(reservation, now);
  const deadlineTime = formatTime(reservation.cancellableUntil, i18n.language);

  const onSwipeConfirm = () => {
    setActionError(null);
    void (async () => {
      const coords = await currentCoords();
      if (!coords) {
        setActionError(t('reservations.locationNeeded'));
        return;
      }
      swipe.mutate(
        { reservationId: reservation.id, ...coords },
        {
          onSuccess: (updated) => onCollected(updated),
          onError: (error) => setActionError(errorText(error)),
        },
      );
    })();
  };

  return (
    <View>
      {/* CODE CARD (signature): the staff keys this number in at the register. */}
      <View
        className="items-center rounded-[22px] border border-border bg-surface px-6 pb-7 pt-[30px]"
        style={cardShadow}
      >
        <Text className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          {t('reservations.showCode')}
        </Text>
        <Text
          testID="reservation-code"
          className="my-3.5 font-mono-bold text-ink tabular-nums"
          style={{ fontSize: 82, lineHeight: 84, letterSpacing: 4 }}
        >
          {reservation.code}
        </Text>
        {/* O9/S1: the QR twin of the code — staff with a camera scans instead
            of typing. Fixed white box so it scans in dark mode too. */}
        <View
          className="mb-3.5 items-center rounded-[14px] p-2.5"
          style={{ backgroundColor: '#ffffff' }}
        >
          <QRCode value={reservation.code} size={104} backgroundColor="#ffffff" color="#2a211a" />
        </View>
        <Text className="text-center font-sans text-sm leading-[1.5] text-muted">
          {phase === 'closing'
            ? t('reservations.codeNoteClosing')
            : phase === 'before'
              ? t('reservations.codeNoteBefore')
              : t('reservations.codeNoteOpen')}
        </Text>
      </View>

      {/* Window open → closing countdown; window over → the S2 confirm grace
          (deadline arrives as collectableUntil DATA); grace over → the cron
          owns the outcome and the karta says so instead of playing dead. */}
      {phase === 'open' ? (
        <View className="mt-3.5 flex-row items-center gap-2.5 rounded-[16px] border border-border bg-warning-soft px-4 py-3.5">
          <Clock size={19} color={c.muted} weight="regular" />
          <Text className="flex-1 font-sans text-sm text-ink">
            {t('reservations.closesIn')}{' '}
            <Text className="font-mono-bold text-warning-ink tabular-nums">
              {formatCountdown(reservation.windowEndUtc.getTime() - now.getTime())}
            </Text>
          </Text>
        </View>
      ) : phase === 'grace' ? (
        <View className="mt-3.5 flex-row items-center gap-2.5 rounded-[16px] border border-border bg-warning-soft px-4 py-3.5">
          <Clock size={19} color={c.warningInk} weight="regular" />
          <Text className="flex-1 font-sans text-sm text-ink">
            {t('reservations.windowOverConfirm')}{' '}
            <Text className="font-mono-bold text-warning-ink tabular-nums">
              {formatCountdown(reservation.collectableUntil.getTime() - now.getTime())}
            </Text>
          </Text>
        </View>
      ) : phase === 'closing' ? (
        <View className="mt-3.5 flex-row items-center gap-2.5 rounded-[16px] border border-border bg-surface-2 px-4 py-3.5">
          <Clock size={19} color={c.muted} weight="regular" />
          <Text className="flex-1 font-sans text-sm text-muted">
            {t('reservations.closingNote')}
          </Text>
        </View>
      ) : null}

      {/* Venue card: thumb + name/address + map deep link. */}
      <View className="mt-3.5 flex-row items-center gap-[13px] rounded-[18px] border border-border bg-surface p-4">
        <VenueThumb type={reservation.venue.type} logoUrl={reservation.venue.logoUrl} />
        <View className="min-w-0 flex-1">
          <Text className="font-display text-lg text-ink">{reservation.venue.name}</Text>
          <Text className="mt-0.5 font-sans text-[13.5px] text-muted" numberOfLines={1}>
            {phase === 'open'
              ? `${reservation.venue.address} · ${t('reservations.windowShort', { window })}`
              : `${reservation.venue.address}${
                  location.coords
                    ? ` · ${formatDistance(
                        haversineMeters(location.coords, reservation.venue),
                        i18n.language,
                      )}`
                    : ''
                }`}
          </Text>
          {/* WHICH bag waits at the counter and what to pay for it — O11
              allows a second reservation at the SAME venue the same day. */}
          <Text className="mt-1 font-sans-semibold text-[13px] text-ink tabular-nums">
            {t(`offer.category.${reservation.category}`)} ·{' '}
            {formatPrice(reservation.price, i18n.language)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('reservations.openMap')}
          onPress={() =>
            void Linking.openURL(mapUrl(Platform.OS, reservation.venue, reservation.venue.name))
          }
          className="h-11 w-11 items-center justify-center rounded-[12px] border border-border bg-surface-2"
        >
          <MapPin size={20} color={c.ink} weight="regular" />
        </Pressable>
      </View>

      {/* Before the window: window row + live opening countdown. */}
      {phase === 'before' ? (
        <View className="mt-3.5 overflow-hidden rounded-[18px] border border-border bg-surface">
          <View className="flex-row items-center justify-between px-4 py-[15px]">
            <View className="flex-row items-center gap-[11px]">
              <Clock size={19} color={c.muted} weight="regular" />
              <Text className="font-sans text-[15px] text-ink">{t('reservations.window')}</Text>
            </View>
            <Text className="font-sans-semibold text-[15px] text-ink">{window}</Text>
          </View>
          <View className="h-px bg-border" />
          <View className="flex-row items-center justify-between bg-surface-2 px-4 py-[15px]">
            <Text className="font-sans text-sm text-muted">{t('reservations.opensIn')}</Text>
            <Text className="font-mono-bold text-[17px] text-primary-text tabular-nums">
              {formatCountdown(reservation.windowStartUtc.getTime() - now.getTime())}
            </Text>
          </View>
        </View>
      ) : null}

      {actionError ? (
        <Text className="mt-3 text-center font-sans-medium text-[13px] text-danger-ink">
          {actionError}
        </Text>
      ) : null}

      {phase === 'open' || phase === 'grace' ? (
        <>
          <View className="mt-[22px]">
            <SwipeConfirm
              testID="swipe-collect"
              label={t('reservations.swipe')}
              loading={swipe.isPending}
              onConfirm={onSwipeConfirm}
            />
          </View>
          <Text className="mt-2.5 text-center font-sans text-[13px] text-muted">
            {t('reservations.swipeNote')}
          </Text>
        </>
      ) : phase === 'closing' ? null : (
        <>
          <View className="mt-[18px]">
            <Button
              label={t('reservations.cancel')}
              variant="tonal"
              tone="danger"
              disabled={!cancellable}
              loading={cancel.isPending}
              onPress={() => {
                setActionError(null);
                cancel.mutate(reservation.id, {
                  onError: (error) => setActionError(errorText(error)),
                });
              }}
            />
          </View>
          <Text className="mt-[9px] text-center font-sans text-[13px] text-muted">
            {cancellable ? (
              <Trans
                i18nKey={
                  isSameBelgradeDay(reservation.cancellableUntil, now)
                    ? 'reservations.cancelUntilToday'
                    : 'reservations.cancelUntilOn'
                }
                values={{
                  time: deadlineTime,
                  date: formatDate(reservation.cancellableUntil, i18n.language),
                }}
                components={{ strong: <Text className="font-sans-semibold text-ink" /> }}
              />
            ) : (
              t('reservations.cancelClosed')
            )}
          </Text>
        </>
      )}
    </View>
  );
}

/** A second/third active reservation (O11) — tap brings its karta forward. */
export function OtherActiveRow({
  reservation,
  onPress,
}: {
  reservation: BuyerReservationResponse;
  onPress: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${reservation.venue.name} · ${reservation.code}`}
      className="flex-row items-center gap-3 px-4 py-3.5"
    >
      <VenueThumb type={reservation.venue.type} logoUrl={reservation.venue.logoUrl} />
      <View className="min-w-0 flex-1">
        <Text className="font-display text-base text-ink" numberOfLines={1}>
          {reservation.venue.name}
        </Text>
        <Text className="mt-0.5 font-sans text-[13px] text-muted">
          {formatWindow(reservation.windowStartUtc, reservation.windowEndUtc, i18n.language)} ·{' '}
          {t(`offer.category.${reservation.category}`)}
        </Text>
      </View>
      <Text className="font-mono-bold text-base text-ink tabular-nums">{reservation.code}</Text>
    </Pressable>
  );
}
