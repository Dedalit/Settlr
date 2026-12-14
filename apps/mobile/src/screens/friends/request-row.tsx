import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { friendErrorMessage, friendErrorTitle } from '@/features/friends/errors';
import { useAnswerFriendRequest } from '@/features/friends/hooks';
import type { FriendRequestItem } from '@/features/friends/model';
import { useIsOnline } from '@/features/query/query-client';
import { spacing } from '@/theme';

/** A friend request waiting for you, with Accept and Decline. */
export function RequestRow({ request }: { request: FriendRequestItem }) {
  const online = useIsOnline();
  const answer = useAnswerFriendRequest();
  const pendingAction = answer.isPending ? answer.variables?.action : undefined;

  function respond(action: 'accept' | 'reject') {
    answer.mutate(
      { friendshipId: request.friendshipId, action, name: request.name },
      {
        onSuccess: () =>
          AccessibilityInfo.announceForAccessibility(
            action === 'accept' ? `You and ${request.name} are now friends` : `Request from ${request.name} declined`,
          ),
        onError: (error) => {
          const kind = action === 'accept' ? 'accept' : 'decline';
          Alert.alert(friendErrorTitle(kind), friendErrorMessage(error, kind, request.name));
        },
      },
    );
  }

  return (
    <View style={styles.request} testID={`friend-request-${request.userId}`}>
      <View accessible style={styles.person}>
        <Avatar name={request.name} imageUrl={request.avatar} size={44} />
        <View style={styles.texts}>
          <Text variant="headline">{request.name}</Text>
          <Text variant="subheadline" tone="secondary">
            {request.username ? `@${request.username} · wants to be friends` : 'Wants to be friends'}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Button
          title="Accept"
          variant="tinted"
          onPress={() => respond('accept')}
          loading={pendingAction === 'accept'}
          disabled={!online || answer.isPending}
          accessibilityLabel={`Accept ${request.name}'s friend request`}
          accessibilityHint={online ? undefined : "You're offline"}
          testID={`friend-request-accept-${request.userId}`}
        />
        <Button
          title="Decline"
          variant="plain"
          onPress={() => respond('reject')}
          loading={pendingAction === 'reject'}
          disabled={!online || answer.isPending}
          accessibilityLabel={`Decline ${request.name}'s friend request`}
          testID={`friend-request-decline-${request.userId}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  request: { padding: spacing.lg, gap: spacing.md },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  texts: { flex: 1, gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
});
