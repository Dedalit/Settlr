import { Stack } from 'expo-router';

import { AccountButton } from '@/components/account-button';
import { useStackScreenOptions } from '@/theme/navigation';

// One native stack per tab. The array group gives every tab the same routes, so the shared
// detail routes (/groups/[id], /friends/[id]) open inside whichever tab you are in.
// The anchor is the first screen of each tab.
export const unstable_settings = {
  anchor: 'index',
  groups: { anchor: 'groups/index' },
  friends: { anchor: 'friends/index' },
  activity: { anchor: 'activity' },
};

export default function TabStackLayout() {
  const screenOptions = useStackScreenOptions();
  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="index" options={{ title: 'Home', headerLeft: () => <AccountButton /> }} />
      <Stack.Screen name="groups/index" options={{ title: 'Groups' }} />
      <Stack.Screen name="groups/[id]" options={{ title: 'Group', headerLargeTitle: false }} />
      <Stack.Screen name="friends/index" options={{ title: 'Friends' }} />
      <Stack.Screen name="friends/[id]" options={{ title: 'Friend', headerLargeTitle: false }} />
      <Stack.Screen name="activity" options={{ title: 'Activity' }} />
    </Stack>
  );
}
