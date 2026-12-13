import { useRouter } from 'expo-router';
import { HandSwipeRight, Tote } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { markOnboardingSeen } from '../lib/prefs';
import { Button } from '../ui/button';
import { useThemeColors } from '../ui/theme-colors';

const STEPS = ['s1', 's2', 's3'] as const;

/**
 * "Kako radi" — three screens after registration (once per device), replayable
 * from the Profil. The THIRD screen carries the GTM mandate: actively sell the
 * swipe (our automatic dispute judge) as a benefit, not a chore.
 */
export default function OnboardingScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const key = STEPS[step] ?? 's1';
  const last = step === STEPS.length - 1;

  const finish = () => {
    void markOnboardingSeen();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View
      className="flex-1 bg-bg px-7"
      style={{ paddingTop: insets.top + 10, paddingBottom: insets.bottom + 18 }}
    >
      <View className="flex-row justify-end">
        <Pressable onPress={finish} accessibilityRole="button" hitSlop={8}>
          <Text className="font-sans-semibold text-[14px] text-muted">{t('onboarding.skip')}</Text>
        </Pressable>
      </View>

      <View className="flex-1 items-center justify-center">
        {/* Visual per step: bag glyph → the code card → the swipe glyph. */}
        {key === 's2' ? (
          <View className="items-center rounded-[22px] border border-border bg-surface px-10 pb-6 pt-5">
            <Text className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
              {t('reservations.showCode')}
            </Text>
            <Text
              className="mt-2 font-mono-bold text-ink tabular-nums"
              style={{ fontSize: 56, lineHeight: 60, letterSpacing: 3 }}
            >
              4471
            </Text>
          </View>
        ) : (
          <View className="h-[132px] w-[132px] items-center justify-center rounded-full bg-accent-soft">
            {key === 's1' ? (
              <Tote size={64} color={c.primary} weight="duotone" />
            ) : (
              <HandSwipeRight size={64} color={c.primary} weight="duotone" />
            )}
          </View>
        )}
        <Text className="mt-8 text-center font-display-bold text-[26px] leading-[1.2] text-ink">
          {t(`onboarding.${key}Title`)}
        </Text>
        <Text className="mt-3.5 text-center font-sans text-[15.5px] leading-[1.6] text-muted">
          {t(`onboarding.${key}Body`)}
        </Text>
      </View>

      <View className="mb-5 flex-row items-center justify-center gap-2">
        {STEPS.map((dot, index) => (
          <View
            key={dot}
            className={`h-2 rounded-full ${index === step ? 'w-6 bg-primary' : 'w-2 bg-border'}`}
          />
        ))}
      </View>
      <Button
        label={last ? t('onboarding.start') : t('onboarding.next')}
        onPress={() => (last ? finish() : setStep((current) => current + 1))}
      />
    </View>
  );
}
