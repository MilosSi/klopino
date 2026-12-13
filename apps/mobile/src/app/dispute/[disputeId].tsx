import type { BuyerDisputeResponse } from '@so/contracts';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check } from 'phosphor-react-native';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { disputeDisplayCode, disputeStep, isDisputeResolved } from '../../lib/dispute-view';
import { useMyDisputes } from '../../lib/disputes';
import { formatDate, formatTime } from '../../lib/format';
import { Button } from '../../ui/button';
import { ScreenHeader } from '../../ui/screen-header';
import { StatusPill } from '../../ui/status-pill';
import { useThemeColors } from '../../ui/theme-colors';

const STEP_MIN_CONNECTOR = 34;

/** One timeline entry: done (filled check) / active (ringed dot) / pending. */
function TimelineStep({
  state,
  last,
  title,
  subtitle,
}: {
  state: 'done' | 'active' | 'pending';
  last?: boolean;
  title: string;
  subtitle: string;
}) {
  return (
    <View className="flex-row gap-3.5">
      <View className="flex-none items-center pt-0.5">
        {state === 'done' ? (
          <View className="h-[26px] w-[26px] items-center justify-center rounded-full bg-success">
            <Check size={15} color="#ffffff" weight="bold" />
          </View>
        ) : state === 'active' ? (
          <View className="h-[26px] w-[26px] items-center justify-center rounded-full border-2 border-warning bg-warning-soft">
            <View className="h-2 w-2 rounded-full bg-warning" />
          </View>
        ) : (
          <View className="h-[26px] w-[26px] rounded-full border-2 border-border bg-surface-2" />
        )}
        {!last ? (
          <View
            className={`w-[2px] flex-1 ${state === 'done' ? 'bg-success' : 'bg-border'}`}
            style={{ minHeight: STEP_MIN_CONNECTOR }}
          />
        ) : null}
      </View>
      <View className={`flex-1 ${last ? '' : 'pb-[22px]'}`}>
        <Text
          className={`font-sans-semibold text-[15px] ${state === 'pending' ? 'text-muted' : 'text-ink'}`}
        >
          {title}
        </Text>
        <Text className="mt-0.5 font-sans text-[13px] text-muted">{subtitle}</Text>
      </View>
    </View>
  );
}

function resolvedTone(dispute: BuyerDisputeResponse): 'success' | 'neutral' {
  return dispute.status === 'RESOLVED_VENUE' ? 'neutral' : 'success';
}

/** Dispute status: reference card, 3-step timeline, SLA, attachments. */
export default function DisputeStatusScreen() {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { disputeId } = useLocalSearchParams<{ disputeId: string }>();

  const disputes = useMyDisputes();
  const dispute = disputes.data?.find((row) => row.id === disputeId);

  if (disputes.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  if (!dispute) {
    return (
      <View className="flex-1 items-center justify-center gap-6 bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-muted">{t('dispute.missing')}</Text>
        <Button label={t('common.back')} variant="outline" onPress={() => router.back()} />
      </View>
    );
  }

  const resolved = isDisputeResolved(dispute.status);
  const step = disputeStep(dispute.status);
  const openedLine = t('dispute.openedAt', {
    date: formatDate(dispute.openedAt, i18n.language),
    time: formatTime(dispute.openedAt, i18n.language),
  });

  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title={t('dispute.statusTitle')} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 4,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {/* Reference card: #SP-…, status pill, context line. */}
        <View className="rounded-[18px] border border-border bg-surface p-[18px]">
          <View className="flex-row items-center justify-between">
            <Text className="font-mono-bold text-base text-ink">
              #{disputeDisplayCode(dispute.id)}
            </Text>
            <StatusPill
              tone={resolved ? resolvedTone(dispute) : 'honey'}
              label={resolved ? t('dispute.resolvedPill') : t('dispute.inReviewPill')}
            />
          </View>
          <Text className="mt-2 font-sans text-[13.5px] text-muted">
            {dispute.venueName} · {t('dispute.reservationRef', { code: dispute.reservationCode })} ·{' '}
            {openedLine}
          </Text>
        </View>

        {/* Timeline. */}
        <View className="mt-4 rounded-[18px] border border-border bg-surface px-[18px] py-5">
          <TimelineStep
            state="done"
            title={t('dispute.stepReceived')}
            subtitle={`${openedLine} · ${t('dispute.stepReceivedNote')}`}
          />
          <TimelineStep
            state={step > 1 ? 'done' : 'active'}
            title={t('dispute.stepInReview')}
            subtitle={t('dispute.stepInReviewNote')}
          />
          <TimelineStep
            last
            state={resolved ? 'done' : 'pending'}
            title={t('dispute.stepResolved')}
            subtitle={
              resolved
                ? dispute.status === 'RESOLVED_VENUE'
                  ? t('dispute.resolvedAgainst')
                  : t('dispute.resolvedFavor')
                : t('dispute.stepResolvedNote')
            }
          />
        </View>

        {/* SLA / outcome info. */}
        <View className="mt-4 rounded-[16px] border border-border bg-surface-2 px-4 py-[15px]">
          <Text className="font-sans text-sm leading-[1.55] text-ink">{t('dispute.slaInfo')}</Text>
        </View>

        {/* The buyer's own report text, echoed back. */}
        {dispute.description ? (
          <>
            <Text className="mb-2.5 mt-5 px-0.5 font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
              {t('dispute.whatHappened')}
            </Text>
            <View className="rounded-[16px] border border-border bg-surface px-4 py-[15px]">
              <Text className="font-sans text-[15px] leading-[1.55] text-ink">
                {dispute.description}
              </Text>
            </View>
          </>
        ) : null}

        {/* Attachments. */}
        <Text className="mb-2.5 mt-5 px-0.5 font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
          {t('dispute.attached')}
        </Text>
        <View className="flex-row gap-2.5">
          {dispute.receiptPhotoUrl ? (
            <Image
              source={{ uri: dispute.receiptPhotoUrl }}
              style={{
                width: 64,
                height: 64,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: c.border,
              }}
              contentFit="cover"
            />
          ) : (
            <View className="h-16 w-16 items-center justify-center rounded-[12px] border border-dashed border-border-strong bg-surface-2">
              <Text className="font-sans text-[11px] text-muted">{t('dispute.receiptShort')}</Text>
            </View>
          )}
          {dispute.bagPhotoUrl ? (
            <Image
              source={{ uri: dispute.bagPhotoUrl }}
              style={{
                width: 64,
                height: 64,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: c.border,
              }}
              contentFit="cover"
            />
          ) : (
            <View className="h-16 w-16 items-center justify-center rounded-[12px] border border-dashed border-border-strong bg-surface-2">
              <Text className="font-sans text-[11px] text-muted">{t('dispute.bagShort')}</Text>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
