import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  PartnerLeadInput,
  PartnerLeadResult,
  PartnerLeadVenueType,
} from '@so/contracts';
import { PinoLogger } from 'nestjs-pino';
import type { Env } from '../config/env';
import { EmailService } from '../infra/email/email.service';
import { maskEmail } from '../infra/email/email.types';
import { maskPhone } from '../common/mask-phone';
import { PartnerLeadMailError } from './partner-lead.errors';

/** Serbian labels for the ops-inbox mail body — this is an internal
 *  notification, not user-facing i18n copy, so it stays plain (no sr.json). */
const VENUE_TYPE_LABELS: Record<PartnerLeadVenueType, string> = {
  BAKERY: 'Pekara',
  RESTAURANT: 'Restoran',
  CAFE: 'Kafić',
  PASTRY: 'Poslastičarnica',
  HOTEL: 'Hotel',
  CATERING: 'Ketering',
  CHAIN: 'Lanac / više lokala',
  OTHER: 'Drugo',
};

/**
 * Public partner-lead intake.
 *
 * Deliberately does NOT go through `renderEmail`/`EmailTemplate`: that infra
 * renders per-locale, recipient-facing transactional copy gated by the
 * diacritics/Cyrillic/key-parity CI checks (verification, resets, invites).
 * This mail is a one-off INTERNAL notification to the ops inbox listing what
 * a visitor typed — not a template a real person receives — so it is built as
 * plain text here and sent via EmailService directly.
 */
@Injectable()
export class PartnerLeadService {
  constructor(
    private readonly email: EmailService,
    private readonly config: ConfigService<Env, true>,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PartnerLeadService.name);
  }

  async submit(input: PartnerLeadInput): Promise<PartnerLeadResult> {
    // Honeypot ("website"): real visitors never fill it (hidden from sighted
    // users; only a scripted client sees the field at all). A non-empty value
    // is dropped SILENTLY — same {ok:true} response, no mail sent — so an
    // automated client gets no signal that it was caught.
    if (input.website !== undefined && input.website.trim().length > 0) {
      this.logger.warn(
        { action: 'PARTNER_LEAD_HONEYPOT' },
        'partner lead submission dropped (honeypot filled)',
      );
      return { ok: true };
    }

    const to = this.config.get('PARTNER_LEAD_EMAIL', { infer: true });
    try {
      await this.email.send({
        to,
        subject: 'Nova prijava lokala — Klopino partneri',
        text: this.renderText(input),
      });
    } catch (cause) {
      // The mailer failed (EmailError or any other throw from the provider).
      // Log masked fields only — same fields as the success path below, never
      // the raw email/phone/address/message — then surface a typed, stable
      // error. DomainExceptionFilter maps it to a 500 with
      // `{ code: 'PARTNER_LEAD_MAIL_FAILED' }`; no message/cause/stack ever
      // reaches the client.
      this.logger.error(
        {
          action: 'PARTNER_LEAD_MAIL_FAILED',
          venueType: input.venueType,
          venueCount: input.venueCount,
          emailMasked: maskEmail(input.email),
          phoneMasked: maskPhone(input.phone),
        },
        'partner lead notification mail failed to send',
      );
      throw new PartnerLeadMailError({ cause });
    }

    this.logger.info(
      {
        action: 'PARTNER_LEAD_RECEIVED',
        venueType: input.venueType,
        venueCount: input.venueCount,
        emailMasked: maskEmail(input.email),
        phoneMasked: maskPhone(input.phone),
      },
      'partner lead received',
    );
    return { ok: true };
  }

  private renderText(input: PartnerLeadInput): string {
    const lines = [
      `Ime lokala: ${input.venueName}`,
      `Kontakt osoba: ${input.contactName}`,
      `Mejl: ${input.email}`,
      `Telefon: ${input.phone}`,
      `Tip lokala: ${VENUE_TYPE_LABELS[input.venueType]}`,
      `Broj lokala: ${input.venueCount}`,
      `Adresa: ${input.address}`,
    ];
    if (input.message !== undefined && input.message.trim().length > 0) {
      lines.push(`Šta ti obično ostane na kraju dana: ${input.message}`);
    }
    return lines.join('\n');
  }
}
