import type { ReactNode } from 'react';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useParams } from 'react-router';
import { I18nextProvider } from 'react-i18next';
import '@fontsource-variable/bitter';
import '@fontsource-variable/commissioner';
import '@fontsource-variable/jetbrains-mono';
import i18n from './i18n';
import { DEFAULT_LOCALE, htmlLang, isLocale } from './config/site';
import './app.css';

export function Layout({ children }: { children: ReactNode }) {
  const params = useParams();
  const locale = isLocale(params.locale) ? params.locale : DEFAULT_LOCALE;
  // The language must be set during render, not in an effect — effects never
  // run during build-time prerender, so an effect would ship the wrong
  // `lang` (and untranslated strings) into the static HTML. This call is
  // idempotent and synchronous here because resources are bundled.
  if (i18n.language !== locale) void i18n.changeLanguage(locale);
  return (
    <html lang={htmlLang(locale)}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" type="image/png" href="/favicon.png" />
        {/* Reveal animations only activate when JS is present; prerendered
            HTML stays fully visible for no-JS visitors and crawlers. */}
        {/* Static string, no user input — just adds a class. */}
        <script
          dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js');" }}
        />
        <Meta />
        <Links />
      </head>
      <body>
        <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return <Outlet />;
}
