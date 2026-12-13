import { Crosshair } from '@phosphor-icons/react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import { Button } from './button';

/** Belgrade centre — the map's home when the coordinates are not yet valid. */
const FALLBACK: [number, number] = [44.8125, 20.4612];
const ZOOM = 15;

/** Token-styled pin (a divIcon dodges Leaflet's bundler-hostile PNG assets). */
const PIN = L.divIcon({
  className: '',
  html: '<span style="display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--color-primary-strong);border:2px solid var(--color-surface);box-shadow:0 2px 6px rgba(93,58,26,0.4)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

function parseCoords(lat: string, lng: string): [number, number] | null {
  // Number('') === 0 — an empty field is NOT the coordinate 0,0 (Null Island).
  // Without this check, a freshly cleared/untouched field would parse to a
  // "valid" pin and the map/marker would silently jump to the ocean off Africa.
  if (lat.trim() === '' || lng.trim() === '') return null;
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) return null;
  if (Math.abs(parsedLat) > 90 || Math.abs(parsedLng) > 180) return null;
  return [parsedLat, parsedLng];
}

const round6 = (value: number) => value.toFixed(6);

function ClickToPlace({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (event) => onPick(event.latlng.lat, event.latlng.lng),
  });
  return null;
}

/**
 * Coordinate helper for the venue dialogs: an OSM map with a draggable pin
 * (tap the map or drag to place) + a "use my location" shortcut — the owner is
 * usually standing IN the venue while onboarding it. The numeric fields remain
 * the source of truth; this only writes into them. Until `lat`/`lng` hold a
 * valid pair, the map centers on the Belgrade fallback but renders NO marker —
 * an untouched map must never look like a placed pin (no silent default venue
 * location).
 */
export function LocationPicker({
  lat,
  lng,
  onChange,
}: {
  lat: string;
  lng: string;
  onChange: (lat: string, lng: string) => void;
}) {
  const { t } = useTranslation('venue');
  const [geoError, setGeoError] = useState(false);
  const parsed = parseCoords(lat, lng);
  const coords = parsed ?? FALLBACK;
  const pick = (nextLat: number, nextLng: number) => onChange(round6(nextLat), round6(nextLng));

  const useMyLocation = () => {
    setGeoError(false);
    navigator.geolocation.getCurrentPosition(
      (position) => pick(position.coords.latitude, position.coords.longitude),
      () => setGeoError(true),
    );
  };

  return (
    <div className="space-y-2">
      <div className="h-48 overflow-hidden rounded-lg border border-border-strong">
        {/* key remounts the map on every coordinate change — typed, geolocated,
            AND drag/click (pick() writes back into the same lat/lng props) —
            so the view always recenters on the current pin. */}
        <MapContainer
          key={`${coords[0]}:${coords[1]}`}
          center={coords}
          zoom={ZOOM}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickToPlace onPick={pick} />
          {parsed !== null ? (
            <Marker
              position={coords}
              icon={PIN}
              draggable
              eventHandlers={{
                dragend: (event) => {
                  const at = (event.target as L.Marker).getLatLng();
                  pick(at.lat, at.lng);
                },
              }}
            />
          ) : null}
        </MapContainer>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{t('lokali.mapHint')}</p>
        <Button variant="ghost" size="sm" onClick={useMyLocation}>
          <Crosshair size={15} aria-hidden="true" />
          {t('lokali.useMyLocation')}
        </Button>
      </div>
      {geoError ? (
        <p role="alert" className="text-xs text-danger-ink">
          {t('lokali.geoError')}
        </p>
      ) : null}
    </div>
  );
}
