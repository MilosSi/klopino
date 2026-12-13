import { ArrowRight } from 'phosphor-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useThemeColors } from './theme-colors';

const TRACK_HEIGHT = 60;
const KNOB_SIZE = 48;
const PADDING = 6;
/** Fraction of the track the knob must cross to count as a confirm. */
const CONFIRM_AT = 0.85;

/**
 * Swipe-to-confirm: a deliberate drag, not a tappable
 * button — confirming collection bills the venue, so a pocket tap must not
 * trigger it. Transform-only knob (UI-thread cheap); reduced motion skips the
 * snap-back animation, never the gesture.
 */
export function SwipeConfirm({
  label,
  onConfirm,
  loading = false,
  testID,
}: {
  label: string;
  onConfirm: () => void;
  loading?: boolean;
  /** Stable hook for the Maestro S-matrix (gesture flows). */
  testID?: string;
}) {
  const c = useThemeColors();
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const knobX = useSharedValue(0);
  const maxX = Math.max(0, trackWidth - KNOB_SIZE - PADDING * 2);

  // PanResponder (RN core — no gesture-handler root requirement, works on the
  // web preview too); values flow into the reanimated transform. The responder
  // is created ONCE — recreating it per render would sever an in-flight drag
  // (the parent re-renders every second for the countdown) — so its callbacks
  // read the latest props from a stable instance box kept fresh by an effect.
  const latest = useRef({ maxX: 0, loading: false, onConfirm });
  useEffect(() => {
    latest.current = { maxX, loading, onConfirm };
  });
  const pan = useMemo(
    () =>
      // The callbacks read latest.current at GESTURE time only (never during
      // render); the linter can't see through PanResponder.create and assumes
      // a render-time read.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => !latest.current.loading,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          !latest.current.loading && Math.abs(gesture.dx) > 4,
        onPanResponderMove: (_event, gesture) => {
          knobX.set(Math.min(Math.max(gesture.dx, 0), latest.current.maxX));
        },
        onPanResponderRelease: (_event, gesture) => {
          const limit = latest.current.maxX;
          if (limit > 0 && gesture.dx >= limit * CONFIRM_AT) {
            knobX.set(limit);
            latest.current.onConfirm();
            return;
          }
          knobX.set(withTiming(0, { duration: 180, easing: Easing.bezier(0.4, 0, 0.2, 1) }));
        },
      }),
    [knobX],
  );

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: knobX.get() }],
  }));

  // Snap home whenever a confirm attempt ends (parent clears `loading` on
  // failure without unmounting) — the knob must not stay parked at the end.
  useEffect(() => {
    if (!loading) {
      knobX.set(reduced ? 0 : withTiming(0, { duration: 180 }));
    }
  }, [loading, reduced, knobX]);

  return (
    <View
      testID={testID}
      accessibilityLabel={label}
      className="justify-center overflow-hidden rounded-[16px] bg-primary-strong"
      style={{ height: TRACK_HEIGHT }}
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      {/* White label on the fill in BOTH themes (dc markup) — on-primary flips
          to dark ink in dark mode, which reads badly on this long strip. */}
      <Text
        className="text-center font-sans-bold text-base text-white"
        style={{ paddingLeft: KNOB_SIZE / 2 }}
      >
        {label}
      </Text>
      {/* Animated.View is NOT css-interop registered — className would be
          silently dropped (same trap as SafeAreaView); every style lives here. */}
      <Animated.View
        {...pan.panHandlers}
        style={[
          {
            position: 'absolute',
            left: PADDING,
            top: PADDING,
            width: KNOB_SIZE,
            height: KNOB_SIZE,
            borderRadius: 12,
            backgroundColor: '#ffffff',
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#000',
            shadowOpacity: 0.2,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 3 },
            elevation: 3,
          },
          knobStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={c.primary} />
        ) : (
          <ArrowRight size={24} color={c.primary} weight="bold" />
        )}
      </Animated.View>
    </View>
  );
}
