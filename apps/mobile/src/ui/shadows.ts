import type { ViewStyle } from 'react-native';

/**
 * Warm-tinted, sparse shadows — only cards and the floating nav get one
 * (not one uniform shadow on everything).
 */
export const cardShadow: ViewStyle = {
  shadowColor: '#5d3a1a',
  shadowOpacity: 0.1,
  shadowRadius: 22,
  shadowOffset: { width: 0, height: 12 },
  elevation: 4,
};

/**
 * Upward shadow for the detail sheet where it overlaps the full-bleed hero —
 * sells the "photo continues underneath" read. (Android
 * elevation can only cast downward; the rounded overlap still carries it.)
 */
export const sheetShadow: ViewStyle = {
  shadowColor: '#140e09',
  shadowOpacity: 0.18,
  shadowRadius: 20,
  shadowOffset: { width: 0, height: -12 },
};

export const navShadow: ViewStyle = {
  shadowColor: '#5d3a1a',
  shadowOpacity: 0.14,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 8 },
  elevation: 8,
};
