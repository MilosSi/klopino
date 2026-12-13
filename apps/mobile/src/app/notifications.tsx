import type { PushKind } from '@so/contracts';
import { useRouter, type Href } from 'expo-router';
import {
  Bell,
  CheckCircle,
  Clock,
  Question,
  Scales,
  Storefront,
  Tote,
  type IconProps,
  Star,
  Ticket,
  CalendarCheck,
} from 'phosphor-react-native';
import { useEffect, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDate, formatTime, isSameBelgradeDay } from '../lib/format';
import {
  useClearNotifications,
  useMarkNotificationsSeen,
  useMyNotifications,
} from '../lib/notifications';
import { routeForPush } from '../lib/push-route';
import { useNow } from '../lib/use-now';
import { ScreenHeader } from '../ui/screen-header';
import { useThemeColors } from '../ui/theme-colors';

const KIND_ICON: Record<PushKind, ComponentType<IconProps>> = {
  WINDOW_REMINDER: Clock,
  NO_SHOW_QUESTION: Question,
  VENUE_CANCELLED: Storefront,
  OFFER_PUBLISHED: Tote,
  BAN_LIFTED: CheckCircle,
  DISPUTE_RESOLVED: Scales,
  DISPUTE_OVERRIDDEN: Scales,
  RATE_REMINDER: Star,
  PRIORITY_EARNED: Ticket,
  PRIORITY_RESERVED: CalendarCheck,
};

/**
 * In-app inbox: the last 14 days of sends from the ledger, tappable to the
 * same screen the push tap opens — the safety net for denied permissions and
 * missed banners. Opening auto-stamps the seen watermark (the bell badge goes
 * quiet); „Obriši sve" empties the list (soft delete server-side, the dedup
 * ledger survives).
 */
export default function NotificationsScreen() {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const notifications = useMyNotifications();
  const markSeen = useMarkNotificationsSeen();
  const clearAll = useClearNotifications();

  const rows = notifications.data ?? [];

  // Opening the inbox = read: the unseen dots stay visible for THIS
  // view (data refetches only after the stamp), the bell goes quiet after.
  useEffect(() => {
    markSeen.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stamp once on open
  }, []);

  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title={t('notifications.title')} />
      {rows.length > 0 ? (
        <View className="flex-row px-5 pb-2.5">
          <Pressable
            onPress={() => clearAll.mutate()}
            accessibilityRole="button"
            disabled={clearAll.isPending}
          >
            <Text className="font-sans-semibold text-[13px] text-muted">
              {t('notifications.clearAll')}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 4,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {notifications.isLoading ? (
          <View className="items-center pt-24">
            <ActivityIndicator color={c.primary} />
          </View>
        ) : rows.length === 0 ? (
          <View className="items-center gap-3 px-6 pt-16">
            <Bell size={40} color={c.muted} weight="duotone" />
            <Text className="text-center font-sans text-[15px] leading-[1.55] text-muted">
              {t('notifications.empty')}
            </Text>
          </View>
        ) : (
          <View className="overflow-hidden rounded-[16px] border border-border bg-surface">
            {rows.map((row, index) => {
              const KindIcon = KIND_ICON[row.kind];
              const route = routeForPush({ kind: row.kind, subjectId: row.subjectId });
              const when = isSameBelgradeDay(row.createdAt, now)
                ? formatTime(row.createdAt, i18n.language)
                : formatDate(row.createdAt, i18n.language);
              const body = (
                <View className="flex-row gap-3 px-4 py-3.5">
                  <View className="mt-0.5 h-9 w-9 flex-none items-center justify-center rounded-full bg-surface-2">
                    <KindIcon size={18} color={c.muted} weight="regular" />
                  </View>
                  <View className="min-w-0 flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text
                        className="min-w-0 flex-1 font-sans-semibold text-[15px] text-ink"
                        numberOfLines={1}
                      >
                        {row.title}
                      </Text>
                      {!row.seen ? (
                        <View className="h-2 w-2 flex-none rounded-full bg-primary" />
                      ) : null}
                    </View>
                    <Text className="mt-0.5 font-sans text-[13px] leading-[1.45] text-muted">
                      {row.body}
                    </Text>
                    <Text className="mt-1 font-sans text-xs text-muted tabular-nums">{when}</Text>
                  </View>
                </View>
              );
              return (
                <View key={row.id}>
                  {index > 0 ? <View className="mx-4 h-px bg-border" /> : null}
                  {route ? (
                    <Pressable
                      onPress={() => router.push(route as Href)}
                      accessibilityRole="button"
                      accessibilityLabel={row.title}
                    >
                      {body}
                    </Pressable>
                  ) : (
                    body
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
