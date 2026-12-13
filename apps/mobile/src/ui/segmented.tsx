import type { IconProps } from 'phosphor-react-native';
import { useEffect, useState, type ComponentType } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useThemeColors } from './theme-colors';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon: ComponentType<IconProps>;
}

const TRACK_PADDING = 4;
const CARD_HEIGHT = 40;

/**
 * Lista/Mapa switch: surface-2 track with ONE white active card that GLIDES to
 * the tapped option (280ms, material curve) — same motion language as the
 * bottom-nav pill. Equal slots ⇒ transform-only ⇒ UI-thread cheap.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const c = useThemeColors();
  const reduced = useReducedMotion();
  const [slotWidth, setSlotWidth] = useState(0);
  const cardX = useSharedValue(0);

  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const targetX = TRACK_PADDING + index * slotWidth;

  useEffect(() => {
    cardX.set(
      reduced || slotWidth === 0
        ? targetX
        : withTiming(targetX, { duration: 280, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
    );
  }, [cardX, targetX, reduced, slotWidth]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: cardX.get() }],
  }));

  return (
    <View
      className="flex-row rounded-[13px] border border-border bg-surface-2"
      style={{ padding: TRACK_PADDING }}
      onLayout={(event) =>
        setSlotWidth((event.nativeEvent.layout.width - TRACK_PADDING * 2) / options.length)
      }
    >
      {slotWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: TRACK_PADDING,
              left: 0,
              width: slotWidth,
              height: CARD_HEIGHT,
              borderRadius: 10,
              backgroundColor: c.surface,
              shadowColor: '#2a211a',
              shadowOpacity: 0.1,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
              elevation: 2,
            },
            cardStyle,
          ]}
        />
      ) : null}

      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            className="flex-1 flex-row items-center justify-center gap-2"
            style={{ height: CARD_HEIGHT }}
          >
            <Icon size={17} color={active ? c.ink : c.muted} weight="regular" />
            <Text
              className={`text-sm ${active ? 'font-sans-semibold text-ink' : 'font-sans-medium text-muted'}`}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
