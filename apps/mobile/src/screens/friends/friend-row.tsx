import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { formatRelativeDay } from '@/features/dates/dates';
import { type FriendListItem, friendBalance } from '@/features/friends/model';
import { useMoney } from '@/features/money';
import { sizes, spacing, useTheme } from '@/theme';

import { FriendMenu } from './friend-menu';
import { type FriendMenuAction, friendMenuItems } from './friend-menu-items';

export interface FriendRowProps {
  friend: FriendListItem;
  onPress: () => void;
  onAction: (action: FriendMenuAction) => void;
  /** Changes are off (offline, or a change for this friend is running). */
  actionsDisabled?: boolean;
}

/** A friend with your balance in words and when you last shared something. */
export function FriendRow({ friend, onPress, onAction, actionsDisabled }: FriendRowProps) {
  const { colors } = useTheme();
  const { format, locale } = useMoney();
  const balance = friendBalance(friend.balance, format);
  const activity =
    friend.lastActive === null ? 'nothing shared yet' : `active ${formatRelativeDay(friend.lastActive, locale)}`;
  const details = [friend.username ? `@${friend.username}` : null, activity].filter(Boolean).join(' · ');
  const items = friendMenuItems({ settledUp: friend.balance === 0 });

  return (
    <FriendMenu
      name={friend.name}
      items={items}
      onSelect={onAction}
      disabled={actionsDisabled}
      testID={`friend-menu-${friend.id}`}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${friend.name}. ${balance.text}. ${activity[0]!.toUpperCase()}${activity.slice(1)}.`}
        accessibilityHint="Opens your history with this friend"
        // VoiceOver / TalkBack reach the menu's actions from the row itself.
        accessibilityActions={
          actionsDisabled ? undefined : items.map((item) => ({ name: item.id, label: item.title }))
        }
        onAccessibilityAction={(event) => onAction(event.nativeEvent.actionName as FriendMenuAction)}
        testID={`friend-row-${friend.id}`}
        android_ripple={{ color: colors.fill as string }}
        style={({ pressed }) => [styles.row, pressed && Platform.OS === 'ios' ? { backgroundColor: colors.fill } : null]}
      >
        <Avatar name={friend.name} imageUrl={friend.avatar} size={44} />
        {/* Name, balance and details on their own lines: readable at any text size. */}
        <View style={styles.texts}>
          <Text variant="headline">{friend.name}</Text>
          <Text tone={balance.tone}>{balance.text}</Text>
          <Text variant="footnote" tone="secondary">
            {details}
          </Text>
        </View>
        {Platform.OS === 'ios' ? (
          <Icon ios="chevron.right" android="chevron_right" size={14} color={colors.tertiaryText} />
        ) : null}
      </Pressable>
    </FriendMenu>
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
  texts: { flex: 1, gap: 2 },
});
