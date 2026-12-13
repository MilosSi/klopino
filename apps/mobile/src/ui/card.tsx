import type { ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cardShadow } from './shadows';

interface CardProps extends ViewProps {
  children: ReactNode;
  /** Drop the soft shadow (e.g. nested/inset cards). */
  flat?: boolean;
}

/** Solid surface + 1px hairline + soft warm shadow (no glass or gradients). */
export function Card({ children, className, flat, style, ...props }: CardProps) {
  return (
    <View
      className={`rounded-[18px] border border-border bg-surface ${className ?? ''}`}
      style={flat ? style : [cardShadow, style]}
      {...props}
    >
      {children}
    </View>
  );
}
