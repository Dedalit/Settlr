import type { BalancesSummaryResponse, FriendsResponse } from '@settlr/api-types';

import { fetchBalancesSummary, fetchFriends } from '@/features/api/endpoints';

import { balanceWidget } from './balance-widget';
import type { WidgetBalancesProps, WidgetEntry } from './model';
import { writeWidget } from './native';

jest.mock('@/features/api/endpoints', () => ({ fetchBalancesSummary: jest.fn(), fetchFriends: jest.fn() }));
jest.mock('./native', () => ({ hasWidget: () => true, writeWidget: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'it-IT' }] }));

const ASKED_AT = Date.UTC(2026, 11, 11, 12);
const SUMMARY: BalancesSummaryResponse = {
  owedToYou: 0,
  youOwe: 1234.5,
  net: -1234.5,
  people: [{ id: 4, name: 'Luca Romano', avatar: null, balance: -1234.5 }],
};

const friends = jest.mocked(fetchFriends);
const written = () => jest.mocked(writeWidget).mock.lastCall?.[0] as WidgetEntry[];
const shown = () => written()[0]!.props as WidgetBalancesProps;

beforeEach(() => {
  jest.useFakeTimers({ now: ASKED_AT });
  jest.mocked(fetchBalancesSummary).mockImplementation(async () => {
    // The app was frozen for two hours before it could read the answer.
    jest.setSystemTime(ASKED_AT + 2 * 60 * 60_000);
    return SUMMARY;
  });
  friends.mockResolvedValue({ friends: [{ id: 4 }], requests: [] } as unknown as FriendsResponse);
  balanceWidget.setPerson(null);
  balanceWidget.setPerson('alice');
});

afterEach(() => jest.useRealTimers());

it('formats for the device and links to friends', async () => {
  await balanceWidget.refresh();
  expect(shown().amount?.replace(/\s/g, ' ')).toBe('1234,50 €');
  expect(shown().people[0]?.url).toBe('settlr://friends/4');
});

it('never says the numbers are newer than the request', async () => {
  jest.setSystemTime(ASKED_AT);
  await balanceWidget.refresh();
  expect(shown().updatedAt).toBe(ASKED_AT);
  expect(written()[0]!.date).toEqual(new Date(ASKED_AT));
});

it('still shows the balances when the friends can’t be loaded', async () => {
  friends.mockRejectedValue(new Error('offline'));
  await balanceWidget.refresh();
  expect(shown().people).toHaveLength(1);
  expect(shown().people[0]).not.toHaveProperty('url');
});
