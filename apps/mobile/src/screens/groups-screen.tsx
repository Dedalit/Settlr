import { useRouter } from 'expo-router';
import { AccessibilityInfo, Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AddActions } from '@/components/add-actions';
import { CREATE_GROUP_ACTION } from '@/components/add-actions/actions';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState, QueryFallback, StaleDataNotice } from '@/components/states';
import { Text } from '@/components/text';
import { errorMessage } from '@/features/api/errors';
import { formatRelativeDay } from '@/features/dates/dates';
import { useAnswerGroupInvite, useGroupInvites, useGroups } from '@/features/groups/hooks';
import { type GroupInviteItem, type GroupListItem, yourBalance } from '@/features/groups/model';
import { useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { useRefresh } from '@/features/query/use-refresh';
import { sizes, spacing, useTheme } from '@/theme';

export function GroupsScreen() {
  const router = useRouter();
  const groups = useGroups();
  const invites = useGroupInvites();
  const { refreshing, onRefresh } = useRefresh(() => Promise.all([groups.refetch(), invites.refetch()]));
  const list = groups.data;

  return (
    <>
      <Screen title="Groups" testID="groups-screen" refreshing={refreshing} onRefresh={onRefresh}>
        {invites.data && invites.data.length > 0 ? (
          <Section title="Invitations">
            {invites.data.map((invite) => (
              <InviteRow key={invite.id} invite={invite} />
            ))}
          </Section>
        ) : null}

        {list === undefined ? (
          <QueryFallback query={groups} subject="your groups" loadingLabel="Loading your groups" />
        ) : list.length === 0 ? (
          <EmptyState
            icon={{ ios: 'person.3', android: 'groups' }}
            title="No groups yet"
            message="Create a group for a trip, your home or an event, then add the expenses you share."
            actionTitle="Create a group"
            onAction={() => router.push('/create-group')}
          />
        ) : (
          <>
            <Section title="Your groups">
              {list.map((group) => (
                <GroupRow
                  key={group.id}
                  group={group}
                  onPress={() => router.push({ pathname: '/groups/[id]', params: { id: String(group.id) } })}
                />
              ))}
            </Section>
            <Section>
              <ListRow
                title="New group"
                leading={<NewGroupIcon />}
                onPress={() => router.push('/create-group')}
                testID="groups-new-group"
              />
            </Section>
          </>
        )}
        <StaleDataNotice query={groups} />
      </Screen>
      <AddActions extraActions={[CREATE_GROUP_ACTION]} />
    </>
  );
}

function GroupRow({ group, onPress }: { group: GroupListItem; onPress: () => void }) {
  const { colors } = useTheme();
  const { format, locale } = useMoney();
  const balance = yourBalance(group.balance, format);
  const members = group.memberCount === 1 ? '1 member' : `${group.memberCount} members`;
  const activity = group.lastActive === null ? 'no activity yet' : `active ${formatRelativeDay(group.lastActive, locale)}`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${group.name}. ${balance.text}. ${members}, ${activity}.`}
      accessibilityHint="Opens the group"
      testID={`group-row-${group.id}`}
      android_ripple={{ color: colors.fill as string }}
      style={({ pressed }) => [styles.groupRow, pressed && Platform.OS === 'ios' ? { backgroundColor: colors.fill } : null]}
    >
      <Avatar name={group.name} size={44} />
      {/* Name, balance and details on their own lines: readable at any text size. */}
      <View style={styles.groupTexts}>
        <Text variant="headline">{group.name}</Text>
        <Text tone={balance.tone}>{group.balance === 0 ? 'Settled up' : balance.text}</Text>
        <Text variant="footnote" tone="secondary">{`${members} · ${activity}`}</Text>
      </View>
      {Platform.OS === 'ios' ? (
        <Icon ios="chevron.right" android="chevron_right" size={14} color={colors.tertiaryText} />
      ) : null}
    </Pressable>
  );
}

function NewGroupIcon() {
  const { colors } = useTheme();
  return (
    <View style={[styles.newGroupIcon, { backgroundColor: colors.tintedFill }]}>
      <Icon ios="plus" android="add" size={20} color={colors.tint} />
    </View>
  );
}

function InviteRow({ invite }: { invite: GroupInviteItem }) {
  const { locale } = useMoney();
  const online = useIsOnline();
  const answer = useAnswerGroupInvite();
  const when = invite.createdAt === null ? '' : ` · ${formatRelativeDay(invite.createdAt, locale)}`;
  const pendingAction = answer.isPending ? answer.variables?.action : undefined;

  function respond(action: 'accept' | 'decline') {
    answer.mutate(
      { id: invite.id, action },
      {
        onSuccess: () =>
          AccessibilityInfo.announceForAccessibility(
            action === 'accept' ? `You joined ${invite.groupName}` : `Invitation to ${invite.groupName} declined`,
          ),
        onError: (error) =>
          Alert.alert(
            action === 'accept' ? "Couldn't join the group" : "Couldn't decline the invitation",
            errorMessage(error),
          ),
      },
    );
  }

  return (
    <View style={styles.invite} testID={`invite-${invite.id}`}>
      <View accessible style={styles.inviteTexts}>
        <Text variant="headline">{invite.groupName}</Text>
        <Text variant="subheadline" tone="secondary">
          {`${invite.inviterName} invited you${when}`}
        </Text>
      </View>
      <View style={styles.inviteActions}>
        <Button
          title="Join"
          variant="tinted"
          onPress={() => respond('accept')}
          loading={pendingAction === 'accept'}
          disabled={!online || answer.isPending}
          accessibilityLabel={`Join ${invite.groupName}`}
          accessibilityHint={online ? undefined : "You're offline"}
        />
        <Button
          title="Decline"
          variant="plain"
          onPress={() => respond('decline')}
          loading={pendingAction === 'decline'}
          disabled={!online || answer.isPending}
          accessibilityLabel={`Decline the invitation to ${invite.groupName}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  groupRow: {
    minHeight: sizes.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  groupTexts: { flex: 1, gap: 2 },
  newGroupIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  invite: { padding: spacing.lg, gap: spacing.md },
  inviteTexts: { gap: 2 },
  inviteActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
});
