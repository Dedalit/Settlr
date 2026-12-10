import { useRouter } from 'expo-router';

import { AddActions } from '@/components/add-actions';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState } from '@/components/states';

// Placeholder: the Groups list is the next slice.
export function GroupsScreen() {
  const router = useRouter();
  return (
    <>
      <Screen testID="groups-screen">
        <EmptyState
          icon={{ ios: 'person.3', android: 'groups' }}
          title="Groups"
          message="Your groups and what you owe in each will show here."
          actionTitle="Create a group"
          onAction={() => router.push('/create-group')}
        />
        {__DEV__ ? (
          <Section title="Development" footer="Opens the shared group route inside this tab.">
            <ListRow title="Open group 1" onPress={() => router.push('/groups/1')} />
          </Section>
        ) : null}
      </Screen>
      <AddActions />
    </>
  );
}
