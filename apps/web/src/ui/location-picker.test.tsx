import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '../i18n';
import { LocationPicker } from './location-picker';

/**
 * The venue-dialog tests mock `Marker: () => null`, so they can never observe
 * whether a pin was actually rendered — that mock is why the Null Island bug
 * (Number('') === 0, so an untouched map still "had a pin" at 0,0) shipped
 * green. Here the Marker mock renders its position so presence/placement is
 * assertable, and `useMapEvents` captures the click handler so ClickToPlace's
 * onChange contract (6-decimal strings) is covered directly.
 */
let capturedClick: ((event: { latlng: { lat: number; lng: number } }) => void) | null = null;

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => (
    <div data-testid="map">{children as never}</div>
  ),
  TileLayer: () => null,
  Marker: ({ position }: { position: [number, number] }) => (
    <div data-testid="pin" data-pos={position.join(',')} />
  ),
  useMapEvents: (handlers: {
    click: (event: { latlng: { lat: number; lng: number } }) => void;
  }) => {
    capturedClick = handlers.click;
    return null;
  },
}));

describe('LocationPicker', () => {
  it('renders no pin for empty coordinates — no Null Island default', () => {
    // Fails against the pre-fix parseCoords: Number('') === 0 parsed as a
    // valid [0, 0] pair, so the marker rendered at Null Island instead of
    // being suppressed.
    render(<LocationPicker lat="" lng="" onChange={vi.fn()} />);
    expect(screen.queryByTestId('pin')).not.toBeInTheDocument();
  });

  it('renders the pin at the given coordinates once they are valid', () => {
    render(<LocationPicker lat="44.8" lng="20.46" onChange={vi.fn()} />);
    expect(screen.getByTestId('pin')).toHaveAttribute('data-pos', '44.8,20.46');
  });

  it('a map click reports 6-decimal coordinate strings', () => {
    const onChange = vi.fn();
    render(<LocationPicker lat="" lng="" onChange={onChange} />);

    capturedClick?.({ latlng: { lat: 44.812345678, lng: 20.461234567 } });

    expect(onChange).toHaveBeenCalledWith('44.812346', '20.461235');
  });
});
