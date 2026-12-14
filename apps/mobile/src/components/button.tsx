import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { radii, sizes, spacing, useTheme } from '@/theme';

import { Text } from './text';

export type ButtonVariant = 'filled' | 'tinted' | 'plain' | 'destructive';

export interface ButtonProps {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container width (form buttons). */
  block?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

export function Button({
  title,
  onPress,
  variant = 'filled',
  loading = false,
  disabled = false,
  block = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const inactive = disabled || loading;

  const background = {
    filled: colors.buttonFill,
    tinted: colors.tintedFill,
    plain: 'transparent',
    destructive: Platform.OS === 'ios' ? colors.fill : 'transparent',
  }[variant];
  const textTone = variant === 'filled' ? 'onButton' : variant === 'destructive' ? 'danger' : 'tint';
  const spinnerColor = variant === 'filled' ? colors.onButtonFill : colors.tint;

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      android_ripple={variant === 'plain' ? undefined : { color: 'rgba(255,255,255,0.2)', foreground: true }}
      style={({ pressed }) => [
        styles.base,
        variant === 'plain' ? styles.plain : null,
        block ? styles.block : null,
        { backgroundColor: background },
        variant === 'destructive' && Platform.OS === 'android' ? { borderWidth: 1, borderColor: colors.separator } : null,
        pressed && Platform.OS === 'ios' ? styles.pressed : null,
        inactive && !loading ? styles.disabled : null,
      ]}
    >
      <View style={styles.inner}>
        {loading ? <ActivityIndicator color={spinnerColor} /> : null}
        <Text variant="headline" tone={textTone} align="center" style={loading ? styles.hiddenText : null}>
          {title}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: sizes.button,
    borderRadius: radii.button,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  plain: { minHeight: sizes.minTouch, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  block: { alignSelf: 'stretch' },
  inner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  hiddenText: { opacity: 0.6 },
});
