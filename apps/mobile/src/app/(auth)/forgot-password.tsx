import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Envelope } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useForgotPassword } from '../../lib/auth';
import { useSendCooldown } from '../../lib/send-cooldown';
import { AuthHero } from '../../ui/auth-hero';
import { Button } from '../../ui/button';
import { Card } from '../../ui/card';
import { Field } from '../../ui/field';

export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const forgot = useForgotPassword();
  const [email, setEmail] = useState('');
  const cooldown = useSendCooldown('so.forgotSentAt', 60_000);

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="flex-grow">
          <AuthHero height={236} back title={t('forgot.title')} />

          <View className="flex-1 px-[26px] pb-6 pt-2.5">
            <Text className="mt-1.5 font-sans text-[15px] leading-[1.55] text-muted">
              {t('forgot.note')}
            </Text>

            {forgot.isSuccess ? (
              <Card flat className="mt-4 p-4">
                <Text className="font-sans text-[15px] leading-[1.5] text-ink">
                  {t('forgot.sent')}
                </Text>
              </Card>
            ) : (
              <>
                <View className="mt-4">
                  <Field
                    label={t('auth.email')}
                    icon={Envelope}
                    value={email}
                    onChangeText={setEmail}
                    placeholder={t('auth.emailPlaceholder')}
                    keyboardType="email-address"
                    textContentType="emailAddress"
                  />
                </View>
                <View className="mt-[22px]">
                  <Button
                    label={
                      cooldown.remaining > 0
                        ? t('forgot.cooldown', { s: cooldown.remaining })
                        : t('forgot.submit')
                    }
                    loading={forgot.isPending}
                    disabled={cooldown.remaining > 0}
                    onPress={() => forgot.mutate({ email }, { onSettled: cooldown.start })}
                  />
                </View>
              </>
            )}

            <View className="flex-1" />
            <Text className="mt-5 text-center font-sans text-[14.5px] text-muted">
              {t('forgot.remembered')}{' '}
              <Link href="/login" asChild>
                <Text className="font-sans-bold text-primary-text">{t('auth.backToLogin')}</Text>
              </Link>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
