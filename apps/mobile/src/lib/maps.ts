import type { LatLng } from './format';

/**
 * Deep link to the platform's maps app for a venue pin (reservation card's map
 * button). Pure string building — platform arrives as a parameter so this stays
 * testable without native modules.
 */
export function mapUrl(platform: string, at: LatLng, label: string): string {
  const point = `${at.lat},${at.lng}`;
  if (platform === 'ios') {
    return `maps:0,0?q=${encodeURIComponent(label)}@${point}`;
  }
  if (platform === 'android') {
    return `geo:${point}?q=${point}(${encodeURIComponent(label)})`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(point)}`;
}
