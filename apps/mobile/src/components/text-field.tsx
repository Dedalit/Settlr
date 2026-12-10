import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { radii, sizes, spacing, typography, useTheme } from '@/theme';

import { Text } from './text';

/** What a TextField ref points to (for focus() in return-key flows). */
export type TextInputRef = ComponentRef<typeof TextInput>;

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholderTextColor'> {
  label: string;
  /** Shown under the field in the error colour and read by screen readers. */
  error?: string | null;
  /** Shown under the field when there's no error. */
  hint?: string;
  /** Adds a Show/Hide button to a password field. */
  revealable?: boolean;
  ref?: Ref<TextInputRef>;
}

export function TextField({ label, error, hint, revealable, secureTextEntry, ref, ...input }: TextFieldProps) {
  const { colors } = useTheme();
  const [revealed, setRevealed] = useState(false);
  const message = error || hint;

  return (
    <View style={styles.container}>
      <Text variant="subheadline" tone="secondary" importantForAccessibility="no" accessibilityElementsHidden>
        {label}
      </Text>
      <View
        style={[
          styles.field,
          { backgroundColor: colors.fill, borderColor: error ? colors.danger : 'transparent' },
        ]}
      >
        <TextInput
          ref={ref}
          {...input}
          secureTextEntry={secureTextEntry && !revealed}
          accessibilityLabel={label}
          accessibilityHint={error ? `Error: ${error}` : hint}
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.tint}
          style={[styles.input, typography.body, { color: colors.text }]}
        />
        {revealable && secureTextEntry ? (
          <Pressable
            onPress={() => setRevealed((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            hitSlop={8}
            style={styles.reveal}
          >
            <Text variant="subheadline" tone="tint">
              {revealed ? 'Hide' : 'Show'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {message ? (
        <Text
          variant="footnote"
          tone={error ? 'danger' : 'secondary'}
          accessibilityLiveRegion={error ? 'polite' : 'none'}
        >
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs + 2 },
  field: {
    minHeight: sizes.field,
    borderRadius: radii.field,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  input: { flex: 1, paddingVertical: spacing.sm + 2 },
  reveal: { paddingLeft: spacing.sm, minHeight: sizes.minTouch, justifyContent: 'center' },
});
