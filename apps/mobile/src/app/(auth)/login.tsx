import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Envelope, Lock } from 'phosphor-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useLogin } from '../../lib/auth';
import { useErrorText } from '../../lib/error-text';
import { AuthHero } from '../../ui/auth-hero';
import { Button } from '../../ui/button';
import { Field } from '../../ui/field';

export default function LoginScreen() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  return (
    <View className="flex-1 bg-bg">
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="flex-grow">
          <AuthHero height={264} logo title={t('auth.loginSubtitle')} />

          <View className="flex-1 px-[26px] pb-6 pt-2">
            <View className="gap-4">
              <Field
                testID="login-email"
                label={t('auth.email')}
                icon={Envelope}
                value={email}
                onChangeText={setEmail}
                placeholder={t('auth.emailPlaceholder')}
                keyboardType="email-address"
                textContentType="emailAddress"
              />
              <Field
                testID="login-password"
                label={t('auth.password')}
                icon={Lock}
                value={password}
                onChangeText={setPassword}
                placeholder={t('auth.passwordPlaceholder')}
                textContentType="password"
                secure
              />
            </View>

            <Link href="/forgot-password" asChild>
              <Text className="mt-4 self-end font-sans-semibold text-sm text-primary-text">
                {t('auth.forgotPassword')}
              </Text>
            </Link>

            {login.isError ? (
              <Text role="alert" className="mt-4 font-sans-medium text-sm text-danger-ink">
                {errorText(login.error)}
              </Text>
            ) : null}

            <View className="mt-[22px]">
              <Button
                label={t('auth.login')}
                loading={login.isPending}
                onPress={() => login.mutate({ email, password })}
              />
            </View>

            <View className="flex-1" />
            <Text className="mt-5 text-center font-sans text-[14.5px] text-muted">
              {t('auth.noAccount')}{' '}
              <Link href="/register" asChild>
                <Text className="font-sans-bold text-primary-text">{t('auth.registerLink')}</Text>
              </Link>
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
