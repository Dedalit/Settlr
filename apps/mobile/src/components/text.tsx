import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

import { type TextVariant, typography, useTheme } from '@/theme';

export type TextTone = 'primary' | 'secondary' | 'tertiary' | 'tint' | 'danger' | 'positive' | 'negative' | 'onButton';

export interface TextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  align?: 'left' | 'center' | 'right';
}

/** Text in the app's type scale. Scales with the user's text size; never set a fixed height. */
export function Text({ variant = 'body', tone = 'primary', align, style, ...rest }: TextProps) {
  const { colors } = useTheme();
  const color = {
    primary: colors.text,
    secondary: colors.secondaryText,
    tertiary: colors.tertiaryText,
    tint: colors.tint,
    danger: colors.danger,
    positive: colors.positive,
    negative: colors.negative,
    onButton: colors.onButtonFill,
  }[tone];
  return <RNText style={[typography[variant], { color, textAlign: align }, style]} {...rest} />;
}
