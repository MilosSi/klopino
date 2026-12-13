import { Pressable, Text } from 'react-native';

/** Filter chip (36px): active inverts to ink-on-cream; inactive is a hairline pill. */
export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={`h-9 items-center justify-center rounded-full px-[15px] ${
        active ? 'bg-ink' : 'border border-border bg-surface'
      }`}
    >
      <Text
        numberOfLines={1}
        className={`text-[13px] ${active ? 'font-sans-semibold text-bg' : 'font-sans-medium text-ink'}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
