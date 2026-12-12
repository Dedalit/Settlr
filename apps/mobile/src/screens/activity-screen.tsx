import { useIsFocused } from 'expo-router';
import { useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { AddActions } from '@/components/add-actions';
import { Screen } from '@/components/screen';
import { Section } from '@/components/section';
import { SelectRow } from '@/components/select-row';
import { EmptyState, QueryFallback, StaleDataNotice } from '@/components/states';
import { useActivityFeed, useMarkReadWhileViewing } from '@/features/activity/hooks';
import {
  ACTIVITY_FILTERS,
  countText,
  type ActivityFilter,
  filterEntries,
  filterOption,
  groupByDay,
} from '@/features/activity/model';
import { useMoney } from '@/features/money';
import { useClearDeliveredWhileViewing } from '@/features/notifications/use-device-notifications';
import { useRefresh } from '@/features/query/use-refresh';

import { ActivityRow } from './activity/activity-row';
import { FILTER_ICONS } from './activity/filters';

export function ActivityScreen() {
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const { locale } = useMoney();
  const feed = useActivityFeed();
  const { refreshing, onRefresh } = useRefresh(feed.refetch);
  // Viewing the tab marks your notifications as read (and clears the tab's badge).
  const viewing = useIsFocused();
  useMarkReadWhileViewing(viewing);
  useClearDeliveredWhileViewing(viewing);

  const option = filterOption(filter);
  const shown = useMemo(() => (feed.entries ? filterEntries(feed.entries, filter) : undefined), [feed.entries, filter]);
  const days = useMemo(() => (shown ? groupByDay(shown, locale) : undefined), [shown, locale]);

  function choose(id: string) {
    const next = ACTIVITY_FILTERS.find((item) => item.id === id);
    if (!next) return;
    setFilter(next.id);
    if (feed.entries) {
      const count = filterEntries(feed.entries, next.id).length;
      AccessibilityInfo.announceForAccessibility(`${next.title}: ${countText(count, next.id)}`);
    }
  }

  return (
    <>
      <Screen title="Activity" testID="activity-screen" refreshing={refreshing} onRefresh={onRefresh}>
        <Section footer={shown && shown.length > 0 ? countText(shown.length, filter) : undefined}>
          <SelectRow
            label="Show"
            options={ACTIVITY_FILTERS.map((item) => ({ id: item.id, title: item.title, ...FILTER_ICONS[item.id] }))}
            selectedId={filter}
            onSelect={choose}
            testID="activity-filter"
          />
        </Section>

        {days === undefined ? (
          <QueryFallback query={feed.query} subject="your activity" loadingLabel="Loading your activity" />
        ) : days.length === 0 ? (
          <EmptyState
            icon={{ ios: 'bell', android: 'notifications' }}
            title={option.emptyTitle}
            message={option.emptyMessage}
          />
        ) : (
          days.map((day) => (
            <Section key={day.key} title={day.title}>
              {day.entries.map((entry) => (
                <ActivityRow key={entry.key} entry={entry} />
              ))}
            </Section>
          ))
        )}
        <StaleDataNotice query={feed.query} />
      </Screen>
      <AddActions />
    </>
  );
}
