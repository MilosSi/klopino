import { Eye, EyeSlash, type IconProps } from 'phosphor-react-native';
import { useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';
import { MonoLabel } from './mono-label';
import { useThemeColors } from './theme-colors';

interface FieldProps extends TextInputProps {
  label: string;
  /** A Phosphor icon shown at the left (mail / lock / user / phone). */
  icon?: ComponentType<IconProps>;
  secure?: boolean;
}

/**
 * Labeled input to spec: 54px, 13px radius, left icon, mono uppercase label,
 * focus highlights the border + icon in primary; `secure` adds an eye toggle
 * (replaces a confirm field).
 */
export function Field({ label, icon: Icon, secure, ...props }: FieldProps) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);

  return (
    <View className="gap-1.5">
      <MonoLabel>{label}</MonoLabel>
      <View
        className={`h-[54px] flex-row items-center gap-3 rounded-[13px] bg-surface px-[15px] ${
          focused ? 'border-[1.5px] border-primary-strong' : 'border border-border'
        }`}
      >
        {Icon ? <Icon size={19} color={focused ? c.primary : c.muted} weight="regular" /> : null}
        <TextInput
          className="flex-1 font-sans text-base text-ink"
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry={secure && !visible}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...props}
        />
        {secure ? (
          <Pressable
            onPress={() => setVisible((v) => !v)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t(visible ? 'auth.hidePassword' : 'auth.showPassword')}
          >
            {visible ? (
              <EyeSlash size={20} color={c.muted} weight="regular" />
            ) : (
              <Eye size={20} color={c.muted} weight="regular" />
            )}
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
