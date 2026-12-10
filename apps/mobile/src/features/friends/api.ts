import type {
  CreateFriendshipResponse,
  DeleteFriendshipResponse,
  UpdateFriendshipRequest,
  UpdateFriendshipResponse,
  UserSearchResponse,
} from '@settlr/api-types';

import { api } from '@/features/api/api';

// Fetchers for the friendship endpoints. The friends list and a friend's page use
// fetchFriends / fetchFriend and their keys in features/api/endpoints.ts.

/** Searches are kept apart from ['friends'] so balance changes don't refetch them. */
export const userSearchKeys = {
  all: ['users', 'search'] as const,
  query: (q: string) => ['users', 'search', q] as const,
};

export const searchUsers = (q: string, signal?: AbortSignal) =>
  api.get<UserSearchResponse>(`/api/users?q=${encodeURIComponent(q)}`, { signal });

// Changes. Never retried automatically (see features/query).

export const sendFriendRequest = (userId: number) =>
  api.post<CreateFriendshipResponse>('/api/friendships', { userId });
export const answerFriendRequest = (friendshipId: number, body: UpdateFriendshipRequest) =>
  api.patch<UpdateFriendshipResponse>(`/api/friendships/${friendshipId}`, body);
export const removeFriendship = (friendshipId: number) =>
  api.delete<DeleteFriendshipResponse>(`/api/friendships/${friendshipId}`);
