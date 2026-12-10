import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Icon } from '@/components/icon';
import { ListRow, Section } from '@/components/section';
import { Text } from '@/components/text';
import type { BalancePerson } from '@/features/dashboard/model';
import { balanceWithYou } from '@/features/groups/model';
import { useMoney } from '@/features/money';
import { sizes, spacing, useTheme } from '@/theme';

export interface PeopleSectionProps {
  people: readonly BalancePerson[];
  /**
   * Ids of your friends, or undefined while they load. Balances also come from groups you share
   * with people who aren't your friends; only friends have a page to open.
   */
  friendIds: ReadonlySet<number> | undefined;
}

/** The people you have the largest open balances with; friends open their page. */
export function PeopleSection({ people, friendIds }: PeopleSectionProps) {
  const router = useRouter();
  return (
    <Section title="Open balances">
      {people.length === 0 ? (
        <ListRow title="You're settled up with everyone" subtitle="Nobody owes you and you don't owe anyone." />
      ) : (
        people.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            isFriend={friendIds?.has(person.id)}
            onPress={() => router.push({ pathname: '/friends/[id]', params: { id: String(person.id) } })}
          />
        ))
      )}
    </Section>
  );
}

function PersonRow({
  person,
  isFriend,
  onPress,
}: {
  person: BalancePerson;
  /** undefined while it isn't known yet. */
  isFriend: boolean | undefined;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { format } = useMoney();
  const balance = balanceWithYou(person.balance, format);
  const note = isFriend === false ? 'From groups you share. Not in your friends.' : null;
  const content = (
    <>
      <Avatar name={person.name} imageUrl={person.avatar} size={40} />
      <View style={styles.texts}>
        <Text variant="headline">{person.name}</Text>
        <Text tone={balance.tone}>{balance.text}</Text>
        {note ? (
          <Text variant="footnote" tone="secondary">
            {note}
          </Text>
        ) : null}
      </View>
    </>
  );

  if (!isFriend) {
    return (
      <View
        style={styles.row}
        accessible
        accessibilityLabel={[`${person.name}. ${balance.text}.`, note].filter(Boolean).join(' ')}
        testID={`home-person-${person.id}`}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${person.name}. ${balance.text}.`}
      accessibilityHint="Opens your balance with them"
      testID={`home-friend-${person.id}`}
      android_ripple={{ color: colors.fill as string }}
      style={({ pressed }) => [styles.row, pressed && Platform.OS === 'ios' ? { backgroundColor: colors.fill } : null]}
    >
      {content}
      {Platform.OS === 'ios' ? (
        <Icon ios="chevron.right" android="chevron_right" size={14} color={colors.tertiaryText} />
      ) : null}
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
  texts: { flex: 1, gap: 2 },
});
