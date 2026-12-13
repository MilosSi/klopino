import {
  Bread,
  BowlSteam,
  Cake,
  Carrot,
  Coffee,
  Cookie,
  Cherries,
  Egg,
  Hamburger,
  IceCream,
  Orange,
  Pizza,
  type IconProps,
} from 'phosphor-react-native';
import { useEffect, type ComponentType } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const CREAM = '#fbf6ee';

interface FloatSpec {
  Icon: ComponentType<IconProps>;
  top: `${number}%`;
  left: `${number}%`;
  size: number;
  /** Drift amplitude in px and full-cycle duration — slow and gentle on purpose. */
  amplitude: number;
  duration: number;
  delay: number;
}

// Hand-placed (deterministic — looks designed, and keeps renders reproducible).
// Kept away from the center-left band where the tagline/thesis sit.
const SPECS: readonly FloatSpec[] = [
  { Icon: Cherries, top: '16%', left: '12%', size: 44, amplitude: 9, duration: 9000, delay: 0 },
  { Icon: Coffee, top: '13%', left: '68%', size: 36, amplitude: 7, duration: 7400, delay: 900 },
  { Icon: Bread, top: '30%', left: '82%', size: 50, amplitude: 10, duration: 10600, delay: 400 },
  { Icon: Pizza, top: '41%', left: '8%', size: 34, amplitude: 8, duration: 8200, delay: 1500 },
  { Icon: Cake, top: '52%', left: '72%', size: 42, amplitude: 9, duration: 9800, delay: 700 },
  { Icon: Orange, top: '27%', left: '38%', size: 28, amplitude: 6, duration: 7000, delay: 1900 },
  { Icon: Cookie, top: '60%', left: '30%', size: 32, amplitude: 7, duration: 8800, delay: 1200 },
  { Icon: Carrot, top: '8%', left: '42%', size: 28, amplitude: 6, duration: 7600, delay: 2200 },
  // Lower band — hugging the edges so the bottom-anchored thesis stays clean.
  { Icon: BowlSteam, top: '46%', left: '55%', size: 30, amplitude: 8, duration: 9400, delay: 500 },
  { Icon: IceCream, top: '66%', left: '86%', size: 34, amplitude: 8, duration: 8600, delay: 1600 },
  { Icon: Egg, top: '74%', left: '58%', size: 24, amplitude: 6, duration: 7200, delay: 300 },
  {
    Icon: Hamburger,
    top: '82%',
    left: '78%',
    size: 40,
    amplitude: 9,
    duration: 10200,
    delay: 1000,
  },
];

function FloatingIcon({ spec }: { spec: FloatSpec }) {
  const reduced = useReducedMotion();
  // Two independent phases (different periods) → a slow Lissajous-style wander
  // in every direction, not a pendulum. Transform-only = UI-thread + GPU cheap.
  const phaseX = useSharedValue(0);
  const phaseY = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    const loop = (duration: number) =>
      withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true);
    phaseX.set(withDelay(spec.delay, loop(spec.duration)));
    phaseY.set(withDelay(spec.delay + 300, loop(Math.round(spec.duration * 0.72))));
  }, [reduced, phaseX, phaseY, spec.delay, spec.duration]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: (phaseX.get() - 0.5) * 2 * spec.amplitude },
      { translateY: (phaseY.get() - 0.5) * 2 * spec.amplitude * 0.8 },
    ],
  }));

  const { Icon } = spec;
  return (
    <Animated.View
      style={[{ position: 'absolute', top: spec.top, left: spec.left, opacity: 0.1 }, style]}
    >
      <Icon size={spec.size} color={CREAM} weight="duotone" />
    </Animated.View>
  );
}

/**
 * Faint cream food glyphs drifting slowly in the terracotta hero (Welcome only —
 * the one signature screen). Texture, not decoration-noise: ~10% opacity, slow
 * sine drift, deterministic layout, static under reduced motion. Never emojis.
 */
export function FloatingFood() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0, zIndex: 1 }}>
      {SPECS.map((spec, index) => (
        <FloatingIcon key={index} spec={spec} />
      ))}
    </View>
  );
}
