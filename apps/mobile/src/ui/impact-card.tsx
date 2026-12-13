import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Text, View } from 'react-native';
import { pluralCategory } from '../lib/format';

const klopinoMark = require('../../assets/images/klopino-znak-transparent.png') as number;

/**
 * The shareable impact card (growth loop): a branded, self-contained visual —
 * captured to an image and pushed into the OS share sheet. Colors are fixed
 * (not theme tokens): the exported image must look identical in light/dark.
 */
export const ImpactCard = forwardRef<
  View,
  { name: string; meals: number; kg: number; co2: number }
>(function ImpactCard({ name, meals, kg, co2 }, ref) {
  const { t, i18n } = useTranslation();
  const mealsKey = `share.meals.${pluralCategory(i18n.language, meals)}`;
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{ width: 320, backgroundColor: '#b34d28', borderRadius: 24, padding: 26 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View
          style={{
            height: 40,
            width: 40,
            borderRadius: 20,
            backgroundColor: '#fbf6ee',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Image source={klopinoMark} style={{ width: 26, height: 26 }} />
        </View>
        <Text style={{ color: '#fbf6ee', fontFamily: 'Bitter_700Bold', fontSize: 20 }}>
          Klopino
        </Text>
      </View>

      <Text
        style={{
          color: '#fbf6ee',
          fontFamily: 'Bitter_700Bold',
          fontSize: 64,
          lineHeight: 68,
          marginTop: 26,
        }}
      >
        {meals}
      </Text>
      <Text
        style={{
          color: '#fbf6ee',
          fontFamily: 'Commissioner_600SemiBold',
          fontSize: 19,
          marginTop: 2,
        }}
      >
        {t(mealsKey, { count: meals })}
      </Text>

      <View
        style={{
          marginTop: 18,
          borderTopWidth: 1,
          borderTopColor: 'rgba(251, 246, 238, 0.35)',
          paddingTop: 14,
        }}
      >
        <Text style={{ color: '#f6dfd2', fontFamily: 'Commissioner_500Medium', fontSize: 15 }}>
          {t('share.impactLine', { kg, co2 })}
        </Text>
        <Text
          style={{
            color: '#f6dfd2',
            fontFamily: 'Commissioner_400Regular',
            fontSize: 13,
            marginTop: 10,
          }}
        >
          {t('share.tagline', { name })}
        </Text>
      </View>
    </View>
  );
});
