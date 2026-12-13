import { useRouter } from 'expo-router';
import { useColorScheme } from 'nativewind';
import {
  CaretRight,
  Clock,
  Heart,
  Leaf,
  ShareNetwork,
  Ticket,
  WarningCircle,
} from 'phosphor-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Linking, Modal, Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PUSH_LOCALES, type MeResponse, type PushLocale } from '@so/contracts';
import { SUPPORTED_LOCALES, type Locale } from '../../i18n';
import { useLogout, useMe } from '../../lib/auth';
import { useMyFollows } from '../../lib/follows';
import { earliestTokenExpiry, useMyPriorityTokens } from '../../lib/priority-tokens';
import { formatDate, pluralCategory } from '../../lib/format';
import { registerPush, unregisterPush } from '../../lib/push';
import {
  getNotificationsEnabled,
  setAppLocale,
  setAppTheme,
  setNotificationsEnabled,
  type Theme,
} from '../../lib/prefs';
import { impactFromMeals } from '../../lib/reservation-view';
import { ImpactCard } from '../../ui/impact-card';
import { useNow } from '../../lib/use-now';
import { Button } from '../../ui/button';
import { MonoLabel } from '../../ui/mono-label';
import { cardShadow } from '../../ui/shadows';
import { useThemeColors } from '../../ui/theme-colors';
import { Toggle } from '../../ui/toggle';

function asPushLocale(value: string): PushLocale {
  return (PUSH_LOCALES as readonly string[]).includes(value) ? (value as PushLocale) : 'sr';
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Placeholder support inbox; replace with a real address before launch.
const SUPPORT_EMAIL = 'podrska@klopino.example';

/** One settings row: label left, value/control right, hairline between rows. */
function SettingsRow({
  label,
  onPress,
  children,
  first,
}: {
  label: string;
  onPress?: () => void;
  children: ReactNode;
  first?: boolean;
}) {
  const body = (
    <View className="flex-row items-center justify-between px-4 py-[15px]">
      <Text className="font-sans text-[15px] text-ink">{label}</Text>
      {children}
    </View>
  );
  return (
    <View>
      {!first ? <View className="h-px bg-border" /> : null}
      {onPress ? (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
          {body}
        </Pressable>
      ) : (
        body
      )}
    </View>
  );
}

/** Ban state: clear but never shaming — pause, date, countdown. */
function BanBanner({ me, now }: { me: MeResponse; now: Date }) {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  if (!me.banExpiresAt) return null;
  const until = new Date(me.banExpiresAt);
  const daysLeft = Math.max(0, Math.ceil((until.getTime() - now.getTime()) / DAY_MS));
  const daysKey = `profile.banDays.${pluralCategory(i18n.language, daysLeft)}`;
  return (
    <View className="mb-4 rounded-[18px] border border-danger/40 bg-danger-soft p-[18px]">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <WarningCircle size={18} color={c.dangerInk} weight="fill" />
          <Text className="font-sans-bold text-[15px] text-danger-ink">
            {t('profile.banTitle')}
          </Text>
        </View>
        <View className="flex-row gap-[7px]">
          {Array.from({ length: me.strikeLimit }, (_, index) => (
            <View key={index} className="h-[11px] w-[11px] rounded-full bg-danger" />
          ))}
        </View>
      </View>
      <Text className="mt-2.5 font-sans text-sm leading-[1.55] text-ink">
        <Trans
          i18nKey="profile.banBody"
          values={{ count: me.strikeLimit, date: formatDate(until, i18n.language) }}
          components={{ strong: <Text className="font-sans-semibold" /> }}
        />
      </Text>
      <View className="mt-3 flex-row items-center gap-2.5 self-start rounded-[10px] bg-surface-2 px-3 py-2">
        <Clock size={16} color={c.muted} weight="regular" />
        <Text className="font-sans text-[13px] text-muted">{t(daysKey, { count: daysLeft })}</Text>
      </View>
    </View>
  );
}

export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const c = useThemeColors();
  const { colorScheme } = useColorScheme();
  const me = useMe();
  const logout = useLogout();
  const follows = useMyFollows();
  const priorityTokens = useMyPriorityTokens();
  const now = useNow();
  const theme: Theme = colorScheme === 'dark' ? 'dark' : 'light';
  const locale = (i18n.language as Locale) ?? 'sr';
  const [notifications, setNotifications] = useState(true);
  useEffect(() => {
    void getNotificationsEnabled().then(setNotifications);
  }, []);

  const banned = me.data?.status === 'BANNED';
  const meals = me.data?.savedMealsCount ?? 0;
  const impact = impactFromMeals(meals);
  const mealsKey = `profile.mealsSaved.${pluralCategory(i18n.language, meals)}`;

  const cycleLocale = () => {
    const next =
      SUPPORTED_LOCALES[(SUPPORTED_LOCALES.indexOf(locale) + 1) % SUPPORTED_LOCALES.length];
    if (next) void setAppLocale(next);
  };

  const [shareOpen, setShareOpen] = useState(false);
  const shareCardRef = useRef<View>(null);

  // The IMAGE share (growth loop): capture the branded card → OS share sheet.
  // Web (and any capture failure) falls back to the plain text share.
  const shareText = () =>
    Share.share({
      message: t('profile.shareMessage', {
        count: meals,
        kg: impact.savedKg,
        co2: impact.savedCo2Kg,
      }),
    });
  const onShareCard = async () => {
    try {
      if (Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) {
        await shareText();
        return;
      }
      const uri = await captureRef(shareCardRef, { format: 'png', quality: 1 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png' });
    } catch {
      await shareText().catch(() => undefined);
    }
  };

  return (
    <View className="flex-1 bg-bg">
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <ScrollView
          className="flex-1"
          // pt 12 = the tab-screen header standard (Discovery/Rezervacije pt-3).
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 116 }}
        >
          <Text className="mb-4 font-display-bold text-[24px] text-ink">{t('profile.title')}</Text>

          {banned && me.data ? <BanBanner me={me.data} now={now} /> : null}

          {/* Identity: initials avatar + name + phone. */}
          {me.data ? (
            <View className="flex-row items-center gap-3.5">
              <View className="h-[58px] w-[58px] items-center justify-center rounded-full border border-border bg-surface-2">
                <Text className="font-display-bold text-[22px] text-primary">
                  {initials(me.data.name)}
                </Text>
              </View>
              <View className="min-w-0 flex-1">
                <Text className="font-display text-[19px] text-ink">{me.data.name}</Text>
                <Text className="mt-0.5 font-sans text-sm text-muted tabular-nums">
                  {me.data.phone}
                </Text>
              </View>
            </View>
          ) : null}

          {me.data && !me.data.emailVerified ? (
            <View className="mt-4 gap-3 rounded-[16px] border border-warning/40 bg-warning-soft p-4">
              <View className="flex-row items-center gap-2">
                <WarningCircle size={18} color={c.warningInk} weight="fill" />
                <Text className="font-sans-medium text-sm text-warning-ink">
                  {t('profile.emailUnverified')}
                </Text>
              </View>
              <Button
                label={t('profile.verifyCta')}
                variant="tonal"
                tone="honey"
                onPress={() => router.push('/verify-email')}
              />
            </View>
          ) : null}

          {/* Impact (big Bitter number + the ≈kg/≈CO₂ line). */}
          <View
            className="mt-5 rounded-[20px] border border-border bg-surface p-[22px]"
            style={cardShadow}
          >
            <MonoLabel>{banned ? t('profile.impactSoFar') : t('profile.impact')}</MonoLabel>
            <View className="mt-3 flex-row items-end gap-2.5">
              <Text
                className="font-display-bold text-ink tabular-nums"
                style={{ fontSize: 56, lineHeight: 52 }}
              >
                {meals}
              </Text>
              <Text className="pb-1.5 font-sans text-base text-muted">
                {t(mealsKey, { count: meals })}
              </Text>
            </View>
            <View className="my-[18px] h-px bg-border" />
            <View className="flex-row items-center gap-2.5">
              <Leaf size={20} color={c.successInk} weight="regular" />
              <Text className="flex-1 font-sans text-[15px] leading-[1.5] text-ink">
                <Trans
                  i18nKey="profile.impactLine"
                  values={{ kg: impact.savedKg, co2: impact.savedCo2Kg }}
                  components={{ strong: <Text className="font-sans-semibold" /> }}
                />
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() => setShareOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('profile.share')}
            className="mt-3.5 h-[52px] flex-row items-center justify-center gap-2.5 rounded-[14px] border border-border bg-surface"
          >
            <ShareNetwork size={19} color={c.ink} weight="regular" />
            <Text className="font-sans-semibold text-[15px] text-ink">{t('profile.share')}</Text>
          </Pressable>

          {/* Share-card preview: what leaves the phone is exactly what you see. */}
          <Modal
            visible={shareOpen}
            transparent
            animationType="fade"
            onRequestClose={() => setShareOpen(false)}
          >
            <Pressable
              onPress={() => setShareOpen(false)}
              className="flex-1 items-center justify-center bg-black/55 px-7"
            >
              <Pressable onPress={() => undefined}>
                <ImpactCard
                  ref={shareCardRef}
                  name={me.data?.name ?? ''}
                  meals={meals}
                  kg={impact.savedKg}
                  co2={impact.savedCo2Kg}
                />
                <View className="mt-4 flex-row items-center justify-center gap-3">
                  <Pressable
                    onPress={() => setShareOpen(false)}
                    accessibilityRole="button"
                    className="h-11 items-center justify-center rounded-[12px] border border-border bg-surface px-5"
                  >
                    <Text className="font-sans-semibold text-[14px] text-ink">
                      {t('discover.locationClose')}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void onShareCard()}
                    accessibilityRole="button"
                    className="h-11 flex-row items-center justify-center gap-2 rounded-[12px] bg-primary-strong px-6"
                  >
                    <ShareNetwork size={17} color={c.onPrimary} weight="regular" />
                    <Text className="font-sans-semibold text-[14px] text-on-primary">
                      {t('profile.share')}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            </Pressable>
          </Modal>

          {/* Account status: strike dots out of the API-provided limit. */}
          {me.data && !banned ? (
            <>
              <View className="mb-2.5 mt-6 px-0.5">
                <MonoLabel>{t('profile.accountStatus')}</MonoLabel>
              </View>
              <View className="rounded-[16px] border border-border bg-surface px-[18px] py-4">
                <View className="flex-row items-center justify-between">
                  <Text className="font-sans-semibold text-[15px] text-ink">
                    {me.data.activeStrikeCount === 0
                      ? t('profile.statusGood')
                      : t('profile.statusStrikes')}
                  </Text>
                  <View className="flex-row gap-[7px]">
                    {Array.from({ length: me.data.strikeLimit }, (_, index) => (
                      <View
                        key={index}
                        className={
                          index < (me.data?.activeStrikeCount ?? 0)
                            ? 'h-[11px] w-[11px] rounded-full bg-warning'
                            : 'h-[11px] w-[11px] rounded-full border border-border-strong bg-surface-2'
                        }
                      />
                    ))}
                  </View>
                </View>
                <Text className="mt-2 font-sans text-[13.5px] leading-[1.5] text-muted">
                  {t('profile.statusBody', {
                    count: me.data.activeStrikeCount,
                    limit: me.data.strikeLimit,
                  })}
                </Text>
              </View>
            </>
          ) : null}

          {/* O13: priority tokens — shown ONLY when the buyer has one (they
              are earned through a venue's wrong, never requested). Aiming
              happens on the Pratiš list. */}
          {(priorityTokens.data ?? []).length > 0 ? (
            <>
              <View className="mb-2.5 mt-6 px-0.5">
                <MonoLabel>{t('profile.priority')}</MonoLabel>
              </View>
              <Pressable
                onPress={() => router.push('/follows')}
                accessibilityRole="button"
                accessibilityLabel={t('profile.priorityHint')}
                className="flex-row items-center gap-3 rounded-[16px] border border-border bg-surface px-4 py-[15px]"
              >
                <Ticket size={20} color={c.accent} weight="fill" />
                <View className="min-w-0 flex-1">
                  <Text className="font-sans-semibold text-[15px] text-ink">
                    {t(
                      `profile.priorityCount.${pluralCategory(
                        i18n.language,
                        priorityTokens.data?.length ?? 0,
                      )}`,
                      { count: priorityTokens.data?.length ?? 0 },
                    )}
                  </Text>
                  {(() => {
                    // Aimed ≠ spent: an armed token still counts (it fires at
                    // the venue's next publish; ✕ takes it back) — the row
                    // must SAY so or the count reads as a bug.
                    const list = priorityTokens.data ?? [];
                    const armed = list.filter((row) => row.target !== null);
                    if (armed.length === 0) return null;
                    const firstTarget = armed[0]?.target;
                    const summary =
                      armed.length === 1 && firstTarget
                        ? t('profile.priorityAimedAt', { venue: firstTarget.venueName })
                        : t(
                            `profile.priorityAimedCount.${pluralCategory(
                              i18n.language,
                              armed.length,
                            )}`,
                            { count: armed.length },
                          );
                    const freeCount = list.length - armed.length;
                    return (
                      <Text className="mt-0.5 font-sans text-[13px] text-muted">
                        {freeCount > 0
                          ? `${summary} · ${t(
                              `profile.priorityFreeCount.${pluralCategory(
                                i18n.language,
                                freeCount,
                              )}`,
                              { count: freeCount },
                            )}`
                          : summary}
                      </Text>
                    );
                  })()}
                  <Text className="mt-0.5 font-sans text-[13px] text-muted">
                    {(() => {
                      const expiry = earliestTokenExpiry(priorityTokens.data ?? []);
                      if (!expiry) return t('profile.priorityHint');
                      return t(
                        (priorityTokens.data?.length ?? 0) > 1
                          ? 'profile.priorityExpiresOldest'
                          : 'profile.priorityExpires',
                        { date: formatDate(expiry, i18n.language) },
                      );
                    })()}
                  </Text>
                </View>
                <CaretRight size={16} color={c.muted} weight="bold" />
              </Pressable>
            </>
          ) : null}

          {/* Favorites: count + entry to the full list — or the educational
              empty state (the heart IS how you subscribe to publish pushes). */}
          <View className="mb-2.5 mt-6 px-0.5">
            <MonoLabel>{t('profile.following')}</MonoLabel>
          </View>
          {(follows.data ?? []).length > 0 ? (
            <Pressable
              onPress={() => router.push('/follows')}
              accessibilityRole="button"
              accessibilityLabel={t('profile.followingHint')}
              className="flex-row items-center gap-3 rounded-[16px] border border-border bg-surface px-4 py-[15px]"
            >
              <Heart size={20} color={c.primary} weight="fill" />
              <View className="min-w-0 flex-1">
                <Text className="font-sans-semibold text-[15px] text-ink">
                  {t(
                    `profile.followingCount.${pluralCategory(
                      i18n.language,
                      follows.data?.length ?? 0,
                    )}`,
                    { count: follows.data?.length ?? 0 },
                  )}
                </Text>
                <Text className="mt-0.5 font-sans text-[13px] text-muted">
                  {t('profile.followingHint')}
                </Text>
              </View>
              <CaretRight size={16} color={c.muted} weight="bold" />
            </Pressable>
          ) : (
            <View className="flex-row items-center gap-3 rounded-[16px] border border-border bg-surface px-4 py-[15px]">
              <Heart size={20} color={c.muted} weight="regular" />
              <Text className="min-w-0 flex-1 font-sans text-[13.5px] leading-[1.5] text-muted">
                {t('profile.followingEmpty')}
              </Text>
            </View>
          )}

          {/* Settings list (rows: value + chevron / switch). */}
          <View className="mb-2.5 mt-[22px] px-0.5">
            <MonoLabel>{t('profile.settings')}</MonoLabel>
          </View>
          <View className="overflow-hidden rounded-[16px] border border-border bg-surface">
            <SettingsRow first label={t('profile.language')} onPress={cycleLocale}>
              <View className="flex-row items-center gap-2">
                <Text className="font-sans text-sm text-muted">
                  {t(`profile.localeNames.${locale}`)}
                </Text>
                <CaretRight size={16} color={c.muted} weight="bold" />
              </View>
            </SettingsRow>
            <SettingsRow
              label={t('profile.theme')}
              onPress={() => void setAppTheme(theme === 'light' ? 'dark' : 'light')}
            >
              <View className="flex-row items-center gap-2">
                <Text className="font-sans text-sm text-muted">
                  {t(theme === 'light' ? 'profile.themeLight' : 'profile.themeDark')}
                </Text>
                <CaretRight size={16} color={c.muted} weight="bold" />
              </View>
            </SettingsRow>
            <SettingsRow label={t('profile.notifications')}>
              <Toggle
                value={notifications}
                label={t('profile.notifications')}
                onChange={(enabled) => {
                  setNotifications(enabled);
                  void setNotificationsEnabled(enabled).then(() =>
                    // The pref gates registration: on registers this
                    // device, off unregisters it server-side.
                    enabled ? registerPush(asPushLocale(i18n.language)) : unregisterPush(),
                  );
                }}
              />
            </SettingsRow>
            <SettingsRow label={t('profile.howItWorks')} onPress={() => router.push('/onboarding')}>
              <CaretRight size={16} color={c.muted} weight="bold" />
            </SettingsRow>
            <SettingsRow
              label={t('profile.support')}
              onPress={() =>
                void Linking.openURL(
                  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('profile.supportSubject'))}`,
                )
              }
            >
              <CaretRight size={16} color={c.muted} weight="bold" />
            </SettingsRow>
          </View>

          <View className="mt-3.5">
            <Button
              label={t('profile.logout')}
              variant="outline"
              loading={logout.isPending}
              onPress={() => logout.mutate()}
            />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
