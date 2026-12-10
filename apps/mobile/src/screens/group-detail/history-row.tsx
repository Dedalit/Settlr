import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { formatShortDate } from '@/features/dates/dates';
import { categoryOption } from '@/features/expenses/categories';
import { type HistoryItem, involvementWording, settlementTitle } from '@/features/groups/model';
import { useMoney } from '@/features/money';
import { sizes, spacing, useTheme } from '@/theme';

/** Above this text size the amounts go under the description instead of beside it. */
const STACK_FONT_SCALE = 1.35;

/** One expense or settlement in a group's history. */
export function HistoryRow({ item }: { item: HistoryItem }) {
  const { colors } = useTheme();
  const { format, locale } = useMoney();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= STACK_FONT_SCALE || width < 340;
  const date = item.createdAt === null ? null : formatShortDate(item.createdAt, locale);

  let icon: { ios: Parameters<typeof Icon>[0]['ios']; android: Parameters<typeof Icon>[0]['android'] };
  let title: string;
  let detail: string;
  let amount: string;
  let part: { text: string; tone: 'positive' | 'negative' | 'secondary' } | null;
  let label: string;

  if (item.kind === 'expense') {
    const category = categoryOption(item.category);
    icon = category ? { ios: category.ios, android: category.android } : { ios: 'receipt', android: 'receipt_long' };
    title = item.description;
    const payer = item.paidByYou ? 'You' : item.paidBy.name;
    detail = [`${payer} paid`, date].filter(Boolean).join(' · ');
    amount = format(item.amount);
    part = involvementWording(item.involvement, format, item.paidByYou);
    label = `${title}, ${amount}. ${payer} paid${date ? ` on ${date}` : ''}. ${part.text}.`;
  } else {
    icon = { ios: 'arrow.left.arrow.right', android: 'sync_alt' };
    title = settlementTitle(item);
    detail = ['Settled up', date, item.note].filter(Boolean).join(' · ');
    amount = format(item.amount);
    part = null;
    label = `${title} ${amount}${date ? ` on ${date}` : ''}. Settlement.${item.note ? ` Note: ${item.note}.` : ''}`;
  }

  return (
    <View
      style={[styles.row, stacked ? styles.rowStacked : null]}
      accessible
      accessibilityLabel={label}
      testID={`history-${item.key}`}
    >
      {stacked ? null : (
        <View style={[styles.icon, { backgroundColor: colors.fill }]}>
          <Icon ios={icon.ios} android={icon.android} size={18} color={colors.secondaryText} />
        </View>
      )}
      <View style={stacked ? styles.textsStacked : styles.texts}>
        <Text>{title}</Text>
        <Text variant="subheadline" tone="secondary">
          {detail}
        </Text>
      </View>
      <View style={stacked ? styles.amountsStacked : styles.amounts}>
        <Text style={styles.amount} align={stacked ? 'left' : 'right'}>
          {amount}
        </Text>
        {part ? (
          <Text variant="subheadline" tone={part.tone} align={stacked ? 'left' : 'right'}>
            {part.text}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: sizes.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: spacing.xs },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: 2 },
  textsStacked: { gap: 2 },
  amounts: { alignItems: 'flex-end', gap: 2, maxWidth: '45%' },
  amountsStacked: { gap: 2 },
  amount: { fontVariant: ['tabular-nums'] },
});
