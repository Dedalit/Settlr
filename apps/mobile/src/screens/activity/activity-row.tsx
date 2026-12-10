import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Icon, type MaterialSymbolName, type SFSymbolName } from '@/components/icon';
import { Text } from '@/components/text';
import { type ActivityEntry, formatTimeOfDay } from '@/features/activity/model';
import { formatRelativeDay } from '@/features/dates/dates';
import { useMoney } from '@/features/money';
import { sizes, spacing, useTheme } from '@/theme';

/** Above this text size the amount goes under the sentence instead of beside it. */
const STACK_FONT_SCALE = 1.35;

const ICONS: Record<string, { ios: SFSymbolName; android: MaterialSymbolName }> = {
  expense_added: { ios: 'receipt', android: 'receipt_long' },
  settlement: { ios: 'arrow.left.arrow.right', android: 'sync_alt' },
  member_joined: { ios: 'person.badge.plus', android: 'person_add' },
  member_removed: { ios: 'person.badge.minus', android: 'person_remove' },
  group_created: { ios: 'person.3', android: 'groups' },
  group_renamed: { ios: 'pencil', android: 'edit' },
  friend_request: { ios: 'person.crop.circle.badge.plus', android: 'person_add' },
  friend_request_accepted: { ios: 'person.crop.circle.badge.checkmark', android: 'how_to_reg' },
  group_invite: { ios: 'envelope', android: 'mail' },
  group_invite_accepted: { ios: 'person.crop.circle.badge.checkmark', android: 'how_to_reg' },
};
const FALLBACK_ICON = { ios: 'bell', android: 'notifications' } as const;

export interface ActivityRowProps {
  entry: ActivityEntry;
  /**
   * 'time': the time of day (the list is already grouped by day). 'relative': "today",
   * "yesterday", "3 days ago" (Home's short list).
   */
  when?: 'time' | 'relative';
}

/** One event in the activity feed. Opens the group or friend it's about when that's known. */
export function ActivityRow({ entry, when = 'time' }: ActivityRowProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { format, locale } = useMoney();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= STACK_FONT_SCALE || width < 340;

  const icon = ICONS[entry.type] ?? FALLBACK_ICON;
  const time =
    entry.time === null
      ? null
      : when === 'time'
        ? formatTimeOfDay(entry.time, locale)
        : formatRelativeDay(entry.time, locale);
  const detail = [entry.kindLabel, entry.group, time].filter(Boolean).join(' · ');
  const amount = entry.amount === null ? null : format(entry.amount);
  const spokenTime =
    entry.time === null ? '' : when === 'time' ? ` at ${time}` : `, ${time}`;
  const label = `${entry.sentence}${amount ? `, ${amount}` : ''}. ${entry.kindLabel}${
    entry.group ? ` in ${entry.group}` : ''
  }${spokenTime}.`;

  const link = entry.link;
  const open = link
    ? () =>
        link.kind === 'group'
          ? router.push({ pathname: '/groups/[id]', params: { id: String(link.id) } })
          : router.push({ pathname: '/friends/[id]', params: { id: String(link.id) } })
    : undefined;

  const content = (
    <>
      {stacked ? null : (
        <View style={[styles.icon, { backgroundColor: colors.tintedFill }]}>
          <Icon ios={icon.ios} android={icon.android} size={18} color={colors.tint} />
        </View>
      )}
      <View style={styles.middle}>
        <View style={stacked ? styles.textsStacked : styles.texts}>
          <Text>{entry.sentence}</Text>
          <Text variant="subheadline" tone="secondary">
            {detail}
          </Text>
        </View>
        {amount ? (
          <Text style={[styles.amount, stacked ? null : styles.amountBeside]} align={stacked ? 'left' : 'right'}>
            {amount}
          </Text>
        ) : null}
      </View>
      {open && Platform.OS === 'ios' ? (
        <Icon ios="chevron.right" android="chevron_right" size={14} color={colors.tertiaryText} />
      ) : null}
    </>
  );

  if (!open) {
    return (
      <View style={styles.row} accessible accessibilityLabel={label} testID={`activity-entry-${entry.key}`}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={link?.kind === 'group' ? 'Opens the group' : 'Opens your balance with them'}
      testID={`activity-link-${entry.key}`}
      android_ripple={{ color: colors.fill as string }}
      style={({ pressed }) => [styles.row, pressed && Platform.OS === 'ios' ? { backgroundColor: colors.fill } : null]}
    >
      {content}
    </Pressable>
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
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.md, rowGap: 2 },
  texts: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  textsStacked: { flexBasis: '100%', gap: 2 },
  amount: { fontVariant: ['tabular-nums'] },
  amountBeside: { marginLeft: 'auto' },
});
