import { VENUE_TYPES, type VenueType } from '@so/contracts';
import { useRouter } from 'expo-router';
import { Heart, Target, Ticket, X } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { publishHourLabel } from '../lib/format';
import { useMyFollows, useUnfollowVenue } from '../lib/follows';
import {
  freeToken,
  tokenArmedAt,
  useArmToken,
  useDisarmToken,
  useMyPriorityTokens,
} from '../lib/priority-tokens';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { PriorityConfirm } from '../ui/priority-confirm';
import { ScreenHeader } from '../ui/screen-header';
import { useThemeColors } from '../ui/theme-colors';
import { VenueThumb } from '../ui/venue-thumb';

/**
 * The full „Pratiš" list (favorites) — the Profil shows only the count; this
 * screen lists, filters by venue type and unfollows. Following a venue means a
 * push the moment it publishes.
 */
export default function FollowsScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const follows = useMyFollows();
  const unfollow = useUnfollowVenue();
  const priorityTokens = useMyPriorityTokens();
  const armToken = useArmToken();
  const disarmToken = useDisarmToken();
  const [type, setType] = useState<VenueType | null>(null);
  const [aimAt, setAimAt] = useState<{ venueId: string; name: string } | null>(null);

  const rows = (follows.data ?? []).filter((row) => type === null || row.type === type);
  const tokenList = priorityTokens.data ?? [];
  const free = freeToken(tokenList);

  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title={t('profile.following')} />

      {/* O13: a free priority token — explain how to spend it (the target
          on a row aims it; the venue's next publish auto-reserves). */}
      {free ? (
        <View className="mx-5 mb-3 flex-row items-center gap-3 rounded-[16px] border border-border bg-warning-soft px-4 py-3">
          <Ticket size={20} color={c.warningInk} weight="fill" />
          <Text className="min-w-0 flex-1 font-sans text-[13.5px] leading-[1.5] text-ink">
            {t('profile.priorityBanner')}
          </Text>
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="flex-none"
        contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingBottom: 10 }}
      >
        <Chip label={t('discover.typeAll')} active={type === null} onPress={() => setType(null)} />
        {VENUE_TYPES.map((venueType) => (
          <Chip
            key={venueType}
            label={t(`venueType.${venueType}`)}
            active={type === venueType}
            onPress={() => setType(venueType)}
          />
        ))}
      </ScrollView>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 4,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {follows.isLoading ? (
          <View className="items-center pt-24">
            <ActivityIndicator color={c.primary} />
          </View>
        ) : (follows.data ?? []).length === 0 ? (
          <View className="items-center gap-3 px-6 pt-16">
            <Heart size={40} color={c.muted} weight="duotone" />
            <Text className="text-center font-sans text-[15px] leading-[1.55] text-muted">
              {t('profile.followingEmpty')}
            </Text>
            <View className="mt-2 self-stretch">
              <Button
                label={t('reservations.findBag')}
                variant="outline"
                onPress={() => router.navigate('/')}
              />
            </View>
          </View>
        ) : rows.length === 0 ? (
          <Text className="px-8 pt-14 text-center font-sans text-[15px] leading-[1.55] text-muted">
            {t('profile.followsFilterEmpty')}
          </Text>
        ) : (
          <View className="overflow-hidden rounded-[16px] border border-border bg-surface">
            {rows.map((row, index) => (
              <View key={row.venueId}>
                {index > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                <View className="flex-row items-center gap-3 px-4 py-3">
                  <VenueThumb type={row.type} logoUrl={row.logoUrl} size={44} />
                  <View className="min-w-0 flex-1">
                    <Text className="font-sans-semibold text-[15px] text-ink" numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text className="mt-0.5 font-sans text-[13px] text-muted" numberOfLines={1}>
                      {row.address}
                    </Text>
                    {(() => {
                      // "When should I check the app?" — the follower's #1 question.
                      const label = row.usualPublishTime
                        ? publishHourLabel(row.usualPublishTime)
                        : null;
                      return label ? (
                        <Text className="mt-0.5 font-sans text-[12.5px] text-primary-text">
                          {t('profile.publishAround', { time: label })}
                        </Text>
                      ) : null;
                    })()}
                  </View>
                  {(() => {
                    const armed = tokenArmedAt(tokenList, row.venueId);
                    if (armed) {
                      return (
                        <Pressable
                          onPress={() => disarmToken.mutate(armed.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('profile.priorityDisarm')} · ${row.name}`}
                          className="flex-row items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1.5"
                        >
                          <Ticket size={13} color={c.warningInk} weight="fill" />
                          <Text className="font-sans-semibold text-[12px] text-warning-ink">
                            {t('profile.priorityArmed')}
                          </Text>
                          <X size={12} color={c.warningInk} weight="bold" />
                        </Pressable>
                      );
                    }
                    if (free) {
                      return (
                        <Pressable
                          onPress={() => setAimAt({ venueId: row.venueId, name: row.name })}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('profile.priorityArm')} · ${row.name}`}
                          className="h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-2"
                        >
                          <Target size={16} color={c.primary} weight="bold" />
                        </Pressable>
                      );
                    }
                    return null;
                  })()}
                  <Pressable
                    onPress={() => unfollow.mutate(row.venueId)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('profile.unfollow')} · ${row.name}`}
                    className="h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-2"
                  >
                    <X size={16} color={c.muted} weight="bold" />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {free && aimAt ? (
        <PriorityConfirm
          visible
          token={free}
          tokenList={tokenList}
          venueName={aimAt.name}
          loading={armToken.isPending}
          onConfirm={() =>
            armToken.mutate(
              { tokenId: free.id, venueId: aimAt.venueId },
              { onSettled: () => setAimAt(null) },
            )
          }
          onCancel={() => setAimAt(null)}
        />
      ) : null}
    </View>
  );
}
