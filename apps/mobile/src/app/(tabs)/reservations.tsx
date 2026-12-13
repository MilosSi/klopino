import type { BuyerReservationResponse } from '@so/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Image as RNImage,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { reservationPhase, splitReservations } from '../../lib/reservation-view';
import { useMyReservations } from '../../lib/reservations';
import { useNow } from '../../lib/use-now';
import { Button } from '../../ui/button';
import { MonoLabel } from '../../ui/mono-label';
import { StatusPill } from '../../ui/status-pill';
import { useThemeColors } from '../../ui/theme-colors';
import { ActiveCard, CollectedCard, OtherActiveRow } from '../../ui/reservations/active-card';
import { HistoryTab } from '../../ui/reservations/history-tab';
import { SubTabs } from '../../ui/reservations/sub-tabs';

const klopinoMark = require('../../../assets/images/klopino-znak-transparent.png') as number;

/** Rezervacija tab: the active karta (03) + the structured history (03B). */
export default function ReservationsScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const now = useNow();
  const reservations = useMyReservations();
  const [tab, setTab] = useState<'active' | 'history'>('active');
  // Held OUTSIDE the karta: after a successful swipe the refetch removes the
  // active reservation, and this keeps the confirmation on screen until "U redu".
  const [collected, setCollected] = useState<BuyerReservationResponse | null>(null);
  // Which active reservation the karta shows (O11 allows several at once);
  // defaults to the soonest window, a tap on an "Ostale aktivne" row switches.
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { active, history } = splitReservations(reservations.data ?? []);
  const karta = active.find((row) => row.id === selectedId) ?? active[0] ?? null;
  const otherActive = active.filter((row) => row !== karta);
  const phase = karta ? reservationPhase(karta, now) : null;

  return (
    <View className="flex-1 bg-bg">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <View className="flex-row items-center justify-between px-[22px] pb-3 pt-3">
          <Text className="font-display-bold text-[24px] text-ink">{t('reservations.title')}</Text>
          {tab === 'active' && phase ? (
            <StatusPill
              tone={phase === 'open' || phase === 'grace' ? 'success' : 'honey'}
              label={
                phase === 'open' || phase === 'grace'
                  ? t('reservations.timeToCollect')
                  : t('reservations.reserved')
              }
            />
          ) : null}
        </View>

        <SubTabs
          tab={tab}
          onChange={setTab}
          labels={{ active: t('reservations.tabActive'), history: t('reservations.tabHistory') }}
        />

        {reservations.isLoading ? (
          <View className="flex-1 items-center pt-24">
            <ActivityIndicator color={c.primary} />
          </View>
        ) : reservations.isError ? (
          <View className="flex-1 items-center gap-4 pt-20">
            <Text className="text-center font-sans text-base text-muted">
              {t('reservations.error')}
            </Text>
            <Pressable onPress={() => void reservations.refetch()}>
              <Text className="font-sans-bold text-sm text-primary-text">{t('common.retry')}</Text>
            </Pressable>
          </View>
        ) : tab === 'history' ? (
          // Owns its ScrollView: the infinite-scroll sentinel needs the events.
          <HistoryTab
            history={history}
            refreshing={reservations.isRefetching}
            onRefresh={() => void reservations.refetch()}
          />
        ) : (
          <ScrollView
            className="flex-1"
            contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 16, paddingBottom: 116 }}
            refreshControl={
              <RefreshControl
                refreshing={reservations.isRefetching}
                onRefresh={() => void reservations.refetch()}
                tintColor={c.primary}
              />
            }
          >
            {collected ? (
              <CollectedCard venueName={collected.venue.name} onDone={() => setCollected(null)} />
            ) : karta ? (
              <>
                <ActiveCard reservation={karta} onCollected={setCollected} />
                {otherActive.length > 0 ? (
                  <View className="mt-7">
                    <View className="mb-2.5 px-0.5">
                      <MonoLabel>{t('reservations.otherActive')}</MonoLabel>
                    </View>
                    <View className="overflow-hidden rounded-[18px] border border-border bg-surface">
                      {otherActive.map((row, index) => (
                        <View key={row.id}>
                          {index > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                          <OtherActiveRow reservation={row} onPress={() => setSelectedId(row.id)} />
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
              </>
            ) : (
              <View className="items-center gap-3 px-8 pt-16">
                <RNImage source={klopinoMark} style={{ width: 48, height: 48, opacity: 0.3 }} />
                <Text className="text-center font-display text-xl text-ink">
                  {t('reservations.emptyTitle')}
                </Text>
                <Text className="text-center font-sans text-[15px] leading-[1.55] text-muted">
                  {t('reservations.emptyBody')}
                </Text>
                <View className="mt-2 self-stretch">
                  <Button
                    label={t('reservations.findBag')}
                    variant="outline"
                    onPress={() => router.navigate('/')}
                  />
                </View>
              </View>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </View>
  );
}
