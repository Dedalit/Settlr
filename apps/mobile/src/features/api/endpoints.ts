import type {
  AccountResponse,
  ActivityResponse,
  DashboardResponse,
  FriendDetailResponse,
  FriendsResponse,
  GroupDetailResponse,
  GroupsResponse,
} from '@settlr/api-types';

import { api } from './api';

// Query keys and fetchers for the read endpoints. Screens use these with useQuery, e.g.
// useQuery({ queryKey: queryKeys.groups, queryFn: ({ signal }) => fetchGroups(signal) }).

export const queryKeys = {
  account: ['account'] as const,
  dashboard: ['dashboard'] as const,
  activity: ['activity'] as const,
  groups: ['groups'] as const,
  group: (id: number) => ['groups', id] as const,
  friends: ['friends'] as const,
  friend: (id: number) => ['friends', id] as const,
};

export const fetchAccount = (signal?: AbortSignal) => api.get<AccountResponse>('/api/account', { signal });
export const fetchDashboard = (signal?: AbortSignal) => api.get<DashboardResponse>('/api/dashboard', { signal });
export const fetchActivity = (signal?: AbortSignal) => api.get<ActivityResponse>('/api/activity', { signal });
export const fetchGroups = (signal?: AbortSignal) => api.get<GroupsResponse>('/api/groups', { signal });
export const fetchGroup = (id: number, signal?: AbortSignal) =>
  api.get<GroupDetailResponse>(`/api/groups/${id}`, { signal });
export const fetchFriends = (signal?: AbortSignal) => api.get<FriendsResponse>('/api/friends', { signal });
export const fetchFriend = (id: number, signal?: AbortSignal) =>
  api.get<FriendDetailResponse>(`/api/friends/${id}`, { signal });
