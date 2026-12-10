import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { FormScreen } from '@/components/screen';
import { Section } from '@/components/section';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState, QueryFallback } from '@/components/states';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { queryKeys } from '@/features/api/endpoints';
import { errorMessage, isApiError } from '@/features/api/errors';
import { formatRelativeDay } from '@/features/dates/dates';
import { useGroup } from '@/features/groups/hooks';
import type { GroupDetail } from '@/features/groups/model';
import {
  groupPendingInvitesKey,
  useGroupPendingInvites,
  useInvitableFriends,
  useInviteToGroup,
} from '@/features/invites/hooks';
import { type InvitableFriend, type PendingInvite, inviteLists } from '@/features/invites/model';
import { useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { sizes, spacing, useTheme } from '@/theme';

/** A search field appears once there are more friends than this. */
const SEARCH_FROM = 8;

/** /invite?groupId=: invite friends who aren't in the group yet. */
export function InviteSheet({ groupId }: { groupId: number | null }) {
  return (
    <FormScreen testID="invite-sheet">
      <SheetHeader title="Invite friends" closeTitle="Done" />
      {groupId === null ? (
        <EmptyState title="Group not found" message="This link doesn't point to a group." />
      ) : (
        <InviteLoader groupId={groupId} />
      )}
    </FormScreen>
  );
}

function InviteLoader({ groupId }: { groupId: number }) {
  const group = useGroup(groupId);
  const friends = useInvitableFriends();
  const pending = useGroupPendingInvites(groupId);

  const groupGone =
    isApiError(group.error) && (group.error.code === 'not_found' || group.error.code === 'not_a_member');
  if (groupGone) {
    return (
      <EmptyState
        icon={{ ios: 'person.3', android: 'groups' }}
        title="Group not found"
        message="This group doesn't exist anymore, or you're no longer a member."
      />
    );
  }
  if (!group.data) return <QueryFallback query={group} subject="this group" loadingLabel="Loading the group" />;
  if (!friends.data) return <QueryFallback query={friends} subject="your friends" loadingLabel="Loading your friends" />;
  if (!pending.data) return <QueryFallback query={pending} subject="the invitations" loadingLabel="Loading" />;
  return <InviteContent group={group.data} friends={friends.data} pending={pending.data} />;
}

function InviteContent({
  group,
  friends,
  pending,
}: {
  group: GroupDetail;
  friends: InvitableFriend[];
  pending: PendingInvite[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  // Shown as invited right away, before the list of invitations has refreshed.
  const [justInvited, setJustInvited] = useState<ReadonlySet<number>>(new Set());

  const { notMembers, invitable, shown, waiting } = inviteLists({
    friends,
    memberIds: new Set(group.members.map((member) => member.id)),
    pending,
    justInvited,
    query,
  });

  const markInvited = (id: number) => setJustInvited((ids) => new Set(ids).add(id));

  if (friends.length === 0) {
    return (
      <EmptyState
        icon={{ ios: 'person.2', android: 'group' }}
        title="No friends yet"
        message={`Only friends can be invited to a group. Add a friend first, then invite them to ${group.name}.`}
        actionTitle="Add a friend"
        onAction={() => {
          router.back();
          router.push('/add-friend');
        }}
      />
    );
  }

  return (
    <>
      <Text tone="secondary">{`Friends you invite join ${group.name} once they accept.`}</Text>

      {invitable.length > SEARCH_FROM ? (
        <TextField
          label="Search your friends"
          value={query}
          onChangeText={setQuery}
          placeholder="Name or username"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          testID="invite-search"
        />
      ) : null}

      {notMembers.length === 0 ? (
        <EmptyState
          icon={{ ios: 'checkmark.circle', android: 'check_circle' }}
          title="Everyone's here"
          message={`All your friends are already in ${group.name}.`}
        />
      ) : invitable.length === 0 ? (
        <Text tone="secondary" align="center">
          Your other friends are already invited.
        </Text>
      ) : shown.length === 0 ? (
        <Text tone="secondary" align="center">{`No friends match “${query.trim()}”.`}</Text>
      ) : (
        <Section title="Your friends" footer="Friends already in the group aren't listed.">
          {shown.map((friend) => (
            <FriendInviteRow
              key={friend.id}
              groupId={group.id}
              groupName={group.name}
              friend={friend}
              invited={justInvited.has(friend.id)}
              onInvited={() => markInvited(friend.id)}
            />
          ))}
        </Section>
      )}

      {waiting.length > 0 ? (
        <Section title="Waiting for an answer">
          {waiting.map((invite) => (
            <PendingRow key={invite.id} invite={invite} />
          ))}
        </Section>
      ) : null}
    </>
  );
}

function FriendInviteRow({
  groupId,
  groupName,
  friend,
  invited,
  onInvited,
}: {
  groupId: number;
  groupName: string;
  friend: InvitableFriend;
  invited: boolean;
  onInvited: () => void;
}) {
  const client = useQueryClient();
  const online = useIsOnline();
  const { colors } = useTheme();
  const invite = useInviteToGroup(groupId);
  const subtitle = friend.username ? `@${friend.username}` : undefined;

  function send() {
    if (invite.isPending || !online) return;
    invite.mutate(friend.id, {
      onSuccess: () => {
        onInvited();
        AccessibilityInfo.announceForAccessibility(`${friend.name} invited`);
      },
      onError: (error) => {
        const code = isApiError(error) ? error.code : null;
        switch (code) {
          case 'invite_pending':
            // Someone already invited them: that's what the user wanted.
            onInvited();
            return;
          case 'already_member':
            void client.invalidateQueries({ queryKey: queryKeys.group(groupId) });
            Alert.alert(`${friend.name} is already in ${groupName}`, errorMessage(error));
            return;
          case 'not_friends':
          case 'not_found':
            void client.invalidateQueries({ queryKey: queryKeys.friends });
            Alert.alert(`Couldn't invite ${friend.name}`, errorMessage(error));
            return;
          case 'not_a_member':
            void client.invalidateQueries({ queryKey: queryKeys.groups });
            Alert.alert(`You're no longer in ${groupName}`, errorMessage(error));
            return;
          default:
            void client.invalidateQueries({ queryKey: groupPendingInvitesKey(groupId) });
            Alert.alert("Couldn't send the invitation", errorMessage(error));
        }
      },
    });
  }

  return (
    <View style={styles.row} testID={`invite-friend-${friend.id}`}>
      <Avatar name={friend.name} imageUrl={friend.avatar} size={36} />
      <View
        accessible
        accessibilityLabel={[friend.name, subtitle, invited ? 'invited' : null].filter(Boolean).join(', ')}
        style={styles.texts}
      >
        <Text>{friend.name}</Text>
        {subtitle ? (
          <Text variant="subheadline" tone="secondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {invited ? (
        <View style={styles.invited} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Icon ios="checkmark" android="check" size={16} color={colors.secondaryText} />
          <Text tone="secondary" testID={`invited-${friend.id}`}>
            Invited
          </Text>
        </View>
      ) : (
        <Button
          title="Invite"
          variant="tinted"
          onPress={send}
          loading={invite.isPending}
          disabled={!online}
          accessibilityLabel={`Invite ${friend.name}`}
          accessibilityHint={online ? `Invites them to ${groupName}` : "You're offline"}
          testID={`invite-button-${friend.id}`}
        />
      )}
    </View>
  );
}

function PendingRow({ invite }: { invite: PendingInvite }) {
  const { locale } = useMoney();
  const when = invite.createdAt === null ? 'Invited' : `Invited ${formatRelativeDay(invite.createdAt, locale)}`;
  return (
    <View style={styles.row} accessible accessibilityLabel={`${invite.name}, ${when}`} testID={`pending-invite-${invite.userId}`}>
      <Avatar name={invite.name} size={36} />
      <View style={styles.texts}>
        <Text>{invite.name}</Text>
        <Text variant="subheadline" tone="secondary">
          {when}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: sizes.row,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  texts: { flexGrow: 1, flexShrink: 1, flexBasis: 140, gap: 2 },
  invited: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginLeft: 'auto', minHeight: sizes.minTouch },
});
