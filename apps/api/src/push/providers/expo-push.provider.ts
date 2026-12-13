import type { PinoLogger } from 'nestjs-pino';
import type { PushMessage, PushProvider, PushTicket } from '../push.types';
import { safeError } from '../../infra/safe-error';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
// Expo accepts up to 100 messages per request.
const CHUNK = 100;

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/**
 * Expo push service over plain HTTPS (no SDK dep): FCM + APNs behind one API,
 * no credentials needed for sending. A transport failure marks the chunk
 * not-ok (never thrown — one bad batch must not sink a cron run); a
 * DeviceNotRegistered ticket marks the token for reaping.
 */
export class ExpoPushProvider implements PushProvider {
  constructor(private readonly logger: PinoLogger) {}

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    const tickets: PushTicket[] = [];
    for (let at = 0; at < messages.length; at += CHUNK) {
      const chunk = messages.slice(at, at + CHUNK);
      tickets.push(...(await this.sendChunk(chunk)));
    }
    return tickets;
  }

  private async sendChunk(chunk: PushMessage[]): Promise<PushTicket[]> {
    try {
      const started = Date.now();
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          chunk.map((message) => ({
            to: message.to,
            title: message.title,
            body: message.body,
            data: message.data,
            sound: 'default',
          })),
        ),
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        this.logger.error(
          {
            op: 'expoPush',
            status: res.status,
            count: chunk.length,
            latencyMs,
          },
          'Expo push request failed — whole chunk undelivered',
        );
        return chunk.map((message) => ({
          to: message.to,
          ok: false,
          deviceGone: false,
        }));
      }
      const body = (await res.json()) as { data?: ExpoTicket[] };
      const expoTickets = body.data ?? [];
      this.logger.info(
        {
          op: 'expoPush',
          count: chunk.length,
          errors: expoTickets.filter((ticket) => ticket.status === 'error')
            .length,
          latencyMs,
        },
        'Expo push chunk sent',
      );
      return chunk.map((message, index) => {
        const ticket = expoTickets[index];
        const ok = ticket?.status === 'ok';
        return {
          to: message.to,
          ok,
          deviceGone: ticket?.details?.error === 'DeviceNotRegistered',
        };
      });
    } catch (error) {
      this.logger.error(
        { op: 'expoPush', count: chunk.length, error: safeError(error) },
        'Expo push transport error — whole chunk undelivered',
      );
      return chunk.map((message) => ({
        to: message.to,
        ok: false,
        deviceGone: false,
      }));
    }
  }
}
