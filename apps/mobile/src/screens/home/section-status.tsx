import { ActivityIndicator } from 'react-native';

import { ListRow } from '@/components/section';
import type { QueryStatusLike } from '@/components/states';
import { errorMessage } from '@/features/api/errors';
import { useTheme } from '@/theme';

/**
 * One row inside a Section for a part of the screen whose data isn't there: loading, offline or
 * failed (tap to try again). Renders nothing once there is data.
 */
export function SectionStatus({ query, subject, testID }: { query: QueryStatusLike; subject: string; testID?: string }) {
  const { colors } = useTheme();
  if (query.data !== undefined) return null;
  if (query.status === 'pending' && query.fetchStatus === 'paused') {
    return <ListRow title="You're offline" subtitle={`Connect to the internet to see ${subject}.`} testID={testID} />;
  }
  if (query.status === 'pending') {
    return (
      <ListRow
        title={`Loading ${subject}`}
        leading={<ActivityIndicator color={colors.secondaryText as string} />}
        testID={testID}
      />
    );
  }
  return (
    <ListRow
      title={`Couldn't load ${subject}`}
      subtitle={`${errorMessage(query.error)} Tap to try again.`}
      onPress={() => void query.refetch()}
      disabled={query.isFetching}
      chevron={false}
      accessibilityHint="Tries again"
      testID={testID}
    />
  );
}
