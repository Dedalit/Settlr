import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { BarChart, ChartCard, ChartLegend, DonutChart, useChartColors } from '@/components/charts';
import {
  type CategorySpending,
  type DaySpending,
  type MonthTotals,
  categoriesSummary,
  categoriesTotal,
  monthsDetails,
  monthsSummary,
  percentText,
  weekDetails,
  weekSummary,
  weekTotal,
} from '@/features/dashboard/model';
import { centsToEuros, useMoney } from '@/features/money';
import { spacing } from '@/theme';

/** This week's spending (your share), Monday to Sunday. */
export function WeekChart({ week }: { week: readonly DaySpending[] }) {
  const colors = useChartColors();
  const { format } = useMoney();
  const empty = weekTotal(week) === 0;
  return (
    <ChartCard
      title="This week"
      summary={weekSummary(week, format)}
      description={`Your share of expenses by day. ${weekDetails(week, format)}.`}
      testID="home-chart-week"
    >
      {empty ? null : (
        <BarChart
          seriesColors={[colors.primary]}
          groups={week.map((day) => ({
            key: String(day.weekday),
            label: day.shortLabel,
            narrowLabel: day.shortLabel.charAt(0),
            values: [centsToEuros(day.cents)],
            emphasized: day.isToday,
          }))}
        />
      )}
    </ChartCard>
  );
}

/** This month's spending in your groups by category: a donut with the values listed beside it. */
export function CategoryChart({ categories }: { categories: readonly CategorySpending[] }) {
  const colors = useChartColors();
  const { format } = useMoney();
  const { fontScale } = useWindowDimensions();
  const colorOf = (item: CategorySpending, index: number) =>
    item.key === 'everything-else' ? colors.neutral : (colors.categorical[index % colors.categorical.length] ?? colors.neutral);
  const total = categoriesTotal(categories);
  const description = categories
    .map((item) => `${item.label} ${format(item.cents)}, ${percentText(item.share)}`)
    .join('; ');
  return (
    <ChartCard
      title="This month by category"
      summary={categoriesSummary(categories, format)}
      description={`Spending in your groups by category. ${description}.`}
      testID="home-chart-categories"
    >
      {total === 0 ? null : (
        <View style={styles.categories}>
          <DonutChart
            size={140}
            slices={categories.map((item, index) => ({
              key: item.key,
              value: centsToEuros(item.cents),
              color: colorOf(item, index),
            }))}
            centerLabel={format(total)}
            // The caption doesn't fit the hole at large text sizes (the title says it anyway).
            centerCaption={fontScale > 1.35 ? undefined : 'this month'}
          />
          <ChartLegend
            items={categories.map((item, index) => ({
              key: item.key,
              color: colorOf(item, index),
              label: item.label,
              value: format(item.cents),
              detail: percentText(item.share),
            }))}
          />
        </View>
      )}
    </ChartCard>
  );
}

/** The last six months: what your groups spent and what was settled to you. */
export function MonthsChart({ months }: { months: readonly MonthTotals[] }) {
  const colors = useChartColors();
  const { format } = useMoney();
  const empty = months.every((month) => month.total === 0 && month.settled === 0);
  return (
    <ChartCard
      title="Last 6 months"
      summary={monthsSummary(months, format)}
      description={`Spent in your groups and settled to you, by month. ${monthsDetails(months, format)}.`}
      testID="home-chart-months"
      footer={
        empty ? null : (
          <ChartLegend
            inline
            items={[
              { key: 'total', color: colors.primary, label: 'Spent in your groups' },
              { key: 'settled', color: colors.secondary, label: 'Settled to you' },
            ]}
          />
        )
      }
    >
      {empty ? null : (
        <BarChart
          seriesColors={[colors.primary, colors.secondary]}
          groups={months.map((month, index) => ({
            key: `${index}-${month.shortLabel}`,
            label: month.shortLabel,
            narrowLabel: month.shortLabel.charAt(0),
            values: [centsToEuros(month.total), centsToEuros(month.settled)],
            emphasized: index === months.length - 1,
          }))}
        />
      )}
    </ChartCard>
  );
}

const styles = StyleSheet.create({
  categories: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.lg },
});
