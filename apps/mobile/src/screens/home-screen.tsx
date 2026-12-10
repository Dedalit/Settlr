import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AddActions } from '@/components/add-actions';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState, QueryFallback, StaleDataNotice } from '@/components/states';
import { useActivityFeed } from '@/features/activity/hooks';
import { useBalancesSummary, useDashboard, useFriendIds } from '@/features/dashboard/hooks';
import { type Dashboard, weekTotal } from '@/features/dashboard/model';
import { useRefresh } from '@/features/query/use-refresh';
import { spacing, useIsWide } from '@/theme';

import { ActivityRow } from './activity/activity-row';
import { CategoryChart, MonthsChart, WeekChart } from './home/home-charts';
import { PeopleSection } from './home/people-section';
import { SectionStatus } from './home/section-status';
import { StatTiles } from './home/stat-tiles';

/** Entries in the "Recent activity" list; the rest is on the Activity tab. */
const RECENT_COUNT = 5;

/** In wide windows the two columns together get at most this wide (centred). */
const WIDE_MAX_WIDTH = 1040;

export function HomeScreen() {
  const wide = useIsWide();
  const dashboard = useDashboard();
  const summary = useBalancesSummary();
  const friendIds = useFriendIds();
  const feed = useActivityFeed();
  const { refreshing, onRefresh } = useRefresh(() =>
    Promise.all([dashboard.refetch(), summary.refetch(), friendIds.refetch(), feed.refetch()]),
  );
  const data = dashboard.data;

  let body;
  if (!data) {
    body = <QueryFallback query={dashboard} subject="your overview" loadingLabel="Loading your overview" />;
  } else if (isBrandNew(data) && summary.data?.people.length === 0 && feed.entries?.length === 0) {
    body = <Welcome />;
  } else {
    const people = summary.data ? (
      <PeopleSection people={summary.data.people} friendIds={friendIds.data} />
    ) : (
      <Section title="Open balances">
        <SectionStatus query={summary} subject="your balances" />
      </Section>
    );
    const charts = (
      <>
        <WeekChart week={data.week} />
        <CategoryChart categories={data.categories} />
        <MonthsChart months={data.months} />
      </>
    );
    const recent = <RecentActivity feed={feed} />;

    body = wide ? (
      <>
        <StatTiles stats={data.stats} />
        <View style={styles.columns}>
          <View style={styles.column}>{charts}</View>
          <View style={styles.column}>
            {people}
            {recent}
          </View>
        </View>
      </>
    ) : (
      <>
        <StatTiles stats={data.stats} />
        {people}
        {charts}
        {recent}
      </>
    );
  }

  return (
    <>
      <Screen
        title="Home"
        testID="home-screen"
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentStyle={wide ? styles.wideContent : undefined}
      >
        {body}
        <StaleDataNotice query={dashboard} />
      </Screen>
      <AddActions />
    </>
  );
}

function RecentActivity({ feed }: { feed: ReturnType<typeof useActivityFeed> }) {
  const router = useRouter();
  const entries = feed.entries?.slice(0, RECENT_COUNT);
  return (
    <Section title="Recent activity">
      {entries === undefined ? <SectionStatus query={feed.query} subject="your activity" /> : null}
      {entries?.length === 0 ? (
        <ListRow title="No activity yet" subtitle="Expenses and settlements in your groups will show here." />
      ) : null}
      {entries?.map((entry) => <ActivityRow key={entry.key} entry={entry} when="relative" />)}
      {entries && entries.length > 0 ? (
        <ListRow
          title="See all activity"
          onPress={() => router.navigate('/(app)/(activity)/activity')}
          accessibilityHint="Opens the Activity tab"
          testID="home-see-all-activity"
        />
      ) : null}
    </Section>
  );
}

/** Nothing to show yet: no balances, no spending, no activity. */
function Welcome() {
  const router = useRouter();
  return (
    <EmptyState
      icon={{ ios: 'chart.pie', android: 'pie_chart' }}
      title="Welcome to Settlr"
      message="Create a group for a trip, your home or an event and add what you spend together. Your balances and spending will show here."
      actionTitle="Create a group"
      onAction={() => router.push('/create-group')}
    />
  );
}

function isBrandNew(data: Dashboard): boolean {
  const { stats } = data;
  return (
    stats.owedToYou === 0 &&
    stats.youOwe === 0 &&
    stats.net === 0 &&
    stats.pendingShares === 0 &&
    weekTotal(data.week) === 0 &&
    data.categories.length === 0 &&
    data.months.every((month) => month.total === 0 && month.settled === 0)
  );
}

const styles = StyleSheet.create({
  wideContent: { maxWidth: WIDE_MAX_WIDTH },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xl },
  // Each column stacks its cards with the screen's spacing.
  column: { flex: 1, minWidth: 0, gap: spacing.xl },
});
