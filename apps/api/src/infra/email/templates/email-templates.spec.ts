import {
  BILINGUAL,
  EMAIL_LOCALES,
  renderEmail,
  type EmailTemplate,
} from './email-templates';

const BASE = 'https://app.klopino.example';
const VERIFY_URL = `${BASE}/verify-email?token=tok-123`;
const RESET_URL = `${BASE}/reset-password?token=tok-456`;
const PANEL_URL = `${BASE}/venue/reports/finance`;

const ALL_TEMPLATES: EmailTemplate[] = [
  { kind: 'BUYER_VERIFICATION', verifyUrl: VERIFY_URL },
  { kind: 'PASSWORD_RESET', audience: 'buyer', resetUrl: RESET_URL },
  { kind: 'PASSWORD_RESET', audience: 'staff', resetUrl: RESET_URL },
  { kind: 'CHAIN_INVITE', chainName: 'Zlatno zrno', resetUrl: RESET_URL },
  { kind: 'STAFF_INVITE', resetUrl: RESET_URL },
  { kind: 'BUYER_BAN', reason: 'Ponovljeni nedolasci.', banExpiresAt: null },
  {
    kind: 'BUYER_BAN',
    reason: 'Ponovljeni nedolasci.',
    banExpiresAt: new Date('2026-08-30T12:00:00Z'),
  },
  {
    kind: 'INVOICE_ISSUED',
    period: '2026-07',
    total: 12400,
    dueAt: new Date('2026-08-15T12:00:00Z'),
    panelUrl: PANEL_URL,
  },
];

describe('renderEmail', () => {
  it('renders the buyer verification email (sr) with the real logo', () => {
    const mail = renderEmail(
      { kind: 'BUYER_VERIFICATION', verifyUrl: VERIFY_URL },
      'sr',
      BASE,
    );
    expect(mail.subject).toBe('Potvrdite svoj nalog');
    // No fallback URL row: the URL appears exactly once, in the button href.
    expect(mail.html.split(VERIFY_URL).length - 1).toBe(1);
    expect(mail.text).toContain(VERIFY_URL);
    expect(mail.html).toContain('lang="sr"');
    // The real mark, absolute URL, alt text for blocked-images clients.
    expect(mail.html).toContain(`src="${BASE}/email/klopino-znak.png"`);
    expect(mail.html).toContain('alt="Klopino"');
  });

  it('localizes subjects: en is English, ru is Cyrillic', () => {
    const tpl: EmailTemplate = {
      kind: 'BUYER_VERIFICATION',
      verifyUrl: VERIFY_URL,
    };
    expect(renderEmail(tpl, 'en', BASE).subject).toBe('Confirm your account');
    expect(renderEmail(tpl, 'ru', BASE).subject).toMatch(
      /\p{Script=Cyrillic}/u,
    );
  });

  it('differentiates the staff reset from the buyer reset', () => {
    const buyer = renderEmail(
      { kind: 'PASSWORD_RESET', audience: 'buyer', resetUrl: RESET_URL },
      'sr',
      BASE,
    );
    const staff = renderEmail(
      { kind: 'PASSWORD_RESET', audience: 'staff', resetUrl: RESET_URL },
      'sr',
      BASE,
    );
    // Staff variant: "PARTNERSKI PANEL" badge + ink accent bar; buyer: terracotta.
    expect(staff.html).toContain('Partnerski panel');
    expect(buyer.html).not.toContain('Partnerski panel');
    expect(staff.html).toContain('#22190F;" bgcolor="#22190F"');
    expect(buyer.html).toContain('#C45A2A;" bgcolor="#C45A2A"');
    for (const mail of [buyer, staff]) {
      expect(mail.html.split(RESET_URL).length - 1).toBe(1);
      expect(mail.text).toContain(RESET_URL);
    }
  });

  it('renders the chain invite with the chain name, cream logo and support contact', () => {
    const mail = renderEmail(
      { kind: 'CHAIN_INVITE', chainName: 'Zlatno zrno', resetUrl: RESET_URL },
      'sr',
      BASE,
    );
    expect(mail.subject).toBe('Dobro došli u Klopino — postavite lozinku');
    expect(mail.html).toContain('Zlatno zrno');
    expect(mail.html).toContain('podrska@klopino.example');
    // Terracotta header carries the cream-tile logo variant.
    expect(mail.html).toContain(`src="${BASE}/email/klopino-znak-krem.png"`);
    expect(mail.text).toContain('Zlatno zrno');
  });

  it('HTML-escapes the chain name but leaves the plain-text variant raw', () => {
    const mail = renderEmail(
      {
        kind: 'CHAIN_INVITE',
        chainName: 'Pekara "A&B" <Centar>',
        resetUrl: RESET_URL,
      },
      'sr',
      BASE,
    );
    expect(mail.html).toContain('Pekara &quot;A&amp;B&quot; &lt;Centar&gt;');
    expect(mail.html).not.toContain('<Centar>');
    expect(mail.text).toContain('Pekara "A&B" <Centar>');
  });

  it('renders the platform-staff invite without any chain framing', () => {
    const mail = renderEmail(
      { kind: 'STAFF_INVITE', resetUrl: RESET_URL },
      'sr',
      BASE,
    );
    expect(mail.subject).toBe('Dobro došli u Klopino — postavite lozinku');
    // Platform team joins the ADMIN panel — no chain, no partner-panel copy.
    expect(mail.html).not.toContain('lanac');
    expect(mail.html).not.toContain('partnerski panel');
    expect(mail.html.split(RESET_URL).length - 1).toBe(1);
    expect(mail.text).toContain(RESET_URL);
  });

  it('renders the ban email: no CTA button, reason boxed, support contact', () => {
    const mail = renderEmail(
      {
        kind: 'BUYER_BAN',
        reason: 'Ponovljeni nedolasci.',
        banExpiresAt: null,
      },
      'sr',
      BASE,
    );
    expect(mail.subject).toBe('Vaš Klopino nalog je pauziran');
    // Permanent ban: the e2e contract — "trajno" in the plain-text body.
    expect(mail.text).toContain('trajno');
    expect(mail.text).toContain('Ponovljeni nedolasci.');
    // No action to take → no bulletproof button; only the mailto support link.
    expect(mail.html).not.toContain('border-radius:11px');
    expect(mail.html).toContain('mailto:podrska@klopino.example');
    // Serious tone: ink accent bar, not terracotta.
    expect(mail.html).toContain('#22190F;" bgcolor="#22190F"');
  });

  it('formats the timed ban expiry in the locale (Latin-script Serbian)', () => {
    const banExpiresAt = new Date('2026-08-30T12:00:00Z');
    const sr = renderEmail(
      { kind: 'BUYER_BAN', reason: 'x', banExpiresAt },
      'sr',
      BASE,
    );
    expect(sr.text).toContain('30. avgust 2026');
    expect(sr.text).not.toMatch(/\p{Script=Cyrillic}/u);
    const en = renderEmail(
      { kind: 'BUYER_BAN', reason: 'x', banExpiresAt },
      'en',
      BASE,
    );
    expect(en.text).toContain('30 August 2026');
  });

  it('ban email HTML-escapes the admin-supplied reason (text stays raw)', () => {
    const mail = renderEmail(
      { kind: 'BUYER_BAN', reason: '<b>x</b>', banExpiresAt: null },
      'sr',
      BASE,
    );
    expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.text).toContain('<b>x</b>');
  });

  it('renders the invoice email with localized period, amount and due date', () => {
    const mail = renderEmail(
      {
        kind: 'INVOICE_ISSUED',
        period: '2026-07',
        total: 12400,
        dueAt: new Date('2026-08-15T12:00:00Z'),
        panelUrl: PANEL_URL,
      },
      'sr',
      BASE,
    );
    expect(mail.subject).toContain('jul 2026');
    expect(mail.html).toContain('12.400');
    expect(mail.text).toContain('15. avgust 2026');
    // Partner-panel mail: badge + panel link in the button href.
    expect(mail.html).toContain('Partnerski panel');
    expect(mail.html.split(PANEL_URL).length - 1).toBe(1);
    expect(mail.text).toContain(PANEL_URL);
  });

  it('BILINGUAL renders the full sr message with the en version below a divider', () => {
    const mail = renderEmail(
      { kind: 'CHAIN_INVITE', chainName: 'Zlatno zrno', resetUrl: RESET_URL },
      BILINGUAL,
      BASE,
    );
    expect(mail.subject).toBe(
      'Dobro došli u Klopino — postavite lozinku / Welcome to Klopino — set your password',
    );
    // Both languages present in html and text; the chain name in both blocks.
    expect(mail.html).toContain('Otvoren je nalog za lanac');
    expect(mail.html).toContain('An account for the chain');
    expect(mail.html.split('Zlatno zrno').length - 1).toBe(2);
    expect(mail.text).toContain('Otvoren je nalog za lanac');
    expect(mail.text).toContain('An account for the chain');
    // One button serves both languages.
    expect(mail.html.split(RESET_URL).length - 1).toBe(1);
    // Both closings, sr first.
    expect(mail.html).toContain('Niste očekivali ovaj poziv?');
    expect(mail.html).toContain('Didn&#39;t expect this invitation?');
  });

  it('BILINGUAL localizes formats per language block (invoice period/amount)', () => {
    const mail = renderEmail(
      {
        kind: 'INVOICE_ISSUED',
        period: '2026-07',
        total: 12400,
        dueAt: new Date('2026-08-15T12:00:00Z'),
        panelUrl: PANEL_URL,
      },
      BILINGUAL,
      BASE,
    );
    expect(mail.text).toContain('jul 2026');
    expect(mail.text).toContain('July 2026');
    expect(mail.text).toContain('12.400');
    expect(mail.text).toContain('12,400');
  });

  it('never leaks unresolved placeholders, HTML in text, or legal footer', () => {
    for (const tpl of ALL_TEMPLATES) {
      for (const lang of [...EMAIL_LOCALES, BILINGUAL] as const) {
        const mail = renderEmail(tpl, lang, BASE);
        expect(mail.subject.length).toBeGreaterThan(0);
        expect(mail.html).not.toContain('{{');
        expect(mail.text).not.toContain('{{');
        expect(mail.text).not.toMatch(/<[a-z]/i);
        // No legal footer line and no fallback URL row — only the
        // "automated message" line remains.
        expect(mail.html).not.toContain('Bulevar oslobo');
        expect(mail.html).not.toContain('Ako dugme ne radi');
        // Email-client budget: Gmail clips at ~100KB.
        expect(Buffer.byteLength(mail.html, 'utf8')).toBeLessThan(50_000);
      }
    }
  });
});
