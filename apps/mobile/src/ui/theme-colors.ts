import { useColorScheme } from 'nativewind';

/**
 * Raw token values for the few React Native props that take a color directly
 * (placeholderTextColor, tab-bar tint, ActivityIndicator) rather than a
 * className. Mirrors the light/dark values in src/global.css.
 */
const light = {
  bg: '#fbf6ee',
  surface: '#ffffff',
  border: '#e2d6c4',
  ink: '#2a211a',
  muted: '#766858',
  primary: '#b34d28',
  onPrimary: '#ffffff',
  accent: '#e89a2c',
  successInk: '#33693f',
  warningInk: '#9a5b12',
  dangerInk: '#8f2c20',
};

const dark = {
  bg: '#1b1613',
  surface: '#241d18',
  border: '#4a3c30',
  ink: '#f4ece1',
  muted: '#a89a8b',
  primary: '#da6a43',
  onPrimary: '#1b1613',
  accent: '#eba94a',
  successInk: '#abd7b6',
  warningInk: '#f0c588',
  dangerInk: '#f0b5aa',
};

export type ThemeColors = typeof light;

export function useThemeColors(): ThemeColors {
  // NativeWind's scheme (class-based, user-toggled) — NOT the device scheme.
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark' ? dark : light;
}
