import { cssInterop } from 'nativewind';
import { SafeAreaView } from 'react-native-safe-area-context';

// NativeWind only processes `className` on components registered with it — RN
// core components come pre-registered, third-party ones do NOT. Without this,
// a className on SafeAreaView is silently dropped (padding/background vanish).
cssInterop(SafeAreaView, { className: 'style' });
