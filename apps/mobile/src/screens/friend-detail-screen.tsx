import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState, QueryFallback, StaleDataNotice } from '@/components/states';
import { Text } from '@/components/text';
import { isApiError } from '@/features/api/errors';
import { useForgetFriend, useFriend, useFriends } from '@/features/friends/hooks';
import { type FriendDetail, friendBalanceHeadline } from '@/features/friends/model';
import { useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { useRefresh } from '@/features/query/use-refresh';
import { spacing } from '@/theme';

import { FriendHistoryRow } from './friend-detail/friend-history-row';
import { useConfirmRemoveFriend } from './friends/use-confirm-remove-friend';

/** History rows shown at first; more are added on request. */
const HISTORY_PAGE = 30;

export function FriendDetailScreen({ friendId }: { friendId: number | null }) {
  const friend = useFriend(friendId);
  const { refreshing, onRefresh } = useRefresh(friend.refetch);
  const notFound = friendId === null || (isApiError(friend.error) && friend.error.code === 'not_found');

  return (
    <>
      <Stack.Screen options={{ title: friend.data?.name ?? 'Friend' }} />
      <Screen testID="friend-detail-screen" refreshing={refreshing} onRefresh={friendId === null ? undefined : onRefresh}>
        {notFound ? (
          <EmptyState
            icon={{ ios: 'person.crop.circle.badge.questionmark', android: 'person_off' }}
            title="Friend not found"
            message="You aren't friends with this person anymore, or their account doesn't exist."
          />
        ) : friend.data ? (
          <FriendContent friend={friend.data} />
        ) : (
          <QueryFallback query={friend} subject="this friend" loadingLabel="Loading" />
        )}
        {notFound ? null : <StaleDataNotice query={friend} />}
      </Screen>
    </>
  );
}

function FriendContent({ friend }: { friend: FriendDetail }) {
  const router = useRouter();
  const online = useIsOnline();
  const { format } = useMoney();
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE);
  // Removing needs the friendship id. An older API doesn't send it here; the friends list has it.
  const friends = useFriends({ enabled: friend.friendshipId === null });
  const friendshipId =
    friend.friendshipId ?? friends.data?.friends.find((item) => item.id === friend.id)?.friendshipId;
  const { confirm: confirmRemove, isPending: removing } = useConfirmRemoveFriend();
  const forgetFriend = useForgetFriend();
  const removed = useRef(false);

  // After removing, drop the cached page once this screen is gone (it can't be loaded anymore).
  useEffect(() => {
    const id = friend.id;
    return () => {
      if (removed.current) forgetFriend(id);
    };
  }, [friend.id, forgetFriend]);

  const balance = friendBalanceHeadline(friend.balance, friend.name, format);
  const history = friend.history.slice(0, historyLimit);
  const offlineHint = online ? undefined : "You're offline";
  const friendParam = { friendId: String(friend.id) };

  function remove() {
    if (friendshipId === undefined) return;
    confirmRemove({ id: friend.id, friendshipId, name: friend.name }, () => {
      removed.current = true;
      if (router.canGoBack()) router.back();
      else router.replace('/friends');
    });
  }

  return (
    <>
      <Card testID="friend-summary">
        <View style={styles.person}>
          <Avatar name={friend.name} imageUrl={friend.avatar} size={56} />
          <View style={styles.personTexts}>
            <Text variant="title2" accessibilityRole="header">
              {friend.name}
            </Text>
            {friend.username ? (
              <Text variant="subheadline" tone="secondary">{`@${friend.username}`}</Text>
            ) : null}
          </View>
        </View>
        <View style={styles.balance}>
          <Text variant="footnote" tone="secondary">
            Your balance
          </Text>
          <Text variant="title" tone={balance.tone} testID="friend-balance">
            {balance.text}
          </Text>
          <Text variant="footnote" tone="secondary">
            Across all the groups you share
          </Text>
        </View>
        <View style={styles.actions}>
          <View style={styles.action}>
            <Button
              title="Add expense"
              block
              disabled={!online}
              accessibilityHint={offlineHint}
              onPress={() => router.push({ pathname: '/add-expense', params: friendParam })}
              testID="friend-add-expense"
            />
          </View>
          {friend.balance === 0 ? null : (
            <View style={styles.action}>
              <Button
                title="Settle up"
                variant="tinted"
                block
                disabled={!online}
                accessibilityHint={offlineHint}
                onPress={() => router.push({ pathname: '/settle-up', params: friendParam })}
                testID="friend-settle-up"
              />
            </View>
          )}
        </View>
      </Card>

      {friend.history.length === 0 ? (
        <Section title="History">
          <ListRow
            title="Nothing shared yet"
            subtitle={`Expenses and payments between you and ${friend.name} will show here.`}
          />
        </Section>
      ) : (
        <Section
          title="History"
          footer={
            friend.history.length > history.length
              ? `Showing the latest ${history.length} of ${friend.history.length}.`
              : undefined
          }
        >
          {history.map((item) => (
            <FriendHistoryRow key={item.key} item={item} friendName={friend.name} />
          ))}
        </Section>
      )}
      {friend.history.length > history.length ? (
        <Button
          title="Show more"
          variant="plain"
          onPress={() => setHistoryLimit((limit) => limit + HISTORY_PAGE)}
          accessibilityHint={`Shows ${Math.min(HISTORY_PAGE, friend.history.length - history.length)} older entries`}
        />
      ) : null}

      <Section
        title="Friend"
        footer="Removing a friend keeps the expenses you share and any balance between you."
      >
        <ListRow
          title="Remove friend"
          destructive
          chevron={false}
          onPress={remove}
          disabled={!online || removing || friendshipId === undefined}
          accessibilityLabel={`Remove ${friend.name} from your friends`}
          accessibilityHint={offlineHint}
          testID="friend-remove"
        />
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  personTexts: { flex: 1, minWidth: 160, gap: 2 },
  balance: { gap: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { flexGrow: 1, flexBasis: 160 },
});
