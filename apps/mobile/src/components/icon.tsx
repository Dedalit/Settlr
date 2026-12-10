import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { useTheme } from '@/theme';

type SymbolNames = Extract<SymbolViewProps['name'], object>;
export type SFSymbolName = NonNullable<SymbolNames['ios']>;
export type MaterialSymbolName = NonNullable<SymbolNames['android']>;

export interface IconProps {
  /** SF Symbol name (iOS). */
  ios: SFSymbolName;
  /** Material Symbol name (Android). */
  android: MaterialSymbolName;
  size?: number;
  color?: ColorValue;
  /** Read by screen readers. Leave out for decorative icons next to text. */
  accessibilityLabel?: string;
}

export function Icon({ ios, android, size = 20, color, accessibilityLabel }: IconProps) {
  const { colors } = useTheme();
  return (
    <SymbolView
      name={{ ios, android }}
      size={size}
      tintColor={color ?? colors.text}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? 'yes' : 'no-hide-descendants'}
    />
  );
}
