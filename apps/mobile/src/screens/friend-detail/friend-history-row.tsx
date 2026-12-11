import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Icon, type MaterialSymbolName, type SFSymbolName } from '@/components/icon';
import { Text } from '@/components/text';
import { formatShortDate } from '@/features/dates/dates';
import { categoryLabel, categoryOption } from '@/features/expenses/categories';
import {
  type FriendHistoryItem,
  friendExpensePaid,
  friendSettlementTitle,
  friendShareWording,
} from '@/features/friends/model';
import { useMoney } from '@/features/money';
import { sizes, spacing, useTheme } from '@/theme';

/** Above this text size the amount goes under the description instead of beside it. */
const STACK_FONT_SCALE = 1.35;

function joined(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(' · ');
}

/** One expense or settlement between you and a friend. */
export function FriendHistoryRow({ item, friendName }: { item: FriendHistoryItem; friendName: string }) {
  const { colors } = useTheme();
  const { format, locale } = useMoney();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= STACK_FONT_SCALE || width < 340;
  const date = item.createdAt === null ? null : formatShortDate(item.createdAt, locale);

  let icon: { ios: SFSymbolName; android: MaterialSymbolName };
  let title: string;
  let details: string[];
  let amount: { text: string; tone: 'primary' | 'positive' | 'negative' | 'secondary' };
  let label: string;

  if (item.kind === 'expense') {
    const option = categoryOption(item.category);
    const category = categoryLabel(item.category);
    const paid = friendExpensePaid(item, friendName, format);
    const part = friendShareWording(item, format);
    icon = option ? { ios: option.ios, android: option.android } : { ios: 'receipt', android: 'receipt_long' };
    title = item.description;
    details = [joined(paid, category), joined(item.group, date)];
    amount = part;
    const where = `${item.group ? ` in ${item.group}` : ''}${date ? ` on ${date}` : ''}`;
    label = `${title}. ${paid}${category ? `, ${category}${where ? ',' : ''}` : ''}${where}. ${part.text}.`;
  } else {
    icon = { ios: 'arrow.left.arrow.right', android: 'sync_alt' };
    title = friendSettlementTitle(item, friendName);
    details = [joined('Settled up', item.group, date)];
    amount = { text: format(item.amount), tone: 'primary' };
    label = `${title} ${amount.text}${item.group ? ` in ${item.group}` : ''}${date ? ` on ${date}` : ''}. Settlement.`;
  }

  return (
    <View
      style={[styles.row, stacked ? styles.rowStacked : null]}
      accessible
      accessibilityLabel={label}
      testID={`friend-history-${item.key}`}
    >
      {stacked ? null : (
        <View style={[styles.icon, { backgroundColor: colors.fill }]}>
          <Icon ios={icon.ios} android={icon.android} size={18} color={colors.secondaryText} />
        </View>
      )}
      <View style={stacked ? styles.textsStacked : styles.texts}>
        <Text>{title}</Text>
        {details.filter(Boolean).map((line) => (
          <Text key={line} variant="subheadline" tone="secondary">
            {line}
          </Text>
        ))}
      </View>
      <Text
        variant="subheadline"
        tone={amount.tone}
        align={stacked ? 'left' : 'right'}
        style={[styles.amount, stacked ? null : styles.amountBeside]}
      >
        {amount.text}
      </Text>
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
  amount: { fontVariant: ['tabular-nums'] },
  amountBeside: { maxWidth: '45%' },
});
