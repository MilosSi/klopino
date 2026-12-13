import { Compass, Ticket, User, type IconProps } from 'phosphor-react-native';
import { useEffect, useState, type ComponentType } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navShadow } from './shadows';
import { useThemeColors } from './theme-colors';

// Route name → icon. `index` = Otkrivanje, `reservations` = Rezervacija.
const ICONS: Record<string, ComponentType<IconProps>> = {
  index: Compass,
  reservations: Ticket,
  profile: User,
};

// Structural subset of expo-router/react-navigation's tab-bar props — only what
// this bar reads. Avoids a direct @react-navigation/bottom-tabs dependency (the
// package is present transitively; the full props are assignable to this).
interface TabBarProps {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<string, { options: { title?: string } }>;
  navigation: {
    emit: (event: { type: 'tabPress'; target: string; canPreventDefault: true }) => {
      defaultPrevented: boolean;
    };
    navigate: (name: string) => void;
  };
}

const H_PADDING = 8;
const PILL_HEIGHT = 48;

/**
 * Floating bottom nav: a rounded bar hovering over the content, with ONE
 * terracotta pill that GLIDES from the previous tab to the tapped one
 * (~350ms, the material curve — deliberately unhurried), the icon recolors
 * as the pill arrives and the label fades in. Equal-width slots so the pill
 * only ever translates (transform-only → UI-thread cheap).
 */
export function FloatingTabBar({ state, descriptors, navigation }: TabBarProps) {
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [slotWidth, setSlotWidth] = useState(0);
  const pillX = useSharedValue(0);

  const routeCount = state.routes.length;
  const targetX = H_PADDING + state.index * slotWidth;
  useEffect(() => {
    pillX.set(
      reduced || slotWidth === 0
        ? targetX
        : withTiming(targetX, { duration: 350, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
    );
  }, [pillX, targetX, reduced, slotWidth]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.get() }],
  }));

  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 16, right: 16, bottom: 14 + insets.bottom }}
    >
      <View
        className="h-16 flex-row items-center rounded-[20px] border border-border bg-surface"
        style={[navShadow, { paddingHorizontal: H_PADDING }]}
        onLayout={(event) =>
          setSlotWidth((event.nativeEvent.layout.width - H_PADDING * 2) / routeCount)
        }
      >
        {slotWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: (64 - PILL_HEIGHT) / 2,
                left: 0,
                width: slotWidth,
                height: PILL_HEIGHT,
                borderRadius: 999,
                backgroundColor: c.primary,
              },
              pillStyle,
            ]}
          />
        ) : null}

        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const Icon = ICONS[route.name] ?? Compass;
          const label = (descriptors[route.key]?.options.title ?? route.name) as string;
          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              className="h-full flex-1 flex-row items-center justify-center gap-2"
            >
              <Icon
                size={21}
                color={focused ? c.onPrimary : c.muted}
                weight={focused ? 'fill' : 'regular'}
              />
              {focused ? (
                <Animated.View entering={reduced ? undefined : FadeIn.delay(140).duration(220)}>
                  <Text className="font-sans-bold text-[13px] text-on-primary">{label}</Text>
                </Animated.View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
