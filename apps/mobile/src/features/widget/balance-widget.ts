import { getLocales } from 'expo-localization';

import { fetchBalancesSummary, fetchFriends } from '@/features/api/endpoints';
import { formatMoney } from '@/features/money/money';

import { balancesTimeline, type WidgetEntry } from './model';
import { hasWidget, writeWidget } from './native';
import { createWidgetSync } from './sync';

/** The home screen widget (iOS). Safe to call anywhere: it never throws and never blocks. */
export const balanceWidget = createWidgetSync({ available: hasWidget, write: writeWidget, load: loadEntries });

// Not through the query cache: the widget's request must not hold up the screens' refetches.
async function loadEntries(signal: AbortSignal): Promise<WidgetEntry[]> {
  // Taken before asking: iOS can freeze the app halfway, and the numbers never claim to be newer
  // than they are.
  const askedAt = Date.now();
  const [summary, friends] = await Promise.all([
    fetchBalancesSummary(signal),
    // Open balances also come from groups shared with people who aren't friends and have no page.
    // If the friends can't be loaded, tapping a person just opens the app.
    fetchFriends(signal).catch(() => null),
  ]);
  const friendIds = new Set(friends?.friends.map((friend) => friend.id));
  const locale = getLocales()[0]?.languageTag ?? 'en-US';
  return balancesTimeline({ summary, friendIds }, askedAt, (cents) => formatMoney(cents, { locale }));
}
