import { StyleSheet, TextInput, View } from 'react-native';

import { radii, spacing, typography, useTheme } from '@/theme';

import { Text } from './text';

export interface NumberFieldProps {
  /** Read by screen readers, e.g. "Marco's share, in euros". */
  accessibilityLabel: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Shown before the number, e.g. "€". */
  prefix?: string;
  /** Shown after the number, e.g. "%". */
  suffix?: string;
  placeholder?: string;
  invalid?: boolean;
  editable?: boolean;
  testID?: string;
}

/** A compact decimal input for amounts and percentages inside list rows. */
export function NumberField({
  accessibilityLabel,
  value,
  onChangeText,
  prefix,
  suffix,
  placeholder,
  invalid,
  editable = true,
  testID,
}: NumberFieldProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.field,
        { backgroundColor: colors.fill, borderColor: invalid ? colors.danger : 'transparent' },
        editable ? null : styles.disabled,
      ]}
    >
      {prefix ? (
        <Text tone="secondary" importantForAccessibility="no" accessibilityElementsHidden>
          {prefix}
        </Text>
      ) : null}
      <TextInput
        testID={testID}
        value={value}
        // Digits and separators only; the parent parses and validates.
        onChangeText={(text) => onChangeText(text.replace(/[^0-9.,]/g, '').slice(0, 14))}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        selectionColor={colors.tint}
        keyboardType="decimal-pad"
        returnKeyType="done"
        editable={editable}
        selectTextOnFocus
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={invalid ? 'Check this value' : undefined}
        style={[styles.input, typography.body, { color: colors.text }]}
      />
      {suffix ? (
        <Text tone="secondary" importantForAccessibility="no" accessibilityElementsHidden>
          {suffix}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radii.field,
    borderWidth: 1,
    paddingHorizontal: spacing.sm + 2,
    minWidth: 112,
    maxWidth: 160,
  },
  input: { flex: 1, paddingVertical: spacing.sm, textAlign: 'right', fontVariant: ['tabular-nums'] },
  disabled: { opacity: 0.5 },
});
