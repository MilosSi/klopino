import { Text, View } from 'react-native';

export type Tone = 'neutral' | 'honey' | 'success' | 'danger' | 'info';

// soft background + ink text pairs (tonal, never white-on-bright).
// Neutral gets a hairline so it doesn't dissolve into a surface-2 row.
const PILL: Record<Tone, string> = {
  neutral: 'border border-border bg-surface-2',
  honey: 'bg-warning-soft',
  success: 'bg-success-soft',
  danger: 'bg-danger-soft',
  info: 'bg-info-soft',
};
const INK: Record<Tone, string> = {
  neutral: 'text-muted',
  honey: 'text-warning-ink',
  success: 'text-success-ink',
  danger: 'text-danger-ink',
  info: 'text-info-ink',
};
const DOT: Record<Tone, string> = {
  neutral: 'bg-border-strong',
  honey: 'bg-warning',
  success: 'bg-success',
  danger: 'bg-danger',
  info: 'bg-info',
};

/** Status pill: soft/ink pair + optional 7px dot (Design Tokens: status system). */
export function StatusPill({
  tone,
  label,
  dot = true,
}: {
  tone: Tone;
  label: string;
  dot?: boolean;
}) {
  return (
    <View
      className={`flex-row items-center gap-2 self-start rounded-full px-3 py-1.5 ${PILL[tone]}`}
    >
      {dot ? <View className={`h-[7px] w-[7px] rounded-full ${DOT[tone]}`} /> : null}
      <Text className={`font-sans-bold text-[13px] ${INK[tone]}`}>{label}</Text>
    </View>
  );
}
