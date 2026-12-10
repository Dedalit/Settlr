import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { spacing } from '@/theme';

export interface ChartCardProps {
  title: string;
  /** One sentence that says what the chart shows. Visible, and read first by screen readers. */
  summary: string;
  /**
   * The chart's data in words for screen readers ("Monday €80.33, Tuesday nothing, …"). The
   * drawing itself is hidden from them.
   */
  description: string;
  /** The chart. Leave out to show only the summary (e.g. nothing to draw yet). */
  children?: ReactNode;
  /** Legend or table under the chart (visible text, read normally). */
  footer?: ReactNode;
  testID?: string;
}

/** A card with a chart, its title and a text summary. */
export function ChartCard({ title, summary, description, children, footer, testID }: ChartCardProps) {
  return (
    <Card testID={testID}>
      <View style={styles.header}>
        <Text variant="headline" accessibilityRole="header">
          {title}
        </Text>
        <Text variant="subheadline" tone="secondary" testID={testID ? `${testID}-summary` : undefined}>
          {summary}
        </Text>
      </View>
      {children ? (
        <View accessible accessibilityRole="image" accessibilityLabel={`Chart. ${description}`}>
          {children}
        </View>
      ) : null}
      {footer}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs },
});
