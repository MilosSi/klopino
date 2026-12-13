import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useTranslation } from 'react-i18next';
import { Image, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Button } from '../../ui/button';
import { FloatingFood } from '../../ui/floating-food';
import { HeroPrefs } from '../../ui/hero-prefs';
import { useThemeColors } from '../../ui/theme-colors';

const CREAM = '#fbf6ee';
const LABEL = '#f2cdaf';
const klopinoMark = require('../../../assets/images/klopino-znak-krem.png') as number;

/**
 * Welcome: full terracotta hero — cream wordmark, mono
 * tagline, the Bitter thesis — waving into a cream section with the intro
 * paragraph and the two entry buttons.
 */
export default function WelcomeScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <View className="relative flex-1 bg-primary">
        <FloatingFood />
        {/* No className on this SafeAreaView: an explicit `style` alongside a
            mapped className makes css-interop drop the class styles — padding
            lives on the plain inner View instead. */}
        <SafeAreaView edges={['top']} style={{ flex: 1, zIndex: 3 }}>
          <View className="flex-1 px-[30px]">
            <View className="mt-2 flex-row items-center justify-between">
              <View className="flex-row items-center gap-2.5">
                <Image source={klopinoMark} style={{ width: 30, height: 30 }} />
                <Text className="font-display-bold text-[22px]" style={{ color: CREAM }}>
                  Klopino
                </Text>
              </View>
              <HeroPrefs />
            </View>
            <View className="flex-1" />
            <Text
              className="mb-3.5 font-mono text-xs uppercase tracking-[0.12em]"
              style={{ color: LABEL }}
            >
              {t('auth.tagline')}
            </Text>
            <Text
              className="font-display text-[38px] leading-[1.12] tracking-[-0.01em]"
              style={{ color: CREAM }}
            >
              {t('auth.welcomeTitle')}
            </Text>
            <View style={{ height: 96 }} />
          </View>
        </SafeAreaView>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: -1, zIndex: 2 }}>
          <Svg width="100%" height={72} viewBox="0 0 390 72" preserveAspectRatio="none">
            <Path
              d="M0,44 C70,14 132,64 200,42 C262,22 322,58 390,30 L390,72 L0,72 Z"
              fill={c.bg}
            />
          </Svg>
        </View>
      </View>

      <SafeAreaView edges={['bottom']}>
        <View className="px-[26px] pb-6 pt-1.5">
          <Text className="mb-[22px] text-center font-sans text-[15px] leading-[1.55] text-muted">
            {t('auth.welcomeParagraph')}
          </Text>
          <Button label={t('auth.login')} onPress={() => router.push('/login')} />
          <View className="mt-[11px]">
            <Button
              label={t('auth.createAccount')}
              variant="outline"
              onPress={() => router.push('/register')}
            />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}
