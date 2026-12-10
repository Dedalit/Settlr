import { Screen } from '@/components/screen';
import { EmptyState } from '@/components/states';

// Placeholder: balance and shared history with one friend (Milestone 3).
export function FriendDetailScreen({ friendId }: { friendId: number | null }) {
  return (
    <Screen testID="friend-detail-screen">
      {friendId === null ? (
        <EmptyState title="Friend not found" message="This link doesn't point to a friend." />
      ) : (
        <EmptyState
          icon={{ ios: 'person.crop.circle', android: 'account_circle' }}
          title={`Friend ${friendId}`}
          message="Your balance and shared expenses will show here."
        />
      )}
    </Screen>
  );
}
