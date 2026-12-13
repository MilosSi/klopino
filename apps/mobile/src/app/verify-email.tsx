import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { useMe, useResendVerification, useVerifyEmail } from '../lib/auth';
import { Button } from '../ui/button';
import { Screen } from '../ui/screen';

export default function VerifyEmailScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const me = useMe();
  const verify = useVerifyEmail();
  const resend = useResendVerification();

  // Redeem a token arriving via deep link (klopino://verify-email?token=…).
  useEffect(() => {
    if (token) {
      verify.mutate({ token }, { onSuccess: () => void me.refetch() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const done = verify.isSuccess || me.data?.emailVerified === true;
  const email = me.data?.email;

  return (
    <Screen>
      <Stack.Screen
        options={{ headerShown: true, title: t('verify.title'), headerBackTitle: t('common.back') }}
      />
      <View className="flex-1 justify-center gap-6">
        {done ? (
          <>
            <Text className="font-display-bold text-3xl text-ink">{t('verify.done')}</Text>
            <Button label={t('common.back')} onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text className="font-display-bold text-3xl text-ink">{t('verify.title')}</Text>
            <Text className="font-sans text-base text-muted">{t('verify.note')}</Text>
            {resend.isSuccess ? (
              <Text className="font-sans-medium text-sm text-success-ink">
                {t('verify.resent')}
              </Text>
            ) : null}
            <Button
              label={t('verify.resend')}
              variant="outline"
              loading={resend.isPending}
              disabled={!email}
              onPress={() => {
                if (email) resend.mutate({ email });
              }}
            />
          </>
        )}
      </View>
    </Screen>
  );
}
