import { useRouter } from 'expo-router';
import { ArrowLeft } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from './theme-colors';

/**
 * THE standard header for pushed (non-tab) screens: safe-area top + breathing
 * room, 44px back circle, Bitter 21 title. Every stack screen uses this — no
 * per-screen padding improvisation (the back button was hugging the top edge).
 */
export function ScreenHeader({ title }: { title: string }) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-row items-center gap-3 px-5 pb-3" style={{ paddingTop: insets.top + 10 }}>
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
        className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface"
      >
        <ArrowLeft size={22} color={c.ink} weight="regular" />
      </Pressable>
      <Text className="font-display-bold text-[21px] text-ink">{title}</Text>
    </View>
  );
}
