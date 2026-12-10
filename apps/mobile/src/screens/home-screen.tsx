import { AddActions } from '@/components/add-actions';
import { Screen } from '@/components/screen';
import { EmptyState } from '@/components/states';

// Placeholder: stats, charts and recent activity come in Milestone 3.
export function HomeScreen() {
  return (
    <>
      <Screen title="Home" testID="home-screen">
        <EmptyState
          icon={{ ios: 'chart.pie', android: 'pie_chart' }}
          title="Your overview"
          message="Your balances, spending and recent activity will show here."
        />
      </Screen>
      <AddActions />
    </>
  );
}
