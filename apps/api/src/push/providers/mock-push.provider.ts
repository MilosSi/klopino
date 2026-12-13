import type { PushMessage, PushProvider, PushTicket } from '../push.types';

/**
 * Test/dev provider: records every message in memory. Tokens containing
 * "dead" report deviceGone — lets tests exercise the token-reaping path.
 */
export class MockPushProvider implements PushProvider {
  readonly sent: PushMessage[] = [];

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    this.sent.push(...messages);
    return messages.map((message) => ({
      to: message.to,
      ok: !message.to.includes('dead'),
      deviceGone: message.to.includes('dead'),
    }));
  }

  reset(): void {
    this.sent.length = 0;
  }
}
