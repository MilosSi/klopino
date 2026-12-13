import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  CHAIN_LOGO_ACCEPT,
  setAdminChainLogo,
  uploadAdminChainLogo,
  useCreateChain,
} from '../../lib/admin-chains';
import { ApiError } from '../../lib/api-client';
import { Dialog } from '../../ui/dialog';
import { parsePositiveInt } from '../../lib/bag-fee';
import { BagFeeField, FeeModelSwitch } from './bag-fee-field';
import {
  isValidOptionalEmail,
  isValidOptionalPhone,
  isValidOwnerEmail,
  isValidPib,
} from './chain-fields';
import { defaultBagFeeInput, toFeeModelFields } from './bag-fee-input';
import { InfoIcon } from './icons';
import { TrialFieldset } from './trial-fieldset';
import { INITIAL_TRIAL_DRAFT, toTrialTriple, type TrialDraft } from './trial-draft';
import { CURRENCY_UNIT } from '../../lib/format';

/** Platform default prefilled into the monthly-fee input; the bag fee default lives in bag-fee-input. */
const DEFAULT_MONTHLY_FEE = '1200';

const FIELD_CLASS =
  'h-[42px] rounded-xl border border-border-strong bg-surface px-[13px] text-[14.5px] text-ink placeholder:text-muted';
const LABEL_CLASS = 'text-[13px] font-semibold text-muted';

/**
 * Forma · Novi lanac. Invite flow: firstOwner carries the
 * owner's NAME + e-mail and NO password — the owner activates the account via
 * the set-password link. Pricing inputs are required by the create
 * contract, styled like the Cenovnik editor grid. Success navigates straight
 * into the new chain's detail. The parent mounts this dialog fresh per open
 * (conditional render), so stale inputs from a previous attempt never leak.
 */
export function NewChainDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const create = useCreateChain();

  const [name, setName] = useState('');
  const [pib, setPib] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [bagFee, setBagFee] = useState(defaultBagFeeInput);
  const [monthlyFee, setMonthlyFee] = useState(DEFAULT_MONTHLY_FEE);
  const [trial, setTrial] = useState<TrialDraft>(INITIAL_TRIAL_DRAFT);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  const pickLogo = (file: File | null) => {
    // Object URLs are guarded — jsdom has none; the picker still works there.
    if (logoPreview && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(logoPreview);
    }
    setLogoPreview(
      file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null,
    );
    setLogoFile(file);
  };

  // The either/or wire shape, or null while the field is invalid for its model.
  const bagFeeFields = toFeeModelFields(bagFee);
  const monthlyFeeValue = parsePositiveInt(monthlyFee);
  const trialTriple = toTrialTriple(trial);
  // Contact + billing fields are optional: valid when empty OR well-formed.
  const contactEmailValid = isValidOptionalEmail(contactEmail);
  const contactPhoneValid = isValidOptionalPhone(contactPhone);
  const billingEmailValid = isValidOptionalEmail(billingEmail);
  const valid =
    name.trim().length > 0 &&
    isValidPib(pib) &&
    registrationNumber.trim().length > 0 &&
    ownerName.trim().length > 0 &&
    isValidOwnerEmail(email) &&
    contactEmailValid &&
    contactPhoneValid &&
    billingEmailValid &&
    bagFeeFields !== null &&
    monthlyFeeValue !== null &&
    trialTriple !== null;

  /**
   * Post-create logo leg: upload target + PATCH are best-effort —
   * the chain already exists, so a failed upload must never fail the dialog.
   * On failure we still land on the detail and hand it the retry note via
   * router state („Logo nije otpremljen — pokušaj ponovo sa stranice lanca.").
   */
  const finish = async (chainId: string) => {
    let logoFailed = false;
    if (logoFile) {
      setLogoUploading(true);
      try {
        const logoKey = await uploadAdminChainLogo(chainId, logoFile);
        await setAdminChainLogo(chainId, logoKey);
      } catch {
        logoFailed = true;
      } finally {
        setLogoUploading(false);
      }
    }
    onOpenChange(false);
    void navigate(
      `/admin/chains/${chainId}`,
      logoFailed ? { state: { logoUploadFailed: true } } : undefined,
    );
  };

  const submit = () => {
    if (bagFeeFields === null || monthlyFeeValue === null || trialTriple === null) return;
    create.mutate(
      {
        name: name.trim(),
        pib: pib.trim(),
        registrationNumber: registrationNumber.trim(),
        ...bagFeeFields,
        monthlyFeePerVenue: monthlyFeeValue,
        ...trialTriple,
        firstOwner: { email: email.trim(), name: ownerName.trim() },
        ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}),
        ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
        ...(billingEmail.trim() ? { billingEmail: billingEmail.trim() } : {}),
      },
      {
        onSuccess: (response) => {
          void finish(response.chain.id);
        },
      },
    );
  };

  const errorCode = create.error instanceof ApiError ? create.error.code : null;
  const pibError = errorCode === 'ONBOARDING_PIB_TAKEN' ? t('newChain.errPibTaken') : null;
  const emailError =
    errorCode === 'ONBOARDING_EMAIL_TAKEN' || errorCode === 'ONBOARDING_EMAIL_TAKEN_IN_CHAIN'
      ? t('newChain.errEmailTaken')
      : null;
  const genericError =
    create.isError && pibError === null && emailError === null ? t('newChain.error') : null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('newChain.title')}
      titleClassName="text-[21px] font-semibold"
      overlayClassName="bg-ink/45"
      contentClassName="admin-scope max-w-[560px] rounded-[20px] border-border-strong px-[26px] py-6 shadow-none"
    >
      <p className="mb-[18px] mt-2 text-sm leading-[1.55] text-muted">{t('newChain.sub')}</p>
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="new-chain-name" className={LABEL_CLASS}>
            {t('newChain.nameLabel')}
          </label>
          <input
            id="new-chain-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            placeholder={t('newChain.namePlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        <div className="grid grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="new-chain-pib" className={LABEL_CLASS}>
              {t('newChain.pibLabel')}
            </label>
            <input
              id="new-chain-pib"
              value={pib}
              inputMode="numeric"
              onChange={(event) => {
                setPib(event.target.value);
              }}
              placeholder={t('newChain.pibPlaceholder')}
              className={`${FIELD_CLASS} font-mono text-sm`}
            />
            {pibError ? <p className="text-[12.5px] text-danger-ink">{pibError}</p> : null}
          </div>
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="new-chain-reg" className={LABEL_CLASS}>
              {t('newChain.regLabel')}
            </label>
            <input
              id="new-chain-reg"
              value={registrationNumber}
              inputMode="numeric"
              onChange={(event) => {
                setRegistrationNumber(event.target.value);
              }}
              placeholder={t('newChain.regPlaceholder')}
              className={`${FIELD_CLASS} font-mono text-sm`}
            />
          </div>
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="new-chain-owner-name" className={LABEL_CLASS}>
            {t('newChain.ownerNameLabel')}
          </label>
          <input
            id="new-chain-owner-name"
            value={ownerName}
            onChange={(event) => {
              setOwnerName(event.target.value);
            }}
            placeholder={t('newChain.ownerNamePlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="new-chain-email" className={LABEL_CLASS}>
            {t('newChain.emailLabel')}
          </label>
          <input
            id="new-chain-email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            placeholder={t('newChain.emailPlaceholder')}
            className={FIELD_CLASS}
          />
          {emailError ? <p className="text-[12.5px] text-danger-ink">{emailError}</p> : null}
          <div className="flex items-start gap-2 text-[12.5px] leading-normal text-muted">
            <InfoIcon className="mt-0.5 shrink-0" />
            {t('newChain.emailInfo')}
          </div>
        </div>
        {/* Optional public contact (buyers/support) — editable later too. */}
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="new-chain-contact-email" className={LABEL_CLASS}>
            {t('newChain.contactEmailLabel')}
          </label>
          <input
            id="new-chain-contact-email"
            type="email"
            value={contactEmail}
            onChange={(event) => {
              setContactEmail(event.target.value);
            }}
            placeholder={t('newChain.contactEmailPlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="new-chain-contact-phone" className={LABEL_CLASS}>
            {t('newChain.contactPhoneLabel')}
          </label>
          <input
            id="new-chain-contact-phone"
            type="tel"
            value={contactPhone}
            onChange={(event) => {
              setContactPhone(event.target.value);
            }}
            placeholder={t('newChain.contactPhonePlaceholder')}
            className={FIELD_CLASS}
          />
        </div>
        {/* Optional finance recipient for issued invoices. */}
        <div className="flex flex-col gap-[7px]">
          <label htmlFor="new-chain-billing-email" className={LABEL_CLASS}>
            {t('newChain.billingEmailLabel')}
          </label>
          <input
            id="new-chain-billing-email"
            type="email"
            value={billingEmail}
            onChange={(event) => {
              setBillingEmail(event.target.value);
            }}
            placeholder={t('newChain.billingEmailPlaceholder')}
            className={FIELD_CLASS}
          />
          <div className="flex items-start gap-2 text-[12.5px] leading-normal text-muted">
            <InfoIcon className="mt-0.5 shrink-0" />
            {t('newChain.billingEmailInfo')}
          </div>
        </div>
        {/* Optional chain logo — uploaded AFTER create, best-effort. */}
        <div className="flex flex-col gap-[7px]">
          <div className="flex items-center gap-2">
            <label htmlFor="new-chain-logo" className={LABEL_CLASS}>
              {t('newChain.logoLabel')}
            </label>
            <span className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
              {t('newChain.logoOptional')}
            </span>
          </div>
          {logoFile ? (
            <div className="flex items-center gap-3">
              {logoPreview ? (
                <img
                  src={logoPreview}
                  alt={t('newChain.logoPreviewAlt')}
                  className="h-16 w-16 rounded-xl border border-border-strong object-cover"
                />
              ) : (
                <div className="h-16 w-16 rounded-xl border border-border-strong bg-bg" />
              )}
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
                {logoFile.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  pickLogo(null);
                }}
                className="text-[13px] font-semibold text-danger-ink"
              >
                {t('newChain.logoRemove')}
              </button>
            </div>
          ) : (
            <input
              id="new-chain-logo"
              type="file"
              accept={CHAIN_LOGO_ACCEPT}
              onChange={(event) => {
                pickLogo(event.target.files?.[0] ?? null);
              }}
              className="text-[13px] text-muted"
            />
          )}
        </div>
        {/* Pricing — required by the create contract, Cenovnik-editor styling.
            F11: the bag fee is a model switch (Fiksno / Procenat) + one field. */}
        <FeeModelSwitch id="new-chain-fee-model" input={bagFee} onChange={setBagFee} />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <BagFeeField id="new-chain-bag-fee" input={bagFee} onChange={setBagFee} />
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="new-chain-monthly-fee" className={LABEL_CLASS}>
              {t('newChain.monthlyFeeLabel')}
            </label>
            <div className="flex h-[42px] items-center gap-2 rounded-xl border border-border-strong px-[13px]">
              <input
                id="new-chain-monthly-fee"
                value={monthlyFee}
                inputMode="numeric"
                onChange={(event) => {
                  setMonthlyFee(event.target.value);
                }}
                className="min-w-0 flex-1 bg-transparent font-mono text-[15px] font-bold tabular-nums text-ink outline-none"
              />
              <span className="text-[13px] text-muted">{CURRENCY_UNIT}</span>
            </div>
          </div>
        </div>
        {/* Trial config chosen at creation — shared with the
            chain-detail TrialDialog and venue-trial-action's DatePicker. */}
        <TrialFieldset draft={trial} onChange={setTrial} idPrefix="new-chain-trial" />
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
          {t('newChain.cancel')}
        </button>
        <button
          type="button"
          disabled={!valid || create.isPending || logoUploading}
          onClick={submit}
          className="rounded-xl bg-primary-strong px-[18px] py-[11px] text-sm font-bold text-on-primary disabled:opacity-50"
        >
          {t('newChain.confirm')}
        </button>
      </div>
    </Dialog>
  );
}
