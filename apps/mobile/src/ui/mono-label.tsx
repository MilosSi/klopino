import { Text } from 'react-native';

/** Uppercase mono micro-label for sections/fields (Design Tokens: mono, 0.12em). */
export function MonoLabel({ children, className }: { children: string; className?: string }) {
  return (
    <Text
      className={`font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted ${className ?? ''}`}
    >
      {children}
    </Text>
  );
}
