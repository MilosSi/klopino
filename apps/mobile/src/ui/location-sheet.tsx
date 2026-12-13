import { MapPin } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, Text, View } from 'react-native';
import type { DeviceLocation } from '../lib/location';
import { useThemeColors } from './theme-colors';

/**
 * The app-bar location row's sheet: WHY we use location (nearest-first sort +
 * distance on cards), the current permission status, and — when denied — the
 * one action that fixes it. Stays open across a retry so the status line
 * updates live once the OS prompt is answered.
 */
export function LocationSheet({
  visible,
  location,
  onClose,
}: {
  visible: boolean;
  location: DeviceLocation;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const statusLine =
    location.status === 'granted'
      ? location.label
        ? t('discover.locationOnAt', { place: location.label })
        : t('discover.locationOn')
      : location.status === 'denied'
        ? t('discover.locationOff')
        : t('discover.locationChecking');
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* Scrim is not a button (web would nest <button>s) — dismiss stays via
          the visible close action + back gesture. */}
      <Pressable onPress={onClose} className="flex-1 items-center justify-center bg-black/45 px-7">
        <Pressable onPress={() => undefined} className="w-full max-w-[400px]">
          <View className="rounded-[20px] border border-border bg-surface px-6 pb-5 pt-6">
            <View className="flex-row items-center gap-2.5">
              <MapPin size={22} color={c.primary} weight="fill" />
              <Text className="font-display-bold text-[20px] text-ink">
                {t('discover.locationTitle')}
              </Text>
            </View>
            <Text className="mt-3 font-sans text-[14.5px] leading-[1.55] text-muted">
              {t('discover.locationWhy')}
            </Text>
            <Text
              className={`mt-2 font-sans-semibold text-[14.5px] leading-[1.55] ${
                location.status === 'denied' ? 'text-warning-ink' : 'text-ink'
              }`}
            >
              {statusLine}
            </Text>
            <View className="mt-6 flex-row items-center justify-end gap-3">
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                className="h-11 items-center justify-center rounded-[12px] border border-border bg-surface-2 px-5"
              >
                <Text className="font-sans-semibold text-[14px] text-ink">
                  {t('discover.locationClose')}
                </Text>
              </Pressable>
              {location.status === 'denied' ? (
                <Pressable
                  onPress={location.retry}
                  accessibilityRole="button"
                  className="h-11 items-center justify-center rounded-[12px] bg-primary-strong px-6"
                >
                  <Text className="font-sans-semibold text-[14px] text-on-primary">
                    {t('discover.locationEnable')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
