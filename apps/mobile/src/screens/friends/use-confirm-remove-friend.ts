import { useCallback } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';

import { friendErrorMessage, friendErrorTitle } from '@/features/friends/errors';
import { useRemoveFriend } from '@/features/friends/hooks';

export interface RemovableFriend {
  id: number;
  friendshipId: number;
  name: string;
}

/** Asks before removing a friend, then removes them; `onRemoved` runs after it worked. */
export function useConfirmRemoveFriend() {
  const remove = useRemoveFriend();
  const { mutate } = remove;

  const confirm = useCallback(
    (friend: RemovableFriend, onRemoved?: () => void) => {
      Alert.alert(
        `Remove ${friend.name}?`,
        "You won't be friends anymore. Expenses you share stay, and so does any balance between you.",
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () =>
              mutate(
                { friendshipId: friend.friendshipId, friendId: friend.id, name: friend.name },
                {
                  onSuccess: () => {
                    AccessibilityInfo.announceForAccessibility(`${friend.name} removed from your friends`);
                    onRemoved?.();
                  },
                  onError: (error) =>
                    Alert.alert(friendErrorTitle('remove'), friendErrorMessage(error, 'remove', friend.name)),
                },
              ),
          },
        ],
      );
    },
    [mutate],
  );

  return { confirm, isPending: remove.isPending, removingId: remove.isPending ? remove.variables?.friendId : undefined };
}
