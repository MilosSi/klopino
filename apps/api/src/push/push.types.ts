import type { PushKind } from '@so/contracts';

/** DI token for the swappable push backend (mock | expo). */
export const PUSH_PROVIDER = Symbol('PUSH_PROVIDER');

/** One notification to one device. `data` is what the app deep-links on. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { kind: PushKind; subjectId: string };
}

/** Per-message outcome; `deviceGone` marks a token Expo reports dead. */
export interface PushTicket {
  to: string;
  ok: boolean;
  deviceGone: boolean;
}

/**
 * Pure transport: deliver the batch, report per-message tickets. Implementations
 * must NOT throw on individual failures (a bad token must not sink the batch)
 * and must NOT log message bodies.
 */
export interface PushProvider {
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}
