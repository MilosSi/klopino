import type { PriorityTokenResponse } from '@so/contracts';
import { useTranslation } from 'react-i18next';
import { formatDate, pluralCategory } from '../lib/format';
import { earliestTokenExpiry } from '../lib/priority-tokens';
import { ConfirmSheet } from './confirm-sheet';

/**
 * O13 confirm: aiming a token is a commitment — the modal spells out
 * the venue, this token's expiry and what remains in the wallet afterwards.
 */
export function PriorityConfirm({
  visible,
  token,
  tokenList,
  venueName,
  loading,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  /** The token about to be aimed. */
  token: PriorityTokenResponse;
  /** ALL live tokens — the modal derives what remains after this one. */
  tokenList: PriorityTokenResponse[];
  venueName: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const remaining = tokenList.filter((row) => row.id !== token.id);
  const nextExpiry = earliestTokenExpiry(remaining);
  const lines = [
    t('profile.priorityConfirmBody', { venue: venueName }),
    t('profile.priorityConfirmExpiry', {
      date: formatDate(token.expiresAt, i18n.language),
    }),
    remaining.length === 0 || nextExpiry === null
      ? t('profile.priorityConfirmLast')
      : t(`profile.priorityConfirmRemaining.${pluralCategory(i18n.language, remaining.length)}`, {
          count: remaining.length,
          date: formatDate(nextExpiry, i18n.language),
        }),
  ];
  return (
    <ConfirmSheet
      visible={visible}
      title={t('profile.priorityConfirmTitle')}
      lines={lines}
      confirmLabel={t('profile.priorityConfirmCta')}
      cancelLabel={t('common.cancel')}
      loading={loading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
