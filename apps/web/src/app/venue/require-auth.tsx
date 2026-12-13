import { useTranslation } from 'react-i18next';
import { Navigate, Outlet } from 'react-router';
import { useVenues } from '../../lib/auth';

/**
 * Session guard for the /venue area. `GET /venues` is the session probe: while
 * it loads we show a spinner; a 401/error means no session ⇒ redirect to login;
 * a 200 renders the authenticated shell (the nested routes).
 */
export function RequireAuth() {
  const { t } = useTranslation('venue');
  const venues = useVenues();

  if (venues.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        <span
          className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary"
          role="status"
          aria-label={t('shell.loading')}
        />
      </div>
    );
  }

  if (venues.isError || !venues.data) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet context={venues.data} />;
}
