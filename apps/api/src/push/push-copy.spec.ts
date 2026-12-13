import { PUSH_KINDS, PUSH_LOCALES } from '@so/contracts';
import { composePush } from './push-copy';

describe('composePush (server-side notification copy, sr/en/ru)', () => {
  it('interpolates params into the device-locale copy', () => {
    const sr = composePush('WINDOW_REMINDER', 'sr', {
      minutes: '30',
      venue: 'Pekara Ogled',
      until: '20:30',
      code: '4471',
    });
    expect(sr.title).toBe('Ostalo je još 30 min prozora');
    expect(sr.body).toBe('Pekara Ogled te čeka do 20:30. Tvoj kod je 4471.');

    const ru = composePush('BAN_LIFTED', 'ru', {});
    expect(ru.title).toBe('С возвращением');
  });

  it('every kind × locale has non-empty title and body (no missed key)', () => {
    for (const kind of PUSH_KINDS) {
      for (const locale of PUSH_LOCALES) {
        const message = composePush(kind, locale, {});
        expect(message.title.length).toBeGreaterThan(0);
        expect(message.body.length).toBeGreaterThan(0);
      }
    }
  });

  it('an unknown placeholder stays literal (never crashes a send)', () => {
    const message = composePush('DISPUTE_RESOLVED', 'en', {});
    expect(message.body).toContain('{{ref}}');
  });
});
