import { SetMetadata } from '@nestjs/common';

/** Metadata key marking a route as auth-exempt (read by the global JwtAuthGuard). */
export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Opt a route (or controller) out of the GLOBAL JwtAuthGuard. Auth is on by
 * default app-wide (fail-closed): a route with no `@Public()` requires a valid
 * token. Mark only token-free surfaces — login/refresh, health, public
 * browse. No principal is attached to a `@Public()` route.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
