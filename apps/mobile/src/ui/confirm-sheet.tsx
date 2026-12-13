import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { useThemeColors } from './theme-colors';

/**
 * Yes/cancel confirmation modal (works on web too — RN's Alert does not).
 * One primary action; tapping the dim backdrop or "cancel" dismisses.
 */
export function ConfirmSheet({
  visible,
  title,
  lines,
  confirmLabel,
  cancelLabel,
  loading,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  /** Body paragraphs, rendered in order. */
  lines: string[];
  confirmLabel: string;
  cancelLabel: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const c = useThemeColors();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      {/* The scrim is deliberately NOT a "button" — on web that role renders a
          <button> and the confirm/cancel buttons inside would nest invalidly.
          Dismiss stays reachable via the visible cancel button + back gesture. */}
      <Pressable onPress={onCancel} className="flex-1 items-center justify-center bg-black/45 px-7">
        {/* Stop backdrop-dismiss inside the card. */}
        <Pressable onPress={() => undefined} className="w-full max-w-[400px]">
          <View className="rounded-[20px] border border-border bg-surface px-6 pb-5 pt-6">
            <Text className="font-display-bold text-[20px] text-ink">{title}</Text>
            <View className="mt-3 gap-2">
              {lines.map((line) => (
                <Text key={line} className="font-sans text-[14.5px] leading-[1.55] text-muted">
                  {line}
                </Text>
              ))}
            </View>
            <View className="mt-6 flex-row items-center justify-end gap-3">
              <Pressable
                onPress={onCancel}
                disabled={loading}
                accessibilityRole="button"
                className="h-11 items-center justify-center rounded-[12px] border border-border bg-surface-2 px-5"
              >
                <Text className="font-sans-semibold text-[14px] text-ink">{cancelLabel}</Text>
              </Pressable>
              <Pressable
                onPress={onConfirm}
                disabled={loading}
                accessibilityRole="button"
                accessibilityState={{ busy: loading }}
                className={`h-11 items-center justify-center rounded-[12px] bg-primary-strong px-6 ${
                  loading ? 'opacity-50' : ''
                }`}
              >
                {loading ? (
                  <ActivityIndicator size="small" color={c.onPrimary} />
                ) : (
                  <Text className="font-sans-semibold text-[14px] text-on-primary">
                    {confirmLabel}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
