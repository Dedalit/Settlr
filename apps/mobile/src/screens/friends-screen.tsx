import { useRouter } from 'expo-router';

import { AddActions } from '@/components/add-actions';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState } from '@/components/states';

// Placeholder: friends, requests and balances come in Milestone 3.
export function FriendsScreen() {
  const router = useRouter();
  return (
    <>
      <Screen title="Friends" testID="friends-screen">
        <EmptyState
          icon={{ ios: 'person.2', android: 'group' }}
          title="Friends"
          message="Your friends, friend requests and balances will show here."
          actionTitle="Add a friend"
          onAction={() => router.push('/add-friend')}
        />
        {__DEV__ ? (
          <Section title="Development" footer="Opens the shared friend route inside this tab.">
            <ListRow title="Open friend 1" onPress={() => router.push('/friends/1')} />
          </Section>
        ) : null}
      </Screen>
      <AddActions />
    </>
  );
}
