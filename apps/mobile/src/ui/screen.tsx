import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * Safe-area page container on the app background, with the standard side gutter.
 * Rule: NEVER a className on SafeAreaView (css-interop drops class styles on
 * third-party components unreliably) — background and padding live on plain Views.
 */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <View className="flex-1 bg-bg">
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>
        <View className="flex-1 px-6">{children}</View>
      </SafeAreaView>
    </View>
  );
}
