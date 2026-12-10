import { useCallback, useState } from 'react';

/**
 * Pull to refresh: `refreshing` is true only while a refresh the user asked for is running, not
 * during background refetches (those shouldn't show a spinner).
 */
export function useRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    refetch().finally(() => setRefreshing(false));
  }, [refetch]);
  return { refreshing, onRefresh };
}
