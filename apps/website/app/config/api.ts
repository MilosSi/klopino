// The website's one API dependency (the public partner-lead form). This is
// the single exception to the site's "no @so/* runtime imports" rule: the site
// still never imports `@so/db`/`@so/domain`, and still never talks to the database directly, but
// this one public, unauthenticated lead endpoint is a legitimate exception.
//
// `VITE_API_URL` is a build-time Vite env var (typed via `../vite-env.d.ts`,
// no `any`/cast) so each deploy target (dev/staging/prod) can point at its
// own API without a code change. Falls back to the local dev API so
// `pnpm dev` works out of the box with no `.env` file.
const DEFAULT_API_URL = 'http://localhost:3000';

export function apiUrl(): string {
  return import.meta.env.VITE_API_URL ?? DEFAULT_API_URL;
}
