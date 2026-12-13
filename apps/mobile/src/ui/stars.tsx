import { Star } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useThemeColors } from './theme-colors';

/** Static star row — the given rating, honey-filled. Display only. */
export function Stars({ value, size = 15 }: { value: number; size?: number }) {
  const c = useThemeColors();
  return (
    <View className="flex-row items-center gap-[3px]">
      {[1, 2, 3, 4, 5].map((step) => (
        <Star
          key={step}
          size={size}
          color={step <= value ? c.accent : c.border}
          weight={step <= value ? 'fill' : 'regular'}
        />
      ))}
    </View>
  );
}

/**
 * Controlled star picker (O14): tapping selects — re-tappable until the caller
 * submits (rating is confirmed with a button, never fired by the tap
 * itself). `disabled` freezes it while the submit is in flight.
 */
export function StarPicker({
  value,
  onChange,
  disabled,
  size = 30,
}: {
  value: number | null;
  onChange: (stars: number) => void;
  disabled?: boolean;
  size?: number;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  return (
    <View className="flex-row items-center gap-2">
      {[1, 2, 3, 4, 5].map((step) => (
        <Pressable
          key={step}
          disabled={disabled}
          onPress={() => onChange(step)}
          accessibilityRole="button"
          accessibilityLabel={t('rating.starLabel', { stars: step })}
          accessibilityState={{ selected: value !== null && step <= value, disabled }}
          hitSlop={6}
        >
          <Star
            size={size}
            color={value !== null && step <= value ? c.accent : c.muted}
            weight={value !== null && step <= value ? 'fill' : 'regular'}
          />
        </Pressable>
      ))}
    </View>
  );
}
