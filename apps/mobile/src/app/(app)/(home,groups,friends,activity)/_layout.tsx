import { Stack } from 'expo-router';
import type { ComponentProps } from 'react';

import { AccountButton } from '@/components/account-button';
import { useStackScreenOptions } from '@/theme/navigation';

// One native stack per tab. The array group gives every tab the same detail routes (/groups/[id],
// /friends/[id]), so they open inside whichever tab you are in.
//
// Each tab's first screen is in the tab's own folder instead, e.g. (home)/index.tsx. Shared, it
// would exist in all four tabs, and a URL says nothing about tabs: the app starts at "/", and
// expo-router would open the alphabetically first copy, Home's screen inside the Activity tab.
const FIRST_SCREENS: Record<string, ComponentProps<typeof Stack.Screen>> = {
  '(home)': { name: 'index', options: { title: 'Home', headerLeft: () => <AccountButton /> } },
  '(groups)': { name: 'groups/index', options: { title: 'Groups' } },
  '(friends)': { name: 'friends/index', options: { title: 'Friends' } },
  '(activity)': { name: 'activity', options: { title: 'Activity' } },
};

// The anchor is the first screen of each tab.
export const unstable_settings = {
  home: { anchor: 'index' },
  groups: { anchor: 'groups/index' },
  friends: { anchor: 'friends/index' },
  activity: { anchor: 'activity' },
};

/** `segment` is the tab's group, e.g. "(home)". */
export default function TabStackLayout({ segment }: { segment: string }) {
  const screenOptions = useStackScreenOptions();
  const first = FIRST_SCREENS[segment];
  return (
    <Stack screenOptions={screenOptions}>
      {first ? <Stack.Screen {...first} /> : null}
      <Stack.Screen name="groups/[id]" options={{ title: 'Group', headerLargeTitle: false }} />
      <Stack.Screen name="friends/[id]" options={{ title: 'Friend', headerLargeTitle: false }} />
    </Stack>
  );
}
