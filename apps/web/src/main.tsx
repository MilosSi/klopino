import * as Sentry from '@sentry/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bitter';
import '@fontsource-variable/caveat';
import '@fontsource-variable/commissioner';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import './i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import App from './App.tsx';
import { AppErrorBoundary } from './app/app-error-boundary';
import { ThemeProvider } from './lib/theme';
import { queryClient } from './lib/query';

// Sentry: errors only for the pilot — no tracing, no replay. Unset
// VITE_SENTRY_DSN (the default locally) = Sentry off; every capture call in
// the app is a silent no-op without an initialized client.
const sentryDsn: string | undefined = import.meta.env.VITE_SENTRY_DSN;
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    // Baked at build time by the deploy workflow: 'staging' | 'production'.
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE,
  });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrowserRouter>
          <AppErrorBoundary>
            <App />
          </AppErrorBoundary>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
