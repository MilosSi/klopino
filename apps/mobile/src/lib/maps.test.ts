import { mapUrl } from './maps';

describe('mapUrl (open the venue in the platform maps app)', () => {
  const at = { lat: 44.8231, lng: 20.4504 };

  it('ios → Apple Maps query', () => {
    expect(mapUrl('ios', at, 'Pekara Ogled')).toBe('maps:0,0?q=Pekara%20Ogled@44.8231,20.4504');
  });

  it('android → geo: intent with a labeled pin', () => {
    expect(mapUrl('android', at, 'Pekara Ogled')).toBe(
      'geo:44.8231,20.4504?q=44.8231,20.4504(Pekara%20Ogled)',
    );
  });

  it('web/other → Google Maps URL', () => {
    expect(mapUrl('web', at, 'Pekara Ogled')).toBe(
      'https://www.google.com/maps/search/?api=1&query=44.8231%2C20.4504',
    );
  });
});
