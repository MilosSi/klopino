import { ActivityIndicator, Pressable, Text } from 'react-native';
import { useThemeColors } from './theme-colors';

type Variant = 'fill' | 'outline' | 'tonal';
type Tone = 'success' | 'danger' | 'honey';

const TONAL_BG: Record<Tone, string> = {
  success: 'bg-success-soft',
  danger: 'bg-danger-soft',
  honey: 'bg-warning-soft',
};
const TONAL_INK: Record<Tone, string> = {
  success: 'text-success-ink',
  danger: 'text-danger-ink',
  honey: 'text-warning-ink',
};

interface ButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** fill = the ONE terracotta primary action; outline = hairline; tonal = soft semantic. */
  variant?: Variant;
  tone?: Tone;
}

/** 56px / 14px radius; Commissioner 700 16px label. */
export function Button({
  label,
  onPress,
  loading,
  disabled,
  variant = 'fill',
  tone = 'success',
}: ButtonProps) {
  const c = useThemeColors();
  const off = disabled || loading;
  const surface =
    variant === 'fill'
      ? 'bg-primary-strong'
      : variant === 'outline'
        ? 'border border-border-strong bg-surface'
        : TONAL_BG[tone];
  const text =
    variant === 'fill' ? 'text-on-primary' : variant === 'outline' ? 'text-ink' : TONAL_INK[tone];

  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: loading }}
      className={`h-14 flex-row items-center justify-center rounded-[14px] px-5 ${surface} ${
        off ? 'opacity-50' : ''
      }`}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'fill' ? c.onPrimary : c.primary} />
      ) : (
        <Text className={`font-sans-bold text-base ${text}`}>{label}</Text>
      )}
    </Pressable>
  );
}
