import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AddActions } from '@/components/add-actions';
import { ADD_FRIEND_ACTION } from '@/components/add-actions/actions';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState, QueryFallback, StaleDataNotice } from '@/components/states';
import { useFriends } from '@/features/friends/hooks';
import type { FriendListItem } from '@/features/friends/model';
import { useIsOnline } from '@/features/query/query-client';
import { useRefresh } from '@/features/query/use-refresh';
import { useTheme } from '@/theme';

import { FriendRow } from './friends/friend-row';
import type { FriendMenuAction } from './friends/friend-menu-items';
import { RequestRow } from './friends/request-row';
import { useConfirmRemoveFriend } from './friends/use-confirm-remove-friend';

export function FriendsScreen() {
  const router = useRouter();
  const online = useIsOnline();
  const friends = useFriends();
  const { refreshing, onRefresh } = useRefresh(friends.refetch);
  const { confirm: confirmRemove, removingId } = useConfirmRemoveFriend();
  const data = friends.data;

  function openFriend(friend: FriendListItem) {
    router.push({ pathname: '/friends/[id]', params: { id: String(friend.id) } });
  }

  function onAction(friend: FriendListItem, action: FriendMenuAction) {
    switch (action) {
      case 'add-expense':
        router.push({ pathname: '/add-expense', params: { friendId: String(friend.id) } });
        return;
      case 'settle-up':
        router.push({ pathname: '/settle-up', params: { friendId: String(friend.id) } });
        return;
      case 'remove':
        confirmRemove(friend);
        return;
    }
  }

  return (
    <>
      <Screen title="Friends" testID="friends-screen" refreshing={refreshing} onRefresh={onRefresh}>
        {data && data.requests.length > 0 ? (
          <Section title="Friend requests">
            {data.requests.map((request) => (
              <RequestRow key={request.friendshipId} request={request} />
            ))}
          </Section>
        ) : null}

        {data === undefined ? (
          <QueryFallback query={friends} subject="your friends" loadingLabel="Loading your friends" />
        ) : data.friends.length === 0 ? (
          <EmptyState
            icon={{ ios: 'person.2', android: 'group' }}
            title="No friends yet"
            message="Add friends to split expenses with them one to one and see what you owe each other."
            actionTitle="Add a friend"
            onAction={() => router.push('/add-friend')}
          />
        ) : (
          <>
            <Section title="Your friends">
              {data.friends.map((friend) => (
                <FriendRow
                  key={friend.id}
                  friend={friend}
                  onPress={() => openFriend(friend)}
                  onAction={(action) => onAction(friend, action)}
                  actionsDisabled={!online || removingId === friend.id}
                />
              ))}
            </Section>
            <Section>
              <ListRow
                title="Add friend"
                leading={<AddFriendIcon />}
                onPress={() => router.push('/add-friend')}
                testID="friends-add-friend"
              />
            </Section>
          </>
        )}
        <StaleDataNotice query={friends} />
      </Screen>
      <AddActions extraActions={[ADD_FRIEND_ACTION]} />
    </>
  );
}

function AddFriendIcon() {
  const { colors } = useTheme();
  return (
    <View style={[styles.addIcon, { backgroundColor: colors.tintedFill }]}>
      <Icon ios="person.badge.plus" android="person_add" size={20} color={colors.tint} />
    </View>
  );
}

const styles = StyleSheet.create({
  addIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
