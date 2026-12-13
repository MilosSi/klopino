import type { BuyerOfferResponse, VenueType } from '@so/contracts';
import { VENUE_TYPES } from '@so/contracts';
import { useRouter } from 'expo-router';
import { Bell, CaretDown, ListBullets, MapPin, MapTrifold } from 'phosphor-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firstLiveOffer, splitByUrgency } from '../../lib/discover-view';
import { useFollowVenue, useMyFollows, useUnfollowVenue } from '../../lib/follows';
import { useMyNotifications } from '../../lib/notifications';
import { haversineMeters } from '../../lib/format';
import { useDeviceLocation } from '../../lib/location';
import { useCoarseNow } from '../../lib/use-coarse-now';
import { useOffers } from '../../lib/offers';
import { Chip } from '../../ui/chip';
import { MonoLabel } from '../../ui/mono-label';
import { OfferCard } from '../../ui/offer-card';
import { Segmented } from '../../ui/segmented';
import { LocationSheet } from '../../ui/location-sheet';
import { useThemeColors } from '../../ui/theme-colors';

const klopinoMark = require('../../../assets/images/klopino-znak-transparent.png') as number;

type Mode = 'list' | 'map';

export default function DiscoverScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const location = useDeviceLocation();
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('list');
  const [type, setType] = useState<VenueType | null>(null);
  const offers = useOffers(type);
  const follows = useMyFollows();
  const followVenue = useFollowVenue();
  const unfollowVenue = useUnfollowVenue();
  const followedVenueIds = useMemo(
    () => new Set((follows.data ?? []).map((follow) => follow.venueId)),
    [follows.data],
  );
  const notifications = useMyNotifications();
  // The badge tells the truth: it lights only while something is unseen.
  const hasUnseen = (notifications.data ?? []).some((row) => !row.seen);

  const coarseNow = useCoarseNow();
  // Nearest first when we know where the buyer is; API order otherwise.
  const rows = useMemo(() => {
    const data = offers.data ?? [];
    if (!location.coords) return data;
    const origin = location.coords;
    return [...data].sort(
      (a, b) => haversineMeters(origin, a.venue) - haversineMeters(origin, b.venue),
    );
  }, [offers.data, location.coords]);
  // The urgency shelf: windows ending within 45min float to the top with a
  // red pill — the split re-checks on the coarse 30s tick.
  const urgency = useMemo(() => splitByUrgency(rows, coarseNow), [rows, coarseNow]);
  const listRows = useMemo(() => [...urgency.closingSoon, ...urgency.rest], [urgency]);
  // Groups are one-per-venue — venue id is the row identity.
  const closingSoonIds = useMemo(
    () => new Set(urgency.closingSoon.map((row) => row.venue.id)),
    [urgency],
  );

  return (
    <View className="flex-1 bg-bg">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        {/* App bar: greeting + pinned place left, bell with a badge
            dot right. */}
        <View className="flex-row items-center justify-between px-5 pb-3 pt-3">
          {/* The location row is a real control now: it opens the sheet that
              explains the nearest-first sort and fixes a denied permission. */}
          <Pressable
            onPress={() => setLocationSheetOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('discover.locationTitle')}
          >
            <Text className="font-sans text-[13px] text-muted">{t('discover.greeting')}</Text>
            <View className="mt-1 flex-row items-center gap-1.5">
              <MapPin size={18} color={c.primary} weight="fill" />
              <Text className="font-display text-[19px] text-ink">
                {location.label ?? t('discover.locationFallback')}
              </Text>
              <CaretDown size={14} color={c.muted} weight="bold" />
            </View>
          </Pressable>
          <Pressable
            onPress={() => router.push('/notifications')}
            accessibilityRole="button"
            accessibilityLabel={t('discover.notifications')}
            className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface"
          >
            <Bell size={20} color={c.ink} weight="regular" />
            {hasUnseen ? (
              <View className="absolute right-[10px] top-[8px] h-2 w-2 rounded-full border-2 border-surface bg-primary" />
            ) : null}
          </Pressable>
        </View>

        <View className="px-5">
          <Segmented<Mode>
            options={[
              { value: 'list', label: t('discover.list'), icon: ListBullets },
              { value: 'map', label: t('discover.map'), icon: MapTrifold },
            ]}
            value={mode}
            onChange={setMode}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="flex-none"
          contentContainerStyle={{
            gap: 8,
            paddingHorizontal: 20,
            paddingTop: 14,
            paddingBottom: 6,
          }}
        >
          <Chip
            label={t('discover.typeAll')}
            active={type === null}
            onPress={() => setType(null)}
          />
          {VENUE_TYPES.map((venueType) => (
            <Chip
              key={venueType}
              label={t(`venueType.${venueType}`)}
              active={type === venueType}
              onPress={() => setType(venueType)}
            />
          ))}
        </ScrollView>

        {mode === 'map' ? (
          <View className="flex-1 items-center justify-center px-10">
            <MapTrifold size={40} color={c.muted} weight="duotone" />
            <Text className="mt-3 text-center font-sans text-base text-muted">
              {t('discover.mapSoon')}
            </Text>
          </View>
        ) : (
          <FlatList<BuyerOfferResponse>
            data={listRows}
            keyExtractor={(offer) => offer.venue.id}
            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 116 }}
            ItemSeparatorComponent={() => <View className="h-3.5" />}
            ListHeaderComponent={
              listRows.length > 0 ? (
                <View className="mb-3 mt-1.5 px-0.5">
                  <MonoLabel>
                    {urgency.closingSoon.length > 0
                      ? `${t('discover.closingSoon')} · ${urgency.closingSoon.length} — ${t('discover.nearby')} · ${urgency.rest.length}`
                      : `${t('discover.nearby')} · ${listRows.length}`}
                  </MonoLabel>
                </View>
              ) : null
            }
            refreshControl={
              <RefreshControl
                refreshing={offers.isRefetching}
                onRefresh={() => void offers.refetch()}
                tintColor={c.primary}
              />
            }
            ListEmptyComponent={
              offers.isLoading ? (
                <View className="items-center pt-24">
                  <ActivityIndicator color={c.primary} />
                </View>
              ) : offers.isError ? (
                <View className="items-center gap-4 pt-20">
                  <Text className="text-center font-sans text-base text-muted">
                    {t('discover.error')}
                  </Text>
                  <Pressable onPress={() => void offers.refetch()}>
                    <Text className="font-sans-bold text-sm text-primary-text">
                      {t('common.retry')}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <View className="items-center gap-3 px-8 pt-16">
                  <Image source={klopinoMark} style={{ width: 48, height: 48, opacity: 0.3 }} />
                  <Text className="text-center font-display text-xl text-ink">
                    {t('discover.emptyTitle')}
                  </Text>
                  <Text className="text-center font-sans text-[15px] leading-[1.55] text-muted">
                    {t('discover.emptyBody')}
                  </Text>
                </View>
              )
            }
            renderItem={({ item }) => {
              const following = followedVenueIds.has(item.venue.id);
              // The detail route keys on a concrete offer id: the first LIVE
              // category (ladder order) — the detail finds the group from it.
              const target = firstLiveOffer(item);
              return (
                <Pressable
                  // "link", not "button": the card NAVIGATES to the detail —
                  // and on web a button card would nest the favorites-heart
                  // <button> inside another <button> (invalid HTML, hydration
                  // error). A link may contain the sibling-styled heart.
                  accessibilityRole="link"
                  accessibilityLabel={item.venue.name}
                  onPress={() =>
                    target
                      ? router.push({
                          pathname: '/offer/[dailyOfferId]',
                          params: { dailyOfferId: target.dailyOfferId },
                        })
                      : undefined
                  }
                >
                  <OfferCard
                    offer={item}
                    origin={location.coords}
                    following={following}
                    closingSoon={closingSoonIds.has(item.venue.id)}
                    onToggleFollow={() =>
                      following
                        ? unfollowVenue.mutate(item.venue.id)
                        : followVenue.mutate(item.venue.id)
                    }
                  />
                </Pressable>
              );
            }}
          />
        )}
        <LocationSheet
          visible={locationSheetOpen}
          location={location}
          onClose={() => setLocationSheetOpen(false)}
        />
      </SafeAreaView>
    </View>
  );
}
