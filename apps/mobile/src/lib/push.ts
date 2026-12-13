import type { PushLocale } from '@so/contracts';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { apiFetch } from './api-client';
import { getNotificationsEnabled } from './prefs';
import { getItem, setItem, deleteItem } from './storage';

const TOKEN_KEY = 'so.pushToken';

/**
 * Register this device for push — ONLY when the Profil toggle is on, the
 * platform supports it (never web; Expo Go has no remote push) and the buyer
 * granted the OS permission. Idempotent: the API upserts by token, and a
 * re-register refreshes the stored locale.
 */
export async function registerPush(locale: PushLocale): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!(await getNotificationsEnabled())) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    const granted = permission.granted
      ? true
      : (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) return;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Klopino',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }

    const projectId: unknown = Constants.expoConfig?.extra?.eas?.projectId;
    const token = (
      await Notifications.getExpoPushTokenAsync(
        typeof projectId === 'string' ? { projectId } : undefined,
      )
    ).data;
    await apiFetch<void>('/me/push-tokens', {
      method: 'POST',
      body: {
        token,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        locale,
      },
    });
    await setItem(TOKEN_KEY, token);
  } catch {
    // No push ≠ broken app: Expo Go, denied permission, offline — all degrade
    // silently; the next app start retries.
  }
}

/** Unregister on toggle-off / logout (BEFORE the session is cleared). */
export async function unregisterPush(): Promise<void> {
  try {
    const token = await getItem(TOKEN_KEY);
    if (!token) return;
    await apiFetch<void>('/me/push-tokens/unregister', {
      method: 'POST',
      body: { token },
    });
    await deleteItem(TOKEN_KEY);
  } catch {
    // Best effort — a dead token is also reaped server-side on first send.
  }
}
