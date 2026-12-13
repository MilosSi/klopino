import { useTranslation } from 'react-i18next';
import { ApiError } from './api-client';

/**
 * Map an API failure to a translated message via its stable code. Unknown codes
 * (or non-API errors) fall back to a generic line — never a raw message/stack.
 */
export function useErrorText(): (error: unknown) => string {
  const { t, i18n } = useTranslation();
  return (error: unknown) => {
    const code = error instanceof ApiError ? error.code : undefined;
    return code && i18n.exists(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic');
  };
}
