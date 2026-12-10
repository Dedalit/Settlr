import { useState } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { BarChart as GiftedBarChart, type barDataItem } from 'react-native-gifted-charts';

import { Text } from '@/components/text';
import { useMoney } from '@/features/money';
import { typography } from '@/theme';

import { barRadius, useChartColors } from './chart-colors';
import { formatAxisEuros, niceAxis } from './scale';

export interface BarGroup {
  key: string;
  /** Axis label ("Wed", "Dec"), and a one-letter one for narrow slots ("W"). */
  label: string;
  narrowLabel?: string;
  /** Whole euros per series, in the order of `seriesColors`. */
  values: readonly number[];
  /** Draws the label in bold (e.g. today). */
  emphasized?: boolean;
}

export interface BarChartProps {
  groups: readonly BarGroup[];
  /** One colour per series. */
  seriesColors: readonly string[];
  /** Height of the plot area (without the labels). */
  height?: number;
}

/** Most horizontal sections (grid lines) on the value axis. */
const MAX_SECTIONS = 5;
/** Axis labels grow with the text size, but only so far: the plot has to stay readable. */
const MAX_LABEL_SCALE = 1.5;

/**
 * Bars per category on a value axis in euros, single or grouped (one bar per series). Purely
 * visual: wrap it in a ChartCard, which gives screen readers the same data as text.
 */
export function BarChart({ groups, seriesColors, height = 160 }: BarChartProps) {
  const colors = useChartColors();
  const { locale } = useMoney();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);

  const labelScale = Math.min(fontScale, MAX_LABEL_SCALE);
  const fontSize = Math.round(typography.caption.fontSize! * labelScale);
  const series = Math.max(1, seriesColors.length);
  const max = Math.max(0, ...groups.flatMap((group) => group.values));
  const axis = niceAxis(max, MAX_SECTIONS);
  const yLabelWidth = Math.ceil(
    Math.max(...[0, axis.step, axis.max].map((value) => formatAxisEuros(value, locale).length)) * fontSize * 0.62 + 8,
  );

  // Each group gets an equal slot; the bars sit in the middle of it.
  const plotWidth = Math.max(0, width - yLabelWidth);
  const slot = groups.length > 0 ? plotWidth / groups.length : 0;
  const innerGap = series > 1 ? 2 : 0;
  const maxBar = series > 1 ? 14 : 28;
  const barWidth = Math.max(2, Math.min(maxBar, (slot * 0.62 - innerGap * (series - 1)) / series));
  const groupWidth = barWidth * series + innerGap * (series - 1);
  const groupGap = Math.max(0, slot - groupWidth);
  const narrow = slot < fontSize * 3.2;

  const data: barDataItem[] = groups.flatMap((group) =>
    group.values.map((value, index) => ({
      value: Math.max(0, value),
      frontColor: seriesColors[index] ?? colors.primary,
      spacing: index === group.values.length - 1 ? groupGap : innerGap,
    })),
  );

  return (
    <View
      onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {width > 0 ? (
        <>
          <GiftedBarChart
            data={data}
            width={plotWidth}
            height={height}
            barWidth={barWidth}
            initialSpacing={groupGap / 2}
            endSpacing={0}
            maxValue={axis.max}
            stepValue={axis.step}
            noOfSections={axis.sections}
            disableScroll
            disablePress
            barBorderTopLeftRadius={barRadius}
            barBorderTopRightRadius={barRadius}
            yAxisThickness={0}
            yAxisLabelWidth={yLabelWidth}
            yAxisTextStyle={{ color: colors.axisText, fontSize }}
            formatYLabel={(label: string) => formatAxisEuros(Number(label), locale)}
            allowFontScaling={false}
            xAxisThickness={StyleSheet.hairlineWidth * 2}
            xAxisColor={colors.grid}
            rulesColor={colors.grid}
            rulesThickness={StyleSheet.hairlineWidth * 2}
            rulesType={Platform.OS === 'ios' ? 'solid' : 'dashed'}
            dashWidth={4}
            dashGap={4}
            xAxisLabelsHeight={0}
            labelsExtraHeight={0}
          />
          {/* Labels under the bars, one per slot (drawn here so they follow the text size). */}
          <View style={[styles.labels, { marginLeft: yLabelWidth }]}>
            {groups.map((group) => (
              <Text
                key={group.key}
                allowFontScaling={false}
                numberOfLines={1}
                style={[
                  styles.label,
                  {
                    width: slot,
                    fontSize,
                    lineHeight: Math.round(fontSize * 1.3),
                    color: group.emphasized ? colors.emphasisText : colors.axisText,
                    fontWeight: group.emphasized ? '700' : '400',
                  },
                ]}
              >
                {narrow && group.narrowLabel ? group.narrowLabel : group.label}
              </Text>
            ))}
          </View>
        </>
      ) : (
        <View style={{ height: height + 40 }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  labels: { flexDirection: 'row', marginTop: 4 },
  label: { textAlign: 'center' },
});
