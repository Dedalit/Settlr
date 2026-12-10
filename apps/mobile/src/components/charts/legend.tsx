import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Text } from '@/components/text';
import { spacing } from '@/theme';

export interface LegendItem {
  key: string;
  color: string;
  label: string;
  /** Right-aligned value, e.g. an amount. */
  value?: string;
  /** Second, quieter value, e.g. a percentage. */
  detail?: string;
  /** What a screen reader says for the row; defaults to the visible texts. */
  accessibilityLabel?: string;
}

/**
 * The key to a chart's colours, always with the names (and values) in text, so nothing is told
 * by colour alone. `inline` lays the items out in a wrapping row (series names); otherwise one
 * row per item with its value (a small table).
 */
export function ChartLegend({ items, inline }: { items: readonly LegendItem[]; inline?: boolean }) {
  // Next to a chart while it fits; under it at large text sizes.
  const { fontScale } = useWindowDimensions();
  if (inline) {
    return (
      <View style={styles.inline}>
        {items.map((item) => (
          <View key={item.key} style={styles.inlineItem} accessible accessibilityLabel={item.accessibilityLabel ?? item.label}>
            <Swatch color={item.color} />
            <Text variant="footnote" tone="secondary">
              {item.label}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={[styles.table, { flexBasis: 200 * Math.max(1, fontScale) }]}>
      {items.map((item) => (
        <View
          key={item.key}
          style={styles.row}
          accessible
          accessibilityLabel={item.accessibilityLabel ?? [item.label, item.value, item.detail].filter(Boolean).join(', ')}
        >
          <Swatch color={item.color} />
          {/* Label and values wrap onto separate lines at large text sizes. */}
          <View style={styles.rowTexts}>
            <Text variant="subheadline" style={styles.label}>
              {item.label}
            </Text>
            <View style={styles.values}>
              {item.value ? (
                <Text variant="subheadline" style={styles.number}>
                  {item.value}
                </Text>
              ) : null}
              {item.detail ? (
                <Text variant="subheadline" tone="secondary" style={[styles.number, styles.detail]}>
                  {item.detail}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

function Swatch({ color }: { color: string }) {
  return <View style={[styles.swatch, { backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs },
  inlineItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  table: { gap: spacing.sm, flexGrow: 1, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  rowTexts: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm },
  label: { flexGrow: 1, flexShrink: 1, flexBasis: 100 },
  values: { flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1, columnGap: spacing.sm, marginLeft: 'auto' },
  number: { fontVariant: ['tabular-nums'], textAlign: 'right' },
  detail: { minWidth: 36 },
  swatch: { width: 10, height: 10, borderRadius: 3, marginTop: 5 },
});
