import type { CronHeartbeatService } from '../infra/cron-heartbeat.service';
import { InvoiceCron } from './invoice.cron';
import type { InvoiceService } from './invoice.service';

// The scheduler fires at 00:00 Europe/Belgrade on the 1st — still the
// previous day in UTC. The run must close the month that just ended.
describe('InvoiceCron', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  async function periodDraftedAt(nowIso: string): Promise<string | undefined> {
    vi.useFakeTimers({ now: new Date(nowIso), toFake: ['Date'] });
    const generateDraftFor = vi.fn().mockResolvedValue(undefined);
    const heartbeat = {
      run: (_name: string, work: () => Promise<unknown>) => work(),
    } as unknown as CronHeartbeatService;
    const cron = new InvoiceCron(
      { generateDraftFor } as unknown as InvoiceService,
      heartbeat,
    );
    await cron.draftPreviousMonth();
    return generateDraftFor.mock.calls[0]?.[0] as string | undefined;
  }

  it('drafts December when it fires at Belgrade midnight on January 1st (CET)', async () => {
    expect(await periodDraftedAt('2026-12-31T23:00:00Z')).toBe('2026-12');
  });

  it('drafts July when it fires at Belgrade midnight on August 1st (CEST)', async () => {
    expect(await periodDraftedAt('2026-07-31T22:00:00Z')).toBe('2026-07');
  });

  it('drafts October across the autumn DST switch', async () => {
    expect(await periodDraftedAt('2026-10-31T23:00:00Z')).toBe('2026-10');
  });
});
