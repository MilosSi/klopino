import { LOCALES, type Locale } from '@so/domain';
import en from './locales/en.json';
import ru from './locales/ru.json';
import sr from './locales/sr.json';

/**
 * Central transactional-email renderer. All copy lives in ./locales/*.json —
 * covered by the same diacritics/Cyrillic/key-parity CI gates as app copy; no
 * user-visible string is allowed in this file. The markup is deliberately email-client HTML
 * (nested tables, inline styles, no JS/web fonts) — do NOT modernize it:
 * Outlook's Word engine and Gmail break anything else.
 *
 * Language: pass a concrete locale when the recipient's language is known
 * (buyer flows carry it via DTO + buyers.locale), or BILINGUAL for partner
 * mail with no stored language — the full sr message first, then the en
 * version below a divider.
 */

/** Same enum as the app locales (@so/domain) — re-exported for iteration. */
export const EMAIL_LOCALES = LOCALES;
export type EmailLocale = Locale;

/** sr message + en version below — for recipients whose language is unknown. */
export const BILINGUAL = 'sr+en';
export type EmailLang = EmailLocale | typeof BILINGUAL;

/** Copy shape is anchored to sr.json; en/ru must match it to compile. */
type Copy = typeof sr;
const COPY: Record<EmailLocale, Copy> = { sr, en, ru };

/** Support contact shown in invites/ban/invoice (same address as the app). */
export const SUPPORT_EMAIL = 'podrska@klopino.example';

/** Logo assets served by the web app (apps/web/public/email/) — email clients
 *  need absolute https URLs, so the caller passes WEB_BASE_URL. */
const logoUrl = (webBaseUrl: string): string =>
  `${webBaseUrl}/email/klopino-znak.png`;
const logoCreamUrl = (webBaseUrl: string): string =>
  `${webBaseUrl}/email/klopino-znak-krem.png`;

export type EmailTemplate =
  | { kind: 'BUYER_VERIFICATION'; verifyUrl: string }
  | { kind: 'PASSWORD_RESET'; audience: 'buyer' | 'staff'; resetUrl: string }
  | { kind: 'CHAIN_INVITE'; chainName: string; resetUrl: string }
  | { kind: 'STAFF_INVITE'; resetUrl: string }
  | { kind: 'BUYER_BAN'; reason: string; banExpiresAt: Date | null }
  | {
      kind: 'INVOICE_ISSUED';
      /** Invoice period as stored: `YYYY-MM`. */
      period: string;
      /** Integer minor units (RSD). */
      total: number;
      dueAt: Date;
      panelUrl: string;
    };

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

/** Email copy is Latin-script Serbian (invoice-mail precedent), en-GB, ru-RU. */
const BCP47: Record<EmailLocale, string> = {
  sr: 'sr-Latn-RS',
  en: 'en-GB',
  ru: 'ru-RU',
};

const formatDate = (locale: EmailLocale, date: Date): string =>
  new Intl.DateTimeFormat(BCP47[locale], {
    dateStyle: 'long',
    timeZone: 'Europe/Belgrade',
  }).format(date);

/** `YYYY-MM` → localized month + year (e.g. „jul 2026."). */
const formatPeriod = (locale: EmailLocale, period: string): string => {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(BCP47[locale], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1)));
};

const formatAmount = (locale: EmailLocale, amount: number): string =>
  new Intl.NumberFormat(BCP47[locale]).format(amount);

// --- design tokens (README "Design Tokens" — shared with panel & mobile) ---
const TERRACOTTA = '#C45A2A';
const INK = '#22190F';
const CARD = '#FBF7F0';
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = 'Arial,Helvetica,sans-serif';
const MONO = "'Courier New',Courier,monospace";

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Replace a single `{{name}}` hole. Throws when the hole is missing so a
 * locale edit that drops a placeholder fails the template spec loudly instead
 * of silently shipping mail without (e.g.) the support contact.
 */
const fill = (template: string, name: string, value: string): string => {
  const hole = `{{${name}}}`;
  if (!template.includes(hole)) {
    throw new Error(`email copy is missing the ${hole} placeholder`);
  }
  return template.replace(hole, () => value);
};

const supportLinkHtml = `<a href="mailto:${SUPPORT_EMAIL}" style="color:${TERRACOTTA};text-decoration:none;font-weight:bold;">${SUPPORT_EMAIL}</a>`;

// --- shared card rows ---

const accentBar = (color: string): string =>
  `<tr><td style="height:5px;line-height:5px;font-size:0;background:${color};" bgcolor="${color}">&nbsp;</td></tr>`;

/** Logo lockup: the real mark (terracotta Z) + wordmark; staff variant adds a
 *  right badge. `alt` + fixed size so a blocked-images client still reads it. */
const logoRow = (webBaseUrl: string, badge?: string): string =>
  `<tr><td class="zp" style="padding:34px 44px 0;">` +
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${badge ? ' width="100%" style="width:100%;"' : ''}><tr>` +
  `<td width="32" style="width:32px;height:32px;vertical-align:middle;"><img src="${esc(logoUrl(webBaseUrl))}" width="32" height="32" alt="Klopino" style="display:block;width:32px;height:32px;"></td>` +
  `<td style="padding-left:11px;font-family:${SERIF};font-size:20px;font-weight:bold;color:${INK};letter-spacing:-0.01em;">Klopino</td>` +
  (badge
    ? `<td align="right" style="font-family:${MONO};font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#8d7f6c;">${esc(badge)}</td>`
    : '') +
  `</tr></table></td></tr>`;

const eyebrowRow = (text: string): string =>
  `<tr><td class="zp" style="padding:30px 44px 0;font-family:${MONO};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#A8998A;">${esc(text)}</td></tr>`;

const titleRow = (text: string): string =>
  `<tr><td class="zp zh" style="padding:12px 44px 0;font-family:${SERIF};font-size:29px;line-height:35px;mso-line-height-rule:exactly;font-weight:bold;color:${INK};letter-spacing:-0.015em;">${esc(text)}</td></tr>`;

/** Secondary-language section title (bilingual mail, below the divider). */
const secondaryTitleRow = (text: string): string =>
  `<tr><td class="zp" style="padding:26px 44px 0;font-family:${SERIF};font-size:20px;line-height:26px;mso-line-height-rule:exactly;font-weight:bold;color:${INK};letter-spacing:-0.01em;">${esc(text)}</td></tr>`;

/** `introHtml` is pre-escaped by the caller (may carry a bold span). */
const introRow = (introHtml: string, topPadding = 14): string =>
  `<tr><td class="zp" style="padding:${topPadding}px 44px 0;font-family:${SANS};font-size:16px;line-height:26px;mso-line-height-rule:exactly;color:#5F5346;">${introHtml}</td></tr>`;

/** Secondary-language paragraph (slightly smaller than the primary intro). */
const secondaryTextRow = (html: string): string =>
  `<tr><td class="zp" style="padding:12px 44px 0;font-family:${SANS};font-size:15px;line-height:23px;mso-line-height-rule:exactly;color:#5F5346;">${html}</td></tr>`;

/** Bulletproof button: bgcolor on the td, block-level anchor inside.
 *  Mockups 01–03 sit it 28px under the intro; 04 (full header) uses 26px. */
const buttonRow = (url: string, label: string, topPadding = 28): string =>
  `<tr><td style="padding:${topPadding}px 44px 0;">` +
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
  `<td style="background:${TERRACOTTA};border-radius:11px;" bgcolor="${TERRACOTTA}">` +
  `<a href="${esc(url)}" style="display:block;padding:15px 34px;font-family:${SANS};font-size:16px;font-weight:bold;color:#FFFFFF;text-decoration:none;mso-line-height-rule:exactly;line-height:20px;">${esc(label)}</a>` +
  `</td></tr></table></td></tr>`;

/** Info box: bold lead sentence + regular remainder. */
const infoBoxRow = (lead: string, rest: string): string =>
  `<tr><td style="padding:26px 44px 0;">` +
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;background:#F4EDE1;border:1px solid #E6DAC8;border-radius:12px;" bgcolor="#F4EDE1">` +
  `<tr><td style="padding:16px 20px;font-family:${SANS};font-size:14px;line-height:22px;mso-line-height-rule:exactly;color:#5F5346;"><span style="font-weight:bold;color:${INK};">${esc(lead)}</span> ${esc(rest)}</td></tr>` +
  `</table></td></tr>`;

/** "Šta zatim" list (verification mail only) — same box, numbered rows. */
const stepsBoxRow = (title: string, steps: readonly string[]): string =>
  `<tr><td class="zp" style="padding:30px 44px 0;">` +
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;background:#F4EDE1;border:1px solid #E6DAC8;border-radius:12px;" bgcolor="#F4EDE1">` +
  `<tr><td style="padding:20px 22px 6px;font-family:${MONO};font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#A8998A;">${esc(title)}</td></tr>` +
  steps
    .map(
      (step, i) =>
        `<tr><td style="padding:0 22px ${i === steps.length - 1 ? 20 : 6}px;font-family:${SANS};font-size:15px;line-height:23px;color:#5F5346;"><span style="color:${TERRACOTTA};font-weight:bold;">${i + 1}.</span>&nbsp;&nbsp;${esc(step)}</td></tr>`,
    )
    .join('') +
  `</table></td></tr>`;

const dividerRow = (): string =>
  `<tr><td style="padding:26px 44px 0;"><div style="height:1px;background:#E6DAC8;line-height:1px;font-size:0;">&nbsp;</div></td></tr>`;

/** `closingHtml` is pre-escaped by the caller (may carry a mailto link). */
const closingRow = (closingHtml: string): string =>
  `<tr><td style="padding:20px 44px 34px;font-family:${SANS};font-size:13px;line-height:20px;mso-line-height-rule:exactly;color:#8d7f6c;">${closingHtml}</td></tr>`;

/** Full terracotta header — invites only (the welcome mails). The cream-tile
 *  logo variant keeps the mark visible on the terracotta background. */
const inviteHeader = (
  webBaseUrl: string,
  eyebrow: string,
  title: string,
): string =>
  `<tr><td class="zp" style="padding:34px 44px 32px;background:${TERRACOTTA};" bgcolor="${TERRACOTTA}">` +
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
  `<td width="32" style="width:32px;height:32px;vertical-align:middle;"><img src="${esc(logoCreamUrl(webBaseUrl))}" width="32" height="32" alt="Klopino" style="display:block;width:32px;height:32px;border-radius:10px;"></td>` +
  `<td style="padding-left:11px;font-family:${SERIF};font-size:20px;font-weight:bold;color:${CARD};letter-spacing:-0.01em;">Klopino</td>` +
  `</tr></table>` +
  `<div style="font-family:${MONO};font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#F0D8CB;margin-top:26px;">${esc(eyebrow)}</div>` +
  `<div class="zh" style="font-family:${SERIF};font-size:30px;line-height:36px;mso-line-height-rule:exactly;font-weight:bold;color:#FFFFFF;letter-spacing:-0.015em;margin-top:10px;">${esc(title)}</div>` +
  `</td></tr>`;

/** Page skeleton: preheader + centered 600px card + footer (no legal line). */
const page = (
  lang: string,
  title: string,
  preheader: string,
  cardRows: string,
  footerText: string,
): string =>
  `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
<!--[if mso]><style>body,table,td,a{font-family:Arial,Helvetica,sans-serif !important;}</style><![endif]-->
<style>
  @media only screen and (max-width:620px){
    .zw{width:100% !important;}
    .zp{padding-left:24px !important;padding-right:24px !important;}
    .zh{font-size:25px !important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:#E6DCCB;" bgcolor="#E6DCCB">
<span style="display:none !important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all;">${esc(preheader)}</span>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;background:#E6DCCB;" bgcolor="#E6DCCB">
  <tr><td align="center" style="padding:40px 16px 56px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;border-collapse:collapse;" class="zw">
      <tr><td>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;border-collapse:collapse;background:${CARD};border:1px solid #DFD3BF;border-radius:14px;overflow:hidden;" bgcolor="${CARD}" class="zw">${cardRows}</table>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;border-collapse:collapse;" class="zw">
            <tr><td style="padding:20px 44px 0;font-family:${SANS};font-size:12px;line-height:20px;mso-line-height-rule:exactly;color:#8d7f6c;">${esc(footerText)}</td></tr>
          </table>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

/**
 * Per-language building blocks of one message. `secondary` is the compact
 * form appended below the divider in a BILINGUAL render: small title + body
 * paragraphs, no second button (the primary button serves both languages).
 */
interface MessageParts {
  subject: string;
  preheader: string;
  /** Accent/logo/eyebrow/title block (or the full invite header). */
  header: string;
  /** Intro + button + info/steps rows. */
  body: string;
  /** Compact repeat for the secondary language: title + paragraphs. */
  secondary: string;
  /** Pre-escaped closing line html. */
  closing: string;
  text: string;
}

/** Assemble the parts of one (or two) languages into the final mail. */
const assemble = (
  lang: EmailLang,
  footerAuto: string,
  primary: MessageParts,
  secondary?: MessageParts,
): RenderedEmail => ({
  subject: secondary
    ? `${primary.subject} / ${secondary.subject}`
    : primary.subject,
  text: secondary
    ? `${primary.text}\n\n---\n\n${secondary.text}`
    : primary.text,
  html: page(
    lang === BILINGUAL ? 'sr' : lang,
    primary.subject,
    primary.preheader,
    primary.header +
      primary.body +
      (secondary ? dividerRow() + secondary.secondary : '') +
      dividerRow() +
      closingRow(
        secondary
          ? `${primary.closing}<br><br>${secondary.closing}`
          : primary.closing,
      ),
    footerAuto,
  ),
});

/** Build one language's parts for a template. */
function buildParts(
  template: EmailTemplate,
  locale: EmailLocale,
  webBaseUrl: string,
): MessageParts {
  const copy = COPY[locale];

  switch (template.kind) {
    case 'BUYER_VERIFICATION': {
      const c = copy.verification;
      return {
        subject: c.subject,
        preheader: c.preheader,
        header:
          accentBar(TERRACOTTA) +
          logoRow(webBaseUrl) +
          eyebrowRow(c.eyebrow) +
          titleRow(c.title),
        body:
          introRow(esc(c.intro)) +
          buttonRow(template.verifyUrl, c.button) +
          stepsBoxRow(c.stepsTitle, [c.step1, c.step2, c.step3]),
        secondary: secondaryTitleRow(c.title) + secondaryTextRow(esc(c.intro)),
        closing: esc(c.closing),
        text: `${c.intro}\n\n${template.verifyUrl}\n\n${c.closing}`,
      };
    }

    case 'PASSWORD_RESET': {
      const c = copy.passwordReset;
      const v = template.audience === 'buyer' ? c.buyer : c.staff;
      const staff = template.audience === 'staff';
      return {
        subject: c.subject,
        preheader: v.preheader,
        header:
          accentBar(staff ? INK : TERRACOTTA) +
          logoRow(webBaseUrl, staff ? copy.common.panelBadge : undefined) +
          eyebrowRow(c.eyebrow) +
          titleRow(c.title),
        body:
          introRow(esc(v.intro)) +
          buttonRow(template.resetUrl, c.button) +
          infoBoxRow(c.linkValid, v.afterExpiry),
        secondary:
          secondaryTitleRow(c.title) +
          secondaryTextRow(esc(v.intro)) +
          secondaryTextRow(`${esc(c.linkValid)} ${esc(v.afterExpiry)}`),
        closing: esc(v.closing),
        text: `${v.intro}\n\n${template.resetUrl}\n\n${c.linkValid} ${v.afterExpiry}\n\n${v.closing}`,
      };
    }

    case 'CHAIN_INVITE': {
      const c = copy.chainInvite;
      const chainBold = `<span style="font-weight:bold;color:${INK};">${esc(template.chainName)}</span>`;
      const introHtml = fill(esc(c.intro), 'chainName', chainBold);
      const introText = fill(c.intro, 'chainName', template.chainName);
      return {
        subject: c.subject,
        preheader: c.preheader,
        header: inviteHeader(webBaseUrl, c.eyebrow, c.title),
        body:
          introRow(introHtml, 30) +
          buttonRow(template.resetUrl, c.button, 26) +
          infoBoxRow(c.inviteValid, c.afterExpiry),
        secondary:
          secondaryTitleRow(c.title) +
          secondaryTextRow(introHtml) +
          secondaryTextRow(`${esc(c.inviteValid)} ${esc(c.afterExpiry)}`),
        closing: fill(esc(c.closing), 'supportEmail', supportLinkHtml),
        text: `${introText}\n\n${template.resetUrl}\n\n${c.inviteValid} ${c.afterExpiry}\n\n${fill(c.closing, 'supportEmail', SUPPORT_EMAIL)}`,
      };
    }

    case 'STAFF_INVITE': {
      const c = copy.staffInvite;
      return {
        subject: c.subject,
        preheader: c.preheader,
        header: inviteHeader(webBaseUrl, c.eyebrow, c.title),
        body:
          introRow(esc(c.intro), 30) +
          buttonRow(template.resetUrl, c.button, 26) +
          infoBoxRow(c.inviteValid, c.afterExpiry),
        secondary:
          secondaryTitleRow(c.title) +
          secondaryTextRow(esc(c.intro)) +
          secondaryTextRow(`${esc(c.inviteValid)} ${esc(c.afterExpiry)}`),
        closing: fill(esc(c.closing), 'supportEmail', supportLinkHtml),
        text: `${c.intro}\n\n${template.resetUrl}\n\n${c.inviteValid} ${c.afterExpiry}\n\n${fill(c.closing, 'supportEmail', SUPPORT_EMAIL)}`,
      };
    }

    case 'BUYER_BAN': {
      const c = copy.buyerBan;
      const intro =
        template.banExpiresAt === null
          ? c.introPermanent
          : fill(
              c.introTimed,
              'date',
              formatDate(locale, template.banExpiresAt),
            );
      return {
        subject: c.subject,
        preheader: c.preheader,
        // Serious/no-CTA mail: ink bar, reason boxed, support link only.
        header:
          accentBar(INK) +
          logoRow(webBaseUrl) +
          eyebrowRow(c.eyebrow) +
          titleRow(c.title),
        body:
          introRow(esc(intro)) +
          infoBoxRow(`${c.reasonLabel}:`, template.reason),
        secondary: secondaryTitleRow(c.title) + secondaryTextRow(esc(intro)),
        closing: fill(esc(c.closing), 'supportEmail', supportLinkHtml),
        text: `${intro}\n\n${c.reasonLabel}: ${template.reason}\n\n${fill(c.closing, 'supportEmail', SUPPORT_EMAIL)}`,
      };
    }

    case 'INVOICE_ISSUED': {
      const c = copy.invoiceIssued;
      const period = formatPeriod(locale, template.period);
      const total = formatAmount(locale, template.total);
      const due = formatDate(locale, template.dueAt);
      const intro = fill(fill(c.intro, 'period', period), 'total', total);
      const dueLead = fill(c.dueLead, 'date', due);
      return {
        subject: fill(c.subject, 'period', period),
        preheader: fill(c.preheader, 'period', period),
        header:
          accentBar(INK) +
          logoRow(webBaseUrl, copy.common.panelBadge) +
          eyebrowRow(c.eyebrow) +
          titleRow(c.title),
        body:
          introRow(esc(intro)) +
          buttonRow(template.panelUrl, c.button) +
          infoBoxRow(dueLead, c.dueRest),
        secondary:
          secondaryTitleRow(c.title) +
          secondaryTextRow(esc(intro)) +
          secondaryTextRow(`${esc(dueLead)} ${esc(c.dueRest)}`),
        closing: fill(esc(c.closing), 'supportEmail', supportLinkHtml),
        text: `${intro}\n\n${template.panelUrl}\n\n${dueLead} ${c.dueRest}\n\n${fill(c.closing, 'supportEmail', SUPPORT_EMAIL)}`,
      };
    }

    default: {
      const exhaustive: never = template;
      throw new Error(`Unknown email template: ${JSON.stringify(exhaustive)}`);
    }
  }
}

export function renderEmail(
  template: EmailTemplate,
  lang: EmailLang,
  webBaseUrl: string,
): RenderedEmail {
  if (lang === BILINGUAL) {
    return assemble(
      lang,
      COPY.sr.common.footerAuto,
      buildParts(template, 'sr', webBaseUrl),
      buildParts(template, 'en', webBaseUrl),
    );
  }
  return assemble(
    lang,
    COPY[lang].common.footerAuto,
    buildParts(template, lang, webBaseUrl),
  );
}
