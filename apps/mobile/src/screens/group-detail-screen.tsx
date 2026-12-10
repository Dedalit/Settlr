import { Screen } from '@/components/screen';
import { EmptyState } from '@/components/states';

// Placeholder: members, expenses and settlements of one group (next slice).
export function GroupDetailScreen({ groupId }: { groupId: number | null }) {
  return (
    <Screen testID="group-detail-screen">
      {groupId === null ? (
        <EmptyState title="Group not found" message="This link doesn't point to a group." />
      ) : (
        <EmptyState
          icon={{ ios: 'person.3', android: 'groups' }}
          title={`Group ${groupId}`}
          message="Members, expenses and balances will show here."
        />
      )}
    </Screen>
  );
}
