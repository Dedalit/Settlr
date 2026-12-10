import { useState } from 'react';

import { AddActions } from '@/components/add-actions';
import { Screen } from '@/components/screen';
import { SegmentedControl } from '@/components/segmented-control';
import { EmptyState } from '@/components/states';

const FILTERS = ['All', 'Expenses', 'Settlements'] as const;

// Placeholder: the activity feed comes in Milestone 3.
export function ActivityScreen() {
  const [filter, setFilter] = useState(0);
  return (
    <>
      <Screen title="Activity" testID="activity-screen">
        <SegmentedControl segments={FILTERS} selectedIndex={filter} onChange={setFilter} />
        <EmptyState
          icon={{ ios: 'bell', android: 'notifications' }}
          title="Activity"
          message={`${FILTERS[filter]}: expenses, settlements, invites and friend requests will show here.`}
        />
      </Screen>
      <AddActions />
    </>
  );
}
