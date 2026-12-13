import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUpdateChain } from '../../lib/admin-chains';
import { ApiError } from '../../lib/api-client';
import { Dialog } from '../../ui/dialog';
import { isValidOptionalEmail, isValidOptionalPhone, isValidPib } from './chain-fields';
import { InfoIcon } from './icons';

const FIELD_CLASS =
  'h-[42px] rounded-xl border border-border-strong bg-surface px-[13px] text-[14.5px] text-ink placeholder:text-muted';
const LABEL_CLASS = 'text-[13px] font-semibold text-muted';

/**
 * Izmeni podatke lanca: a full-object edit of a chain's identity
 * and contact fields. Pricing and logo keep their dedicated editors and the
 * owner's login e-mail is not editable here. Optional fields are sent as an
 * explicit `null` (the update contract requires every key). The parent mounts
 * this dialog fresh per open (conditional render), so stale inputs never leak.
 */
export function EditChainDialog({
  open,
  onOpenChange,
  chain,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chain: {
    id: string;
    name: string;
    pib: string;
    registrationNumber: string;
    contactEmail: string | null;
    contactPhone: string | null;
    billingEmail: string | null;
  };
}) {
  const { t } = useTranslation('admin');
  const update = useUpdateChain(chain.id);

  const [name, setName] = useState(chain.name);
  const [pib, setPib] = useState(chain.pib);
  const [registrationNumber, setRegistrationNumber] = useState(chain.registrationNumber);
  const [contactEmail, setContactEmail] = useState(chain.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(chain.contactPhone ?? '');
  const [billingEmail, setBillingEmail] = useState(chain.billingEmail ?? '');

  const contactEmailValid = isValidOptionalEmail(contactEmail);
  const billingEmailValid = isValidOptionalEmail(billingEmail);
  const contactPhoneValid = isValidOptionalPhone(contactPhone);

  const valid =
    name.trim().length > 0 &&
    isValidPib(pib) &&
    registrationNumber.trim().length > 0 &&
    contactEmailValid &&
    contactPhoneValid &&
    billingEmailValid;

  const submit = () => {
    if (!valid) return;
    update.mutate(
      {
        name: name.trim(),
        pib: pib.trim(),
        registrationNumber: registrationNumber.trim(),
        contactEmail: contactEmail.trim() || null,
        contactPhone: contactPhone.trim() || null,
        billingEmail: billingEmail.trim() || null,
      },
      {
        onSuccess: () => {
          onOpenChange(false);
        },
      },
    );
  };

  const errorCode = update.error instanceof ApiError ? update.error.code : null;
  const pibError = errorCode === 'ONBOARDING_PIB_TAKEN' ? t('editChain.errPibTaken') : null;
  const genericError = update.isError && pibError === null ? t('editChain.error') : null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('editChain.title')}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[560px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      <p className="mb-[18px] mt-2 text-sm leading-[1.55] text-muted">{t('editChain.sub')}</p>
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="edit-chain-name" className={LABEL_CLASS}>
            {t('editChain.nameLabel')}
          </label>
          <input
            id="edit-chain-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            placeholder={t('editChain.namePlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        <div className="grid grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="edit-chain-pib" className={LABEL_CLASS}>
              {t('editChain.pibLabel')}
            </label>
            <input
              id="edit-chain-pib"
              value={pib}
              inputMode="numeric"
              onChange={(event) => {
                setPib(event.target.value);
              }}
              placeholder={t('editChain.pibPlaceholder')}
              className={`${FIELD_CLASS} font-mono text-sm`}
            />
            {pibError ? <p className="text-[12.5px] text-danger-ink">{pibError}</p> : null}
          </div>
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="edit-chain-reg" className={LABEL_CLASS}>
              {t('editChain.regLabel')}
            </label>
            <input
              id="edit-chain-reg"
              value={registrationNumber}
              inputMode="numeric"
              onChange={(event) => {
                setRegistrationNumber(event.target.value);
              }}
              placeholder={t('editChain.regPlaceholder')}
              className={`${FIELD_CLASS} font-mono text-sm`}
            />
          </div>
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="edit-chain-contact-email" className={LABEL_CLASS}>
            {t('editChain.contactEmailLabel')}
          </label>
          <input
            id="edit-chain-contact-email"
            type="email"
            value={contactEmail}
            onChange={(event) => {
              setContactEmail(event.target.value);
            }}
            placeholder={t('editChain.contactEmailPlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="edit-chain-contact-phone" className={LABEL_CLASS}>
            {t('editChain.contactPhoneLabel')}
          </label>
          <input
            id="edit-chain-contact-phone"
            type="tel"
            value={contactPhone}
            onChange={(event) => {
              setContactPhone(event.target.value);
            }}
            placeholder={t('editChain.contactPhonePlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="edit-chain-billing-email" className={LABEL_CLASS}>
            {t('editChain.billingEmailLabel')}
          </label>
          <input
            id="edit-chain-billing-email"
            type="email"
            value={billingEmail}
            onChange={(event) => {
              setBillingEmail(event.target.value);
            }}
            placeholder={t('editChain.billingEmailPlaceholder')}
            className={FIELD_CLASS}
          />
          <div className="flex items-start gap-2 text-[12.5px] leading-normal text-muted">
            <InfoIcon className="mt-0.5 shrink-0" />
            {t('editChain.billingEmailInfo')}
          </div>
        </div>
      </div>
      {genericError ? (
        <p role="alert" className="mt-3 text-sm text-danger-ink">
          {genericError}
        </p>
      ) : null}
      <div className="mt-[22px] flex justify-end gap-2.5">
        <button
          type="button"
          onClick={() => {
            onOpenChange(false);
          }}
          className="rounded-xl border border-border-strong px-4 py-[11px] text-sm font-semibold text-muted"
        >
          {t('editChain.cancel')}
        </button>
        <button
          type="button"
          disabled={!valid || update.isPending}
          onClick={submit}
          className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
        >
          {t('editChain.save')}
        </button>
      </div>
    </Dialog>
  );
}
