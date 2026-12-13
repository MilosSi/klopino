import { Pressable, Text, View } from 'react-native';

/** Aktivna / Istorija sub-tab switch — underline on the active tab, same screen. */
export function SubTabs({
  tab,
  onChange,
  labels,
}: {
  tab: 'active' | 'history';
  onChange: (tab: 'active' | 'history') => void;
  labels: { active: string; history: string };
}) {
  return (
    <View className="flex-row gap-6 border-b border-border px-[22px]">
      {(['active', 'history'] as const).map((value) => (
        <Pressable
          key={value}
          onPress={() => onChange(value)}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === value }}
          className={`-mb-px pb-2.5 ${tab === value ? 'border-b-2 border-primary' : 'border-b-2 border-transparent'}`}
        >
          <Text
            className={`text-[15px] ${tab === value ? 'font-sans-semibold text-ink' : 'font-sans-medium text-muted'}`}
          >
            {labels[value]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
