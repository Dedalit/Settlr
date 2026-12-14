import { useQuery } from '@tanstack/react-query';

import { fetchAccount, queryKeys } from '@/features/api/endpoints';

/**
 * The signed-in user's Settlr profile (numeric id and name). The id never changes during a
 * session, so it isn't refetched in the background; sign-out clears the cache.
 */
export function useMe() {
  return useQuery({
    queryKey: queryKeys.account,
    queryFn: ({ signal }) => fetchAccount(signal),
    select: (response) => response.user,
    staleTime: 5 * 60_000,
  });
}

/** The signed-in user's numeric id, or null while it loads. */
export function useMyId(): number | null {
  return useMe().data?.id ?? null;
}
