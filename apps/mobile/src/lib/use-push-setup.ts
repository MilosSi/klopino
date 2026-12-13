import type { PushLocale } from '@so/contracts';
import { PUSH_LOCALES } from '@so/contracts';
import * as Notifications from 'expo-notifications';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { registerPush } from './push';
import { routeForPush } from './push-route';

function asPushLocale(value: string): PushLocale {
  return (PUSH_LOCALES as readonly string[]).includes(value) ? (value as PushLocale) : 'sr';
}

/**
 * Register the device once signed in (re-registers when the
 * app language changes so server copy follows), show foreground notifications,
 * and deep-link taps — including the cold-start tap — via routeForPush.
 */
export function usePushSetup(authed: boolean): void {
  const router = useRouter();
  const { i18n } = useTranslation();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }, []);

  useEffect(() => {
    if (authed) void registerPush(asPushLocale(i18n.language));
  }, [authed, i18n.language]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (data: unknown) => {
      const route = routeForPush(data);
      if (route) router.push(route as Href);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener((response) =>
      open(response.notification.request.content.data),
    );
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) open(response.notification.request.content.data);
    });
    return () => subscription.remove();
  }, [router]);
}
