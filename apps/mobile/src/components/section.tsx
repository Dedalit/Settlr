import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { radii, sizes, spacing, useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

export interface SectionProps {
  title?: string;
  footer?: string;
  children: ReactNode;
}

/** A grouped list section (iOS inset grouped / Material list card) with separators between rows. */
export function Section({ title, footer, children }: SectionProps) {
  const { colors } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {title ? (
        <Text variant="footnote" tone="secondary" accessibilityRole="header" style={styles.title}>
          {Platform.OS === 'ios' ? title.toUpperCase() : title}
        </Text>
      ) : null}
      <View style={[styles.card, { backgroundColor: colors.card }]}>
        {rows.map((row, index) => (
          <Fragment key={row.key ?? index}>
            {index > 0 ? <View style={[styles.separator, { backgroundColor: colors.separator }]} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? (
        <Text variant="footnote" tone="secondary" style={styles.footer}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Text on the right, e.g. an amount. */
  value?: string;
  valueTone?: 'secondary' | 'positive' | 'negative' | 'tint';
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  /** Shows a disclosure chevron (navigation rows). Defaults to true on iOS when onPress is set. */
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

export function ListRow({
  title,
  subtitle,
  value,
  valueTone = 'secondary',
  leading,
  trailing,
  onPress,
  chevron = Platform.OS === 'ios' && !!onPress,
  destructive,
  disabled,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ListRowProps) {
  const { colors } = useTheme();
  const content = (
    <>
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      {/* Texts and value wrap onto separate lines at large text sizes; the chevron stays put. */}
      <View style={styles.middle}>
        <View style={styles.texts}>
          <Text tone={destructive ? 'danger' : 'primary'}>{title}</Text>
          {subtitle ? (
            <Text variant="subheadline" tone="secondary">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {value ? (
          <Text tone={valueTone} style={styles.value}>
            {value}
          </Text>
        ) : null}
      </View>
      {trailing}
      {chevron ? <Icon ios="chevron.right" android="chevron_right" size={14} color={colors.tertiaryText} /> : null}
    </>
  );

  const label = accessibilityLabel ?? [title, subtitle, value].filter(Boolean).join(', ');
  if (!onPress) {
    return (
      <View style={styles.row} accessible accessibilityLabel={label} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      android_ripple={{ color: colors.fill as string }}
      style={({ pressed }) => [
        styles.row,
        pressed && Platform.OS === 'ios' ? { backgroundColor: colors.fill } : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  title: { paddingHorizontal: spacing.lg },
  footer: { paddingHorizontal: spacing.lg },
  card: { borderRadius: radii.card, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: spacing.lg },
  row: {
    minHeight: sizes.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  leading: { flexShrink: 0 },
  middle: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, rowGap: 2 },
  texts: { flexGrow: 1, flexShrink: 1, flexBasis: 120, gap: 2 },
  value: { flexShrink: 1, marginLeft: 'auto', textAlign: 'right' },
  disabled: { opacity: 0.4 },
});
