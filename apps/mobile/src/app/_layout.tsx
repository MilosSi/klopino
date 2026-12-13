import '../global.css';
import '../i18n';
import '../ui/interop';

import { Bitter_400Regular, Bitter_600SemiBold, Bitter_700Bold } from '@expo-google-fonts/bitter';
import {
  Commissioner_400Regular,
  Commissioner_500Medium,
  Commissioner_600SemiBold,
  Commissioner_700Bold,
} from '@expo-google-fonts/commissioner';
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
  JetBrainsMono_700Bold,
} from '@expo-google-fonts/jetbrains-mono';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { loadPrefs } from '../lib/prefs';
import { queryClient } from '../lib/query';
import { SessionProvider, useSession } from '../lib/session';
import { usePushSetup } from '../lib/use-push-setup';

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { ready, authed } = useSession();
  usePushSetup(authed);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={authed}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="offer/[dailyOfferId]" />
        <Stack.Screen name="dispute/new/[reservationId]" />
        <Stack.Screen name="dispute/[disputeId]" />
        <Stack.Screen name="follows" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={!authed}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Reachable in both states: the profile CTA and the email deep link. */}
      <Stack.Screen name="verify-email" options={{ presentation: 'modal' }} />
    </Stack>
  );
}

export default function RootLayout() {
  // Persisted theme/language (defaults: light + sr). In an effect — not module
  // top-level — because colorScheme.set() must run in a client environment
  // (static export renders these modules in Node).
  useEffect(() => {
    void loadPrefs();
  }, []);

  const [fontsLoaded] = useFonts({
    Bitter_400Regular,
    Bitter_600SemiBold,
    Bitter_700Bold,
    Commissioner_400Regular,
    Commissioner_500Medium,
    Commissioner_600SemiBold,
    Commissioner_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
    JetBrainsMono_700Bold,
  });

  if (!fontsLoaded) return null;

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <StatusBar style="auto" />
          <RootNavigator />
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
