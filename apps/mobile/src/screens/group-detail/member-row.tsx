import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Text } from '@/components/text';
import { type GroupMemberItem, balanceWithYou, memberOverall } from '@/features/groups/model';
import { useMoney } from '@/features/money';
import { sizes, spacing } from '@/theme';

/** A member with their balance in the group and, for others, their balance with you. */
export function MemberRow({ member }: { member: GroupMemberItem }) {
  const { format } = useMoney();
  const name = member.isMe ? `${member.name} (you)` : member.name;
  const overall = memberOverall(member.balance, format, member.isMe);
  const withYou = member.isMe ? null : balanceWithYou(member.balanceWithYou, format);

  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={[name, withYou?.text, overall].filter(Boolean).join('. ')}
      testID={`member-${member.id}`}
    >
      <Avatar name={member.name} imageUrl={member.avatar} size={36} />
      <View style={styles.texts}>
        <Text>{name}</Text>
        {withYou ? (
          <Text variant="subheadline" tone={withYou.tone}>
            {withYou.text}
          </Text>
        ) : null}
        <Text variant="footnote" tone="secondary">
          {overall}
        </Text>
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
  texts: { flex: 1, gap: 2 },
});
