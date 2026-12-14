import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { sizes, spacing, useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

export interface CheckRowProps {
  title: string;
  subtitle?: string;
  checked: boolean;
  onToggle: () => void;
  leading?: ReactNode;
  /**
   * Content on the right, outside the tappable checkbox area (e.g. an input for the share), so
   * it stays reachable by screen readers. Hide purely visual content from them and describe it
   * with `accessibilityValue` instead.
   */
  trailing?: ReactNode;
  disabled?: boolean;
  /** Read after the title, e.g. the share. */
  accessibilityValue?: string;
  testID?: string;
}

/** A list row that can be ticked (iOS checkmark circle, Android checkbox). */
export function CheckRow({
  title,
  subtitle,
  checked,
  onToggle,
  leading,
  trailing,
  disabled,
  accessibilityValue,
  testID,
}: CheckRowProps) {
  const { colors } = useTheme();
  const icon = checked
    ? ({ ios: 'checkmark.circle.fill', android: 'check_box' } as const)
    : ({ ios: 'circle', android: 'check_box_outline_blank' } as const);

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onToggle}
        disabled={disabled}
        testID={testID}
        accessibilityRole="checkbox"
        accessibilityLabel={[title, subtitle].filter(Boolean).join(', ')}
        accessibilityValue={accessibilityValue ? { text: accessibilityValue } : undefined}
        accessibilityState={{ checked, disabled: !!disabled }}
        android_ripple={{ color: colors.fill as string }}
        style={({ pressed }) => [
          styles.pressable,
          pressed && Platform.OS === 'ios' ? { backgroundColor: colors.fill } : null,
          disabled ? styles.disabled : null,
        ]}
      >
        <Icon ios={icon.ios} android={icon.android} size={24} color={checked ? colors.tint : colors.tertiaryText} />
        {leading}
        <View style={styles.texts}>
          <Text>{title}</Text>
          {subtitle ? (
            <Text variant="subheadline" tone="secondary">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: sizes.row,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingRight: spacing.lg,
  },
  pressable: {
    flexGrow: 1,
    flexShrink: 1,
    // With large text `trailing` goes below the name, instead of leaving it one letter per line.
    // (A minimum width, because Yoga doesn't use flexBasis here when it decides where to wrap.)
    minWidth: 200,
    minHeight: sizes.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.sm,
  },
  texts: { flex: 1, gap: 2 },
  trailing: { marginLeft: 'auto', paddingVertical: spacing.xs, paddingLeft: spacing.lg },
  disabled: { opacity: 0.4 },
});
