import { Pressable } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useEffect } from 'react';

const TRACK_W = 44;
const TRACK_H = 26;
const THUMB = 20;
const INSET = 3;
const ON_X = TRACK_W - THUMB - INSET * 2;

/**
 * Toggle (44×26 pill, terracotta when on, white 20px thumb) —
 * RN's Switch renders platform/material chrome that ignores our tokens.
 * Transform-only thumb; reduced motion snaps instead of gliding.
 */
export function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  const reduced = useReducedMotion();
  const x = useSharedValue(value ? ON_X : 0);

  useEffect(() => {
    const target = value ? ON_X : 0;
    x.set(
      reduced
        ? target
        : withTiming(target, { duration: 160, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
    );
  }, [value, reduced, x]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
  }));

  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      className={`justify-center rounded-full ${
        value ? 'bg-primary' : 'border border-border-strong bg-surface-2'
      }`}
      style={{ width: TRACK_W, height: TRACK_H }}
    >
      {/* Animated.View is not css-interop registered — style only. */}
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: INSET,
            width: THUMB,
            height: THUMB,
            borderRadius: THUMB / 2,
            backgroundColor: '#ffffff',
            shadowColor: '#000',
            shadowOpacity: 0.15,
            shadowRadius: 3,
            shadowOffset: { width: 0, height: 1 },
            elevation: 2,
          },
          thumbStyle,
        ]}
      />
    </Pressable>
  );
}
