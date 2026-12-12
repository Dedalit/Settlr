import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, type MaterialSymbolName, type SFSymbolName } from '@/components/icon';
import { Text } from '@/components/text';
import { radii, spacing, useTheme } from '@/theme';

export interface NoticeBoxProps {
  /** 'warning' stands out (amber). */
  tone: 'info' | 'warning';
  icon: { ios: SFSymbolName; android: MaterialSymbolName };
  title?: string;
  lines: readonly string[];
  /** Below the text, e.g. a button. */
  children?: ReactNode;
  testID?: string;
}

/** A short message in a coloured box. Read as one element by screen readers. */
export function NoticeBox({ tone, icon, title, lines, children, testID }: NoticeBoxProps) {
  const { colors } = useTheme();
  const warning = tone === 'warning';
  const color = warning ? colors.onWarningFill : colors.text;
  return (
    <View style={[styles.box, { backgroundColor: warning ? colors.warningFill : colors.card }]}>
      <View
        style={styles.row}
        accessible
        accessibilityRole={warning ? 'alert' : undefined}
        accessibilityLabel={[title ? `${title}.` : null, ...lines].filter(Boolean).join(' ')}
        testID={testID}
      >
        <Icon ios={icon.ios} android={icon.android} size={20} color={warning ? colors.onWarningFill : colors.tint} />
        <View style={styles.texts}>
          {title ? (
            <Text variant="headline" style={{ color }}>
              {title}
            </Text>
          ) : null}
          {lines.map((line) => (
            <Text key={line} variant="subheadline" style={{ color }}>
              {line}
            </Text>
          ))}
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: spacing.md, borderRadius: radii.field, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  texts: { flex: 1, gap: spacing.xs },
});
