import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { type Cents, formatAmountForInput, parseAmount, useMoney } from '@/features/money';
import { radii, spacing, typography, useTheme } from '@/theme';

import { Text } from './text';

export interface AmountFieldProps {
  label: string;
  /** The amount in cents, or null while empty or invalid. */
  value: Cents | null;
  /** `text` is what is in the field, also when it isn't an amount (then `cents` is null). */
  onChange: (cents: Cents | null, text: string) => void;
  error?: string | null;
  autoFocus?: boolean;
  onSubmitEditing?: () => void;
  testID?: string;
}

/**
 * Euro amount input. Accepts a comma or a dot as the decimal separator whatever the device
 * locale, and reports the value in whole cents.
 */
export function AmountField({ label, value, onChange, error, autoFocus, onSubmitEditing, testID }: AmountFieldProps) {
  const { colors } = useTheme();
  const { format, decimalSeparator } = useMoney();
  const [text, setText] = useState(() => (value === null ? '' : formatAmountForInput(value, decimalSeparator)));

  const parsed = parseAmount(text);
  const invalid = text.trim() !== '' && parsed === null;
  const message = error || (invalid ? `Enter an amount like 12${decimalSeparator}50` : null);

  return (
    <View style={styles.container}>
      <Text variant="subheadline" tone="secondary" importantForAccessibility="no" accessibilityElementsHidden>
        {label}
      </Text>
      <View style={[styles.field, { backgroundColor: colors.fill, borderColor: message ? colors.danger : 'transparent' }]}>
        <Text variant="title" tone="secondary" importantForAccessibility="no" maxFontSizeMultiplier={MAX_SCALE}>
          €
        </Text>
        <TextInput
          testID={testID}
          value={text}
          onChangeText={(next) => {
            const cleaned = next.replace(/[^0-9.,\s]/g, '').slice(0, 16);
            setText(cleaned);
            onChange(parseAmount(cleaned), cleaned);
          }}
          placeholder={`0${decimalSeparator}00`}
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.tint}
          keyboardType="decimal-pad"
          maxFontSizeMultiplier={MAX_SCALE}
          returnKeyType="done"
          autoFocus={autoFocus}
          onSubmitEditing={onSubmitEditing}
          accessibilityLabel={`${label}, in euros`}
          accessibilityValue={{ text: parsed !== null ? format(parsed) : undefined }}
          accessibilityHint={message ?? undefined}
          style={[styles.input, typography.title, { color: colors.text }]}
        />
      </View>
      {message ? (
        <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
    </View>
  );
}

/** Already large text: at the largest sizes an amount wouldn't fit and its last digits would be cut off. */
const MAX_SCALE = 1.8;

const styles = StyleSheet.create({
  container: { gap: spacing.xs + 2 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.field,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    minHeight: 64,
  },
  input: { flex: 1, paddingVertical: spacing.sm, fontVariant: ['tabular-nums'] },
});
