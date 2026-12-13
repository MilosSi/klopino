import nodemailer from 'nodemailer';
import { SmtpEmailProvider, type SmtpEmailConfig } from './smtp-email.provider';

const sendMail = vi.fn(async () => ({ messageId: 'x' }));

vi.mock('nodemailer', () => ({
  default: { createTransport: vi.fn(() => ({ sendMail })) },
}));

const createTransport = vi.mocked(nodemailer.createTransport);

const MAILPIT: SmtpEmailConfig = {
  host: 'localhost',
  port: 1025,
  secure: false,
  from: 'Klopino <no-reply@klopino.example>',
};

describe('SmtpEmailProvider', () => {
  beforeEach(() => {
    sendMail.mockClear();
    createTransport.mockClear();
  });

  it('builds the transport from config (no auth for Mailpit)', () => {
    new SmtpEmailProvider(MAILPIT);
    expect(createTransport).toHaveBeenCalledWith({
      host: 'localhost',
      port: 1025,
      secure: false,
      requireTLS: false,
      auth: undefined,
    });
  });

  it('requires STARTTLS on a plain-port transport when asked (SMTP provider on 587 behind a VPS provider)', () => {
    new SmtpEmailProvider({
      ...MAILPIT,
      host: 'smtp.example.com',
      port: 587,
      requireTls: true,
    });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ port: 587, secure: false, requireTLS: true }),
    );
  });

  it('passes auth when a user is configured (Mailgun)', () => {
    new SmtpEmailProvider({
      ...MAILPIT,
      host: 'smtp.mailgun.org',
      port: 587,
      user: 'postmaster@mail.klopino.example',
      pass: 'secret',
    });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: { user: 'postmaster@mail.klopino.example', pass: 'secret' },
      }),
    );
  });

  it('sends mail with the From header and the message fields', async () => {
    const provider = new SmtpEmailProvider(MAILPIT);
    await provider.send({
      to: 'buyer@example.com',
      subject: 'Zdravo',
      text: 'telo',
      html: '<p>telo</p>',
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: 'Klopino <no-reply@klopino.example>',
      to: 'buyer@example.com',
      subject: 'Zdravo',
      text: 'telo',
      html: '<p>telo</p>',
    });
  });
});
