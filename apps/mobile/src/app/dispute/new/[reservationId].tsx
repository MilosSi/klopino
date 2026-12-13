import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, X } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useErrorText } from '../../../lib/error-text';
import { useOpenDispute, type PickedPhoto } from '../../../lib/disputes';
import { formatDate } from '../../../lib/format';
import { pickPhoto } from '../../../lib/photo';
import { useMyReservations } from '../../../lib/reservations';
import { Button } from '../../../ui/button';
import { ScreenHeader } from '../../../ui/screen-header';
import { useThemeColors } from '../../../ui/theme-colors';

function SectionLabel({ label, badge }: { label: string; badge: 'required' | 'optional' }) {
  const { t } = useTranslation();
  return (
    <View className="mb-[9px] flex-row items-center justify-between">
      <Text className="font-mono text-[11px] uppercase tracking-[0.09em] text-muted">{label}</Text>
      {badge === 'required' ? (
        <View className="rounded-full bg-danger-soft px-[9px] py-[3px]">
          <Text className="font-sans-semibold text-[11px] text-danger-ink">
            {t('dispute.required')}
          </Text>
        </View>
      ) : (
        <View className="rounded-full border border-border bg-surface-2 px-[9px] py-[3px]">
          <Text className="font-sans-semibold text-[11px] text-muted">{t('dispute.optional')}</Text>
        </View>
      )}
    </View>
  );
}

/** Empty state: dashed drop-zone; picked: 130px preview + remove + filename. */
function PhotoField({
  photo,
  addLabel,
  height,
  onPick,
  onClear,
}: {
  photo: PickedPhoto | null;
  addLabel: string;
  height: number;
  onPick: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  if (!photo) {
    return (
      <Pressable
        onPress={onPick}
        accessibilityRole="button"
        accessibilityLabel={addLabel}
        className="items-center justify-center gap-2 rounded-[15px] border-[1.5px] border-dashed border-border-strong bg-surface-2"
        style={{ height }}
      >
        <Camera size={26} color={c.muted} weight="regular" />
        <Text className="font-sans-semibold text-[13.5px] text-muted">{addLabel}</Text>
      </Pressable>
    );
  }
  return (
    <View className="overflow-hidden rounded-[15px] border border-border" style={{ height: 130 }}>
      <Image
        source={{ uri: photo.uri }}
        style={{ width: '100%', height: '100%' }}
        contentFit="cover"
      />
      <Pressable
        onPress={onClear}
        accessibilityRole="button"
        accessibilityLabel={t('dispute.removePhoto')}
        className="absolute right-[9px] top-[9px] h-8 w-8 items-center justify-center rounded-full bg-[#120d09]/70"
      >
        <X size={16} color="#ffffff" weight="bold" />
      </Pressable>
      <View className="absolute bottom-0 left-0 right-0 bg-[#120d09]/55 px-3 py-[6px]">
        <Text className="font-mono text-xs text-[#fbf6ee]" numberOfLines={1}>
          {photo.fileName}
        </Text>
      </View>
    </View>
  );
}

/**
 * Dispute report form (S7a): the receipt photo is the
 * mandatory evidence, the bag photo optional, the description free text.
 * Photos go straight to storage via the presigned POST; open() verifies them.
 */
export default function DisputeNewScreen() {
  const { t, i18n } = useTranslation();
  const c = useThemeColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const errorText = useErrorText();
  const { reservationId } = useLocalSearchParams<{ reservationId: string }>();

  const reservations = useMyReservations();
  const reservation = reservations.data?.find((row) => row.id === reservationId);

  const openDispute = useOpenDispute();
  const [receipt, setReceipt] = useState<PickedPhoto | null>(null);
  const [bag, setBag] = useState<PickedPhoto | null>(null);
  const [description, setDescription] = useState('');
  const [failure, setFailure] = useState<unknown>(null);

  if (reservations.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  if (!reservation) {
    return (
      <View className="flex-1 items-center justify-center gap-6 bg-bg px-8">
        <Text className="text-center font-sans text-[15px] text-muted">
          {t('reservations.error')}
        </Text>
        <Button label={t('common.back')} variant="outline" onPress={() => router.back()} />
      </View>
    );
  }

  const onSubmit = () => {
    if (!receipt) return;
    setFailure(null);
    openDispute.mutate(
      {
        reservationId: reservation.id,
        receipt,
        bag,
        ...(description.trim() ? { description: description.trim() } : {}),
      },
      {
        onSuccess: (dispute) =>
          router.replace({ pathname: '/dispute/[disputeId]', params: { disputeId: dispute.id } }),
        onError: (error) => setFailure(error),
      },
    );
  };

  return (
    <View className="flex-1 bg-bg">
      <ScreenHeader title={t('dispute.title')} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 4,
          paddingBottom: insets.bottom + 24,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Reservation chip: code + venue + date. */}
        <View className="flex-row items-center gap-[11px] rounded-[14px] border border-border bg-surface-2 px-[15px] py-[13px]">
          <Text className="font-mono-bold text-base text-ink">#{reservation.code}</Text>
          <View className="h-1 w-1 rounded-full bg-muted" />
          <Text className="flex-1 font-sans text-sm text-muted" numberOfLines={1}>
            {reservation.venue.name} · {formatDate(reservation.windowStartUtc, i18n.language)}
          </Text>
        </View>

        {/* WHY the buyer is here: the venue marked a no-show and that carries a
            strike — without this line the stakes are unclear. */}
        <View className="mt-3 rounded-[14px] border border-border bg-warning-soft px-4 py-3">
          <Text className="font-sans text-sm leading-[1.55] text-warning-ink">
            {t('dispute.whyBanner')}
          </Text>
        </View>

        <Text className="mb-5 mt-4 font-sans text-[14.5px] leading-[1.55] text-muted">
          {t('dispute.intro')}
        </Text>

        <SectionLabel label={t('dispute.receiptPhoto')} badge="required" />
        <PhotoField
          photo={receipt}
          addLabel={t('dispute.addReceipt')}
          height={130}
          onPick={() => {
            void pickPhoto(`racun_${reservation.code}`).then(
              (picked) => picked && setReceipt(picked),
            );
          }}
          onClear={() => setReceipt(null)}
        />

        <View className="mt-5">
          <SectionLabel label={t('dispute.bagPhoto')} badge="optional" />
        </View>
        <PhotoField
          photo={bag}
          addLabel={t('dispute.addBag')}
          height={96}
          onPick={() => {
            void pickPhoto(`kesa_${reservation.code}`).then((picked) => picked && setBag(picked));
          }}
          onClear={() => setBag(null)}
        />

        <Text className="mb-[9px] mt-5 font-mono text-[11px] uppercase tracking-[0.09em] text-muted">
          {t('dispute.whatHappened')}
        </Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={1000}
          placeholder={t('dispute.whatHappenedPlaceholder')}
          placeholderTextColor={c.muted}
          className="min-h-[92px] rounded-[14px] border border-border bg-surface px-3.5 py-[13px] font-sans text-[15px] leading-[1.55] text-ink"
          style={{ textAlignVertical: 'top' }}
        />

        {failure ? (
          <Text className="mt-4 text-center font-sans-medium text-[13px] text-danger-ink">
            {errorText(failure)}
          </Text>
        ) : null}

        <View className="mt-5">
          <Button
            label={t('dispute.submit')}
            onPress={onSubmit}
            disabled={!receipt}
            loading={openDispute.isPending}
          />
        </View>
        <Text className="mt-2.5 text-center font-sans text-[13px] text-muted">
          {t('dispute.sla')}
        </Text>
      </ScrollView>
    </View>
  );
}
