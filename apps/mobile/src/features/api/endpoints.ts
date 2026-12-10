import type {
  AccountResponse,
  ActivityResponse,
  AnswerGroupInviteRequest,
  AnswerGroupInviteResponse,
  BalancesSummaryResponse,
  CreateExpenseRequest,
  CreateExpenseResponse,
  CreateGroupRequest,
  CreateGroupResponse,
  DashboardResponse,
  FriendDetailResponse,
  FriendsResponse,
  GroupDetailResponse,
  GroupsResponse,
  LeaveGroupResponse,
  MyGroupInvitesResponse,
  RenameGroupRequest,
  RenameGroupResponse,
} from '@settlr/api-types';

import { api } from './api';

// Query keys and fetchers for the endpoints. Screens don't call these directly: they use the
// hooks in features/groups, features/expenses, ... which add the mapping to cents and the
// invalidation after changes.
//
// Keys are hierarchical: invalidating ['groups'] also refreshes every group and the invites.

export const queryKeys = {
  account: ['account'] as const,
  dashboard: ['dashboard'] as const,
  activity: ['activity'] as const,
  balancesSummary: ['balances', 'summary'] as const,
  groups: ['groups'] as const,
  groupList: ['groups', 'list'] as const,
  groupInvites: ['groups', 'invites'] as const,
  group: (id: number) => ['groups', 'detail', id] as const,
  friends: ['friends'] as const,
  friend: (id: number) => ['friends', id] as const,
};

export const fetchAccount = (signal?: AbortSignal) => api.get<AccountResponse>('/api/account', { signal });
export const fetchDashboard = (signal?: AbortSignal) => api.get<DashboardResponse>('/api/dashboard', { signal });
export const fetchActivity = (signal?: AbortSignal) => api.get<ActivityResponse>('/api/activity', { signal });
export const fetchBalancesSummary = (signal?: AbortSignal) =>
  api.get<BalancesSummaryResponse>('/api/balances/summary', { signal });
export const fetchGroups = (signal?: AbortSignal) => api.get<GroupsResponse>('/api/groups', { signal });
export const fetchGroupInvites = (signal?: AbortSignal) =>
  api.get<MyGroupInvitesResponse>('/api/groups/invites', { signal });
export const fetchGroup = (id: number, signal?: AbortSignal) =>
  api.get<GroupDetailResponse>(`/api/groups/${id}`, { signal });
export const fetchFriends = (signal?: AbortSignal) => api.get<FriendsResponse>('/api/friends', { signal });
export const fetchFriend = (id: number, signal?: AbortSignal) =>
  api.get<FriendDetailResponse>(`/api/friends/${id}`, { signal });

// Changes. Never retried automatically (see features/query).

export const createGroup = (body: CreateGroupRequest) => api.post<CreateGroupResponse>('/api/groups', body);
export const renameGroup = (id: number, body: RenameGroupRequest) =>
  api.patch<RenameGroupResponse>(`/api/groups/${id}`, body);
export const leaveGroup = (id: number) => api.delete<LeaveGroupResponse>(`/api/groups/${id}`);
export const answerGroupInvite = (id: number, body: AnswerGroupInviteRequest) =>
  api.patch<AnswerGroupInviteResponse>(`/api/groups/invites/${id}`, body);
export const createExpense = (body: CreateExpenseRequest) => api.post<CreateExpenseResponse>('/api/expenses', body);
