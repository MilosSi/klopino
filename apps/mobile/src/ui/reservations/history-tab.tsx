import type { BuyerReservationResponse } from '@so/contracts';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { firstLiveOffer, todaysOfferForVenue } from '../../lib/discover-view';
import {
  belgradeMonthKey,
  formatMonthYear,
  isSameBelgradeMonth,
  pluralCategory,
} from '../../lib/format';
import { useMyDisputes } from '../../lib/disputes';
import { groupByBelgradeMonth, historySummary, statusGroup } from '../../lib/reservation-view';
import { useNow } from '../../lib/use-now';
import { useOffers } from '../../lib/offers';
import { Chip } from '../chip';
import { MonoLabel } from '../mono-label';
import { useThemeColors } from '../theme-colors';
import { HistoryRow } from './history-row';

/** History filter chips: all + the three outcome groups. */
const HISTORY_FILTERS = ['all', 'collected', 'cancelled', 'expired'] as const;
type HistoryFilter = (typeof HISTORY_FILTERS)[number];

const INITIAL_MONTHS = 3;

/**
 * Istorija sub-tab (design 03B): two summary cards (honey ONLY on the
 * saved-value one), filter chips, one section card per Belgrade month. Older
 * months stream in on scroll (infinite scroll rather than a
 * show-older button) — new groups fade in; the end of the list stays visible.
 */
export function HistoryTab({
  history,
  refreshing,
  onRefresh,
}: {
  history: BuyerReservationResponse[];
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const now = useNow();
  const reduced = useReducedMotion();
  const disputes = useMyDisputes();
  // "Rezerviši ponovo" needs today's live offers (shared 30s browse cache).
  const offers = useOffers(null);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [visibleMonths, setVisibleMonths] = useState(INITIAL_MONTHS);
  // Edge-triggered sentinel: fire once when the scroll ENTERS the bottom zone,
  // re-arm only after it leaves — no burst of reveals while resting at the end.
  const nearEndRef = useRef(false);

  const summary = historySummary(history);
  const filtered =
    filter === 'all' ? history : history.filter((row) => statusGroup(row.status) === filter);
  const groups = groupByBelgradeMonth(filtered);
  const shown = groups.slice(0, visibleMonths);
  const hasMore = groups.length > shown.length;
  const oldest = history[history.length - 1];

  const collectedKey = `reservations.collectedBags.${pluralCategory(
    i18n.language,
    summary.collectedCount,
  )}`;

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    const nearEnd = layoutMeasurement.height + contentOffset.y >= contentSize.height - 240;
    if (nearEnd && !nearEndRef.current && hasMore) {
      setVisibleMonths((count) => count + INITIAL_MONTHS);
    }
    nearEndRef.current = nearEnd;
  };

  return (
    <ScrollView
      className="flex-1"
      contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 16, paddingBottom: 116 }}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} />
      }
    >
      {/* Summary: plain count + the honey value card (honey = savings only). */}
      <View className="flex-row gap-3">
        <View className="flex-1 rounded-[16px] border border-border bg-surface px-4 py-3.5">
          <Text className="font-display-bold text-[26px] text-ink tabular-nums">
            {summary.collectedCount}
          </Text>
          <Text className="mt-0.5 font-sans text-[13px] text-muted">
            {t(collectedKey, { count: summary.collectedCount })}
          </Text>
        </View>
        <View className="flex-1 rounded-[16px] border border-border bg-warning-soft px-4 py-3.5">
          <Text className="font-display-bold text-[26px] text-warning-ink tabular-nums">
            ≈{summary.savedKg}
            <Text className="text-[15px]"> kg</Text>
          </Text>
          <Text className="mt-0.5 font-sans text-[13px] text-warning-ink">
            {t('reservations.savedLabel')}
          </Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="mt-4 flex-none"
        contentContainerStyle={{ gap: 8, paddingBottom: 2 }}
      >
        {HISTORY_FILTERS.map((value) => (
          <Chip
            key={value}
            label={t(`reservations.filter.${value}`)}
            active={filter === value}
            onPress={() => {
              setFilter(value);
              setVisibleMonths(INITIAL_MONTHS);
            }}
          />
        ))}
      </ScrollView>

      {history.length === 0 ? (
        <Text className="px-8 pt-14 text-center font-sans text-[15px] leading-[1.55] text-muted">
          {t('reservations.historyEmpty')}
        </Text>
      ) : filtered.length === 0 ? (
        <Text className="px-8 pt-14 text-center font-sans text-[15px] leading-[1.55] text-muted">
          {t('reservations.filterEmpty')}
        </Text>
      ) : (
        <>
          {shown.map((group) => (
            <Animated.View
              key={group.monthKey}
              entering={reduced ? undefined : FadeInDown.duration(280)}
              // Animated.View is not css-interop registered — style, not className.
              style={{ marginTop: 20 }}
            >
              <View className="mb-2.5 px-0.5">
                <MonoLabel>
                  {isSameBelgradeMonth(group.monthDate, now)
                    ? t('reservations.thisMonth')
                    : formatMonthYear(group.monthDate, i18n.language)}
                </MonoLabel>
              </View>
              <View className="overflow-hidden rounded-[18px] border border-border bg-surface">
                {group.rows.map((row, index) => (
                  <View key={row.id}>
                    {index > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                    <HistoryRow
                      reservation={row}
                      dispute={disputes.data?.find((d) => d.reservationId === row.id) ?? null}
                      now={now}
                      reserveAgainOfferId={(() => {
                        // Browse rows are venue groups — jump to the
                        // first live category line of today's group.
                        const group = todaysOfferForVenue(row.venue.id, offers.data);
                        return group ? (firstLiveOffer(group)?.dailyOfferId ?? null) : null;
                      })()}
                    />
                  </View>
                ))}
              </View>
            </Animated.View>
          ))}

          {hasMore ? (
            <View className="items-center pt-6">
              <ActivityIndicator color={c.primary} />
            </View>
          ) : oldest ? (
            <Text className="pt-6 text-center font-sans text-[13px] text-muted">
              {/* "od marta" — sr/ru need the genitive month, so names come from
                  i18n (Intl only offers the nominative). */}
              {t('reservations.endOfHistory', {
                month: t(
                  `reservations.sinceMonth.m${belgradeMonthKey(oldest.windowStartUtc).slice(5, 7)}`,
                ),
                year: belgradeMonthKey(oldest.windowStartUtc).slice(0, 4),
              })}
            </Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}
