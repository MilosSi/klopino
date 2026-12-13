import { useColorScheme } from 'nativewind';
import { Moon, Sun } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { SUPPORTED_LOCALES, type Locale } from '../i18n';
import { setAppLocale, setAppTheme } from '../lib/prefs';

const CREAM = '#fbf6ee';

/**
 * Language + theme on the auth hero: two quiet 38px circles (white/15, cream
 * content). The language circle shows the current code and CYCLES sr→en→ru on
 * tap; the other flips the theme. Deliberately minimal so the hero thesis stays
 * the one signature on screen.
 */
export function HeroPrefs() {
  const { t, i18n } = useTranslation();
  const { colorScheme } = useColorScheme();
  const dark = colorScheme === 'dark';

  const cycleLocale = () => {
    const current = SUPPORTED_LOCALES.indexOf(i18n.language as Locale);
    const next = SUPPORTED_LOCALES[(current + 1) % SUPPORTED_LOCALES.length] ?? 'sr';
    void setAppLocale(next);
  };

  return (
    <View className="flex-row items-center gap-2">
      <Pressable
        onPress={cycleLocale}
        accessibilityRole="button"
        accessibilityLabel={t('profile.language')}
        className="h-[38px] w-[38px] items-center justify-center rounded-full bg-white/15"
      >
        <Text className="font-sans-bold text-xs" style={{ color: CREAM }}>
          {(i18n.language ?? 'sr').toUpperCase()}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => void setAppTheme(dark ? 'light' : 'dark')}
        accessibilityRole="button"
        accessibilityLabel={t('profile.theme')}
        accessibilityState={{ selected: dark }}
        className="h-[38px] w-[38px] items-center justify-center rounded-full bg-white/15"
      >
        {dark ? (
          <Sun size={17} color={CREAM} weight="fill" />
        ) : (
          <Moon size={17} color={CREAM} weight="regular" />
        )}
      </Pressable>
    </View>
  );
}
