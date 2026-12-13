import { useRouter } from 'expo-router';
import { CaretLeft } from 'phosphor-react-native';
import { Image, Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { HeroPrefs } from './hero-prefs';
import { useThemeColors } from './theme-colors';

const CREAM = '#fbf6ee';
const klopinoMark = require('../../assets/images/klopino-znak-krem.png') as number;

interface AuthHeroProps {
  height: number;
  title: string;
  /** Show the Klopino mark + wordmark (login); back screens show the back button. */
  logo?: boolean;
  back?: boolean;
}

/**
 * Terracotta auth hero: cream wordmark/title, a 44×4 cream
 * underline accent, and the 72px SVG wave that hands over to the form background.
 */
export function AuthHero({ height, title, logo, back }: AuthHeroProps) {
  const c = useThemeColors();
  const router = useRouter();

  return (
    <View style={{ height }} className="bg-primary">
      <View className="flex-1 px-[30px] pb-[22px] pt-14" style={{ zIndex: 3 }}>
        {/* Top row: logo/back on the left, the quiet language+theme circles right. */}
        <View className="mt-0.5 flex-row items-center justify-between">
          {logo ? (
            <View className="flex-row items-center gap-2.5">
              <Image source={klopinoMark} style={{ width: 30, height: 30 }} />
              <Text className="font-display-bold text-xl" style={{ color: CREAM }}>
                Klopino
              </Text>
            </View>
          ) : back ? (
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityRole="button"
              className="h-11 w-11 items-center justify-center rounded-full bg-white/20"
            >
              <CaretLeft size={22} color={CREAM} weight="bold" />
            </Pressable>
          ) : (
            <View />
          )}
          <HeroPrefs />
        </View>

        {/* Title floats centered between the top row and the wave. */}
        <View className="flex-1 justify-center pb-3">
          <Text
            className="font-display text-[30px] leading-[1.16] tracking-[-0.01em]"
            style={{ color: CREAM }}
          >
            {title}
          </Text>
          <View
            className="mt-3.5 rounded"
            style={{ width: 44, height: 4, backgroundColor: CREAM, opacity: 0.8 }}
          />
        </View>
      </View>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: -1, zIndex: 2 }}>
        <Svg width="100%" height={72} viewBox="0 0 390 72" preserveAspectRatio="none">
          <Path d="M0,44 C70,14 132,64 200,42 C262,22 322,58 390,30 L390,72 L0,72 Z" fill={c.bg} />
        </Svg>
      </View>
    </View>
  );
}
