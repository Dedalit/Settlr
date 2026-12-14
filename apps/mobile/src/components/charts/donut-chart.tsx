import { StyleSheet, View } from 'react-native';
import { PieChart } from 'react-native-gifted-charts';

import { Text } from '@/components/text';

import { useChartColors } from './chart-colors';

export interface DonutSlice {
  key: string;
  /** Any unit; only the proportions matter. */
  value: number;
  color: string;
}

export interface DonutChartProps {
  slices: readonly DonutSlice[];
  /** Outer diameter. */
  size?: number;
  /** Short text in the hole, e.g. the total. */
  centerLabel?: string;
  centerCaption?: string;
}

/** A donut of proportions. Purely visual: pair it with a ChartLegend that lists the values. */
export function DonutChart({ slices, size = 148, centerLabel, centerCaption }: DonutChartProps) {
  const colors = useChartColors();
  const radius = size / 2;
  const innerRadius = radius * 0.62;
  const data = slices.filter((slice) => slice.value > 0).map((slice) => ({ value: slice.value, color: slice.color }));
  if (data.length === 0) return null;
  return (
    <View
      style={{ width: size, height: size }}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <PieChart
        data={data}
        donut
        radius={radius}
        innerRadius={innerRadius}
        innerCircleColor={colors.surface}
        // A thin gap between slices in the card's colour.
        strokeWidth={data.length > 1 ? 2 : 0}
        strokeColor={colors.surface}
        centerLabelComponent={() =>
          centerLabel ? (
            <View style={[styles.center, { width: innerRadius * 1.7 }]}>
              <Text
                variant="headline"
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                style={styles.centerText}
              >
                {centerLabel}
              </Text>
              {centerCaption ? (
                <Text variant="caption" tone="secondary" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {centerCaption}
                </Text>
              ) : null}
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  centerText: { fontVariant: ['tabular-nums'], textAlign: 'center' },
});
