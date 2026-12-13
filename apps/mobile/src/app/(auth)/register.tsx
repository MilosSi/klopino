import { Link, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Check, Envelope, Lock, Phone, User } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRegister } from '../../lib/auth';
import { getOnboardingSeen } from '../../lib/prefs';
import { useErrorText } from '../../lib/error-text';
import { AuthHero } from '../../ui/auth-hero';
import { Button } from '../../ui/button';
import { Field } from '../../ui/field';
import { useThemeColors } from '../../ui/theme-colors';

export default function RegisterScreen() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const errorText = useErrorText();
  const router = useRouter();
  const register = useRegister();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const mismatch = confirmPassword.length > 0 && confirmPassword !== password;

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="flex-grow">
          <AuthHero height={210} back title={t('auth.registerTitle')} />

          <View className="px-[26px] pb-6 pt-1">
            <View className="gap-4 pt-3">
              <Field
                label={t('auth.name')}
                icon={User}
                value={name}
                onChangeText={setName}
                placeholder={t('auth.namePlaceholder')}
                autoCapitalize="words"
                textContentType="name"
              />
              <Field
                label={t('auth.email')}
                icon={Envelope}
                value={email}
                onChangeText={setEmail}
                placeholder={t('auth.emailPlaceholder')}
                keyboardType="email-address"
                textContentType="emailAddress"
              />
              <Field
                label={t('auth.phone')}
                icon={Phone}
                value={phone}
                onChangeText={setPhone}
                placeholder={t('auth.phonePlaceholder')}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
              />
              <Field
                label={t('auth.password')}
                icon={Lock}
                value={password}
                onChangeText={setPassword}
                placeholder={t('auth.passwordPlaceholder')}
                textContentType="newPassword"
                secure
              />
              <View className="gap-1.5">
                <Field
                  label={t('auth.confirmPassword')}
                  icon={Lock}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder={t('auth.confirmPlaceholder')}
                  textContentType="newPassword"
                  secure
                />
                {mismatch ? (
                  <Text role="alert" className="font-sans-medium text-[13px] text-danger-ink">
                    {t('errors.PASSWORD_MISMATCH')}
                  </Text>
                ) : null}
              </View>
            </View>

            <Pressable
              onPress={() => setAccepted((a) => !a)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: accepted }}
              className="mt-[18px] flex-row items-start gap-2.5"
            >
              <View
                className={`h-[22px] w-[22px] items-center justify-center rounded-md ${
                  accepted ? 'bg-primary-strong' : 'border border-border-strong bg-surface'
                }`}
              >
                {accepted ? <Check size={13} color={c.onPrimary} weight="bold" /> : null}
              </View>
              <Text className="flex-1 font-sans text-[13.5px] leading-[1.45] text-muted">
                {t('auth.termsIntro')}
                <Text className="font-sans-semibold text-ink">{t('auth.termsUse')}</Text>
                {t('auth.termsAnd')}
                <Text className="font-sans-semibold text-ink">{t('auth.termsPrivacy')}</Text>
              </Text>
            </Pressable>

            {register.isError ? (
              <Text role="alert" className="mt-4 font-sans-medium text-sm text-danger-ink">
                {errorText(register.error)}
              </Text>
            ) : null}

            <View className="mt-5">
              <Button
                label={t('auth.register')}
                loading={register.isPending}
                disabled={!accepted || mismatch || confirmPassword.length === 0}
                onPress={() =>
                  register.mutate(
                    { name, email, phone, password, confirmPassword },
                    {
                      // Once per device: fresh accounts get the 3-screen intro
                      // (session flip re-roots to the authed stack; the replace
                      // then lands on /onboarding inside it).
                      onSuccess: () => {
                        void getOnboardingSeen().then((seen) => {
                          if (!seen) router.replace('/onboarding');
                        });
                      },
                    },
                  )
                }
              />
            </View>

            <Text className="mt-4 text-center font-sans text-[14.5px] text-muted">
              {t('auth.haveAccount')}{' '}
              <Link href="/login" asChild>
                <Text className="font-sans-bold text-primary-text">{t('auth.loginLink')}</Text>
              </Link>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
