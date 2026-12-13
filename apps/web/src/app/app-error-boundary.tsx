import * as Sentry from '@sentry/react';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';

/**
 * Fallback for a crashed React tree. It CAN use i18n: the common
 * namespace is bundled and i18next inits synchronously at module import (see
 * src/i18n/index.ts), so there is no async-loading window where the boundary
 * could render before translations exist — if the i18n module itself failed,
 * the whole app would have crashed at import time, before any boundary.
 */
function ErrorFallback(): ReactElement {
  const { t } = useTranslation('common');
  return (
    <div
      role="alert"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface px-6 text-center"
    >
      <p className="text-base text-ink">{t('errorFallback.message')}</p>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        {t('errorFallback.reload')}
      </Button>
    </div>
  );
}

/**
 * Sentry.ErrorBoundary around the app: captures the render error (a no-op
 * when no DSN was configured — captureException without an initialized client
 * silently drops) and shows the minimal reload fallback instead of a white
 * screen.
 */
export function AppErrorBoundary({ children }: { children: ReactNode }): ReactElement {
  return <Sentry.ErrorBoundary fallback={<ErrorFallback />}>{children}</Sentry.ErrorBoundary>;
}
