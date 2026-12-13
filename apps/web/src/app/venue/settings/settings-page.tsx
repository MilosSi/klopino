import {
  chainSettingsUpdateRequestSchema,
  type ChainSettingsResponse,
  type StaffMeResponse,
} from '@so/contracts';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useOutletContext } from 'react-router';
import {
  uploadChainLogo,
  useChainSettings,
  useUpdateChainSettings,
} from '../../../lib/chain-settings';
import { formatBagFee } from '../../../lib/bag-fee';
import { formatPrice } from '../../../lib/format';
import { Button } from '../../../ui/button';
import { Field } from '../../../ui/field';
import { AvatarField } from '../avatar-field';
import { ErrorNote } from '../dialog-parts';
import type { VenueShellContext } from '../venue-shell';

/**
 * "Podešavanja lanca": the CHAIN_OWNER edits the chain identity — name,
 * public contacts, logo (one form, logo included) — while the
 * platform prices are displayed read-only: "menja Klopino tim". Only changed
 * fields ride the PATCH; contacts clear with null, never an empty string.
 */
export function ChainSettingsSection({ me }: { me: StaffMeResponse }) {
  const { t } = useTranslation('venue');
  const chainId = me.chainId ?? '';
  const settings = useChainSettings(chainId);

  if (settings.isError) {
    return (
      <p role="alert" className="text-sm text-danger-ink">
        {t('errors.loadFailed')}
      </p>
    );
  }
  if (!settings.data) return null;
  // key ties the draft to the loaded chain — state initializes from props, no
  // effect-driven prefill (react-hooks/set-state-in-effect).
  return <ChainSettingsForm key={settings.data.id} chainId={chainId} data={settings.data} />;
}

function ChainSettingsForm({ chainId, data }: { chainId: string; data: ChainSettingsResponse }) {
  const { t, i18n } = useTranslation('venue');
  const update = useUpdateChainSettings(chainId);
  const [name, setName] = useState(data.name);
  const [contactEmail, setContactEmail] = useState(data.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(data.contactPhone ?? '');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    contactEmail?: string;
    contactPhone?: string;
  }>({});
  const ids = { name: useId(), email: useId(), phone: useId(), logo: useId() };

  const trimmedName = name.trim();
  const emailValue = contactEmail.trim() === '' ? null : contactEmail.trim();
  const phoneValue = contactPhone.trim() === '' ? null : contactPhone.trim();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFlash(null);
    setUploadError(null);
    // Clear a stale server error from a previous attempt — otherwise the old
    // generic message lingers next to fresh field-level ones.
    update.reset();

    // Field-level validation with the SHARED contract schema BEFORE any request
    // — the user learns WHICH field is wrong, not a generic error after a 400.
    // `name` rides along so the schema's at-least-one-field refine never trips.
    const contactCheck = chainSettingsUpdateRequestSchema.safeParse({
      name: trimmedName,
      contactEmail: emailValue,
      contactPhone: phoneValue,
    });
    if (!contactCheck.success) {
      const errors: { contactEmail?: string; contactPhone?: string } = {};
      for (const issue of contactCheck.error.issues) {
        if (issue.path[0] === 'contactEmail') errors.contactEmail = t('podesavanja.emailInvalid');
        if (issue.path[0] === 'contactPhone') errors.contactPhone = t('podesavanja.phoneInvalid');
      }
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        return;
      }
    }
    setFieldErrors({});

    let logoKey: string | null | undefined;
    if (logoFile) {
      setUploading(true);
      try {
        logoKey = await uploadChainLogo(chainId, logoFile);
      } catch (cause) {
        setUploadError(cause);
        return;
      } finally {
        setUploading(false);
      }
    } else if (logoRemoved && data.logoUrl !== null) {
      logoKey = null;
    }

    const body = {
      ...(trimmedName.length > 0 && trimmedName !== data.name ? { name: trimmedName } : {}),
      ...(emailValue !== data.contactEmail ? { contactEmail: emailValue } : {}),
      ...(phoneValue !== data.contactPhone ? { contactPhone: phoneValue } : {}),
      ...(logoKey !== undefined ? { logoKey } : {}),
    };
    if (Object.keys(body).length === 0) return;
    update.mutate(body, { onSuccess: () => setFlash(t('podesavanja.saved')) });
  };

  return (
    <div className="max-w-2xl space-y-[18px]">
      <header>
        <h1 className="font-display text-[32px] font-semibold tracking-[-0.02em] text-ink">
          {t('podesavanja.title')}
        </h1>
        <p className="mt-1 text-[15px] text-muted">{t('podesavanja.subtitle')}</p>
      </header>

      {flash ? (
        <p
          role="status"
          className="rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-ink"
        >
          {flash}
        </p>
      ) : null}

      <form
        onSubmit={(event) => void submit(event)}
        className="zc space-y-4 rounded-[20px] border border-border bg-surface px-5 py-5"
      >
        <AvatarField
          id={ids.logo}
          personName={data.name}
          currentUrl={data.logoUrl}
          file={logoFile}
          removed={logoRemoved}
          label={t('podesavanja.logoLabel')}
          note={t('podesavanja.logoNote')}
          chooseLabel={t('podesavanja.logoChoose')}
          removeLabel={t('podesavanja.logoRemove')}
          onPick={(file) => {
            setLogoFile(file);
            setLogoRemoved(false);
          }}
          onRemove={() => {
            setLogoFile(null);
            setLogoRemoved(true);
          }}
        />

        <Field
          id={ids.name}
          label={t('podesavanja.nameLabel')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <Field
          id={ids.email}
          label={t('podesavanja.contactEmail')}
          type="email"
          value={contactEmail}
          error={fieldErrors.contactEmail}
          onChange={(event) => {
            setContactEmail(event.target.value);
            setFieldErrors((prev) => ({ ...prev, contactEmail: undefined }));
          }}
        />
        <Field
          id={ids.phone}
          label={t('podesavanja.contactPhone')}
          type="tel"
          value={contactPhone}
          error={fieldErrors.contactPhone}
          onChange={(event) => {
            setContactPhone(event.target.value);
            setFieldErrors((prev) => ({ ...prev, contactPhone: undefined }));
          }}
        />

        <p className="text-[13px] text-muted">
          {t('podesavanja.pibNote')}{' '}
          <span className="font-mono font-semibold text-ink">{data.pib}</span>
        </p>

        <ErrorNote error={uploadError ?? update.error} />
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            disabled={uploading || update.isPending || trimmedName.length === 0}
          >
            {uploading || update.isPending ? t('dialog.saving') : t('podesavanja.save')}
          </Button>
        </div>
      </form>

      <section className="zc rounded-[20px] border border-border bg-surface px-5 py-5">
        <h2 className="font-display text-lg font-semibold text-ink">
          {t('podesavanja.pricesTitle')}
        </h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('podesavanja.bagFee')}</dt>
            <dd className="font-bold text-ink tabular-nums">{formatBagFee(data, i18n.language)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{t('podesavanja.monthlyFee')}</dt>
            <dd className="font-bold text-ink tabular-nums">
              {formatPrice(data.monthlyFeePerVenue, i18n.language)}
            </dd>
          </div>
        </dl>
        {/* A percent chain gets the rounding note under the prices. */}
        {data.feeModel === 'PERCENT' ? (
          <p className="mt-3 text-[13px] text-muted">{t('podesavanja.percentNote')}</p>
        ) : null}
        <p className="mt-3 text-[13px] text-muted">{t('podesavanja.pricesNote')}</p>
      </section>
    </div>
  );
}

/** Route wrapper: CHAIN_OWNER only — everyone else back to the landing. */
export function ChainSettingsRoute() {
  const context = useOutletContext<VenueShellContext>();
  if (context.me === undefined) return null;
  if (context.me.role !== 'CHAIN_OWNER') return <Navigate to="/venue" replace />;
  return <ChainSettingsSection me={context.me} />;
}
