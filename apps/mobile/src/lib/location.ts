import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import type { LatLng } from './format';

export interface DeviceLocation {
  /** null until known — and stays null when permission is denied (silent). */
  coords: LatLng | null;
  /** Human place label from reverse geocoding ("Dorćol, Beograd"); null = unknown. */
  label: string | null;
  /** Permission outcome — drives the honest location sheet in the app bar. */
  status: 'pending' | 'granted' | 'denied';
  /** Re-ask for permission; on native, a hard denial routes to Settings. */
  retry: () => void;
}

/**
 * One-shot position for the collect swipe (S6): the coordinates cross as
 * evidence metadata. null = permission denied/unavailable — the caller decides
 * how to degrade (the swipe asks the buyer to enable location).
 */
export async function currentCoords(): Promise<LatLng | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return { lat: position.coords.latitude, lng: position.coords.longitude };
  } catch {
    return null;
  }
}

/**
 * One-shot device location for discovery (distance on cards + the app-bar
 * label). Denied/unavailable degrades silently: the list still works, cards
 * just omit "· 400 m". Web dev preview has no expo-location — guarded.
 */
export function useDeviceLocation(): DeviceLocation {
  const [state, setState] = useState<Omit<DeviceLocation, 'retry'>>({
    coords: null,
    label: null,
    status: 'pending',
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (permission.status !== 'granted') {
          // A retry after a hard native denial can only be fixed in Settings —
          // the OS will not show the prompt again.
          if (attempt > 0 && Platform.OS !== 'web' && !permission.canAskAgain) {
            void Linking.openSettings();
          }
          setState((previous) => ({ ...previous, status: 'denied' }));
          return;
        }
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const coords = { lat: position.coords.latitude, lng: position.coords.longitude };
        if (cancelled) return;
        setState({ coords, label: null, status: 'granted' });

        // Reverse geocoding was removed from expo-location on WEB (SDK 49) —
        // it only warns and returns nothing there; the label stays fallback.
        if (Platform.OS === 'web') return;
        const places = await Location.reverseGeocodeAsync({
          latitude: coords.lat,
          longitude: coords.lng,
        });
        const place = places[0];
        const label = [place?.district ?? place?.subregion, place?.city]
          .filter((part): part is string => Boolean(part))
          .join(', ');
        if (!cancelled && label) setState({ coords, label, status: 'granted' });
      } catch {
        // No location = no distance labels; discovery stays fully usable.
        if (!cancelled) setState((previous) => ({ ...previous, status: 'denied' }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}
