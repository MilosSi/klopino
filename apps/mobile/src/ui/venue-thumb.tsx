import type { VenueType } from '@so/contracts';
import { Image } from 'expo-image';
import { View } from 'react-native';
import { VENUE_TYPE_ICON } from './offer-card';
import { useThemeColors } from './theme-colors';

/** Square venue visual: chain logo, or the type glyph on the accent-soft block. */
export function VenueThumb({
  type,
  logoUrl,
  size = 56,
}: {
  type: VenueType;
  logoUrl: string | null;
  size?: number;
}) {
  const c = useThemeColors();
  const TypeIcon = VENUE_TYPE_ICON[type];
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-[13px] bg-accent-soft"
      style={{ width: size, height: size }}
    >
      {logoUrl ? (
        <Image
          source={{ uri: logoUrl }}
          style={{ width: size, height: size }}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <TypeIcon size={Math.round(size * 0.46)} color={c.muted} weight="duotone" />
      )}
    </View>
  );
}
