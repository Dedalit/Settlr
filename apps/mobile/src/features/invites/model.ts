// Who can be invited to a group, and who is already waiting for an answer. Pure functions.

export interface InvitableFriend {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
}

export interface PendingInvite {
  id: number;
  userId: number;
  name: string;
  createdAt: number | null;
}

export interface InviteListsInput {
  friends: readonly InvitableFriend[];
  memberIds: ReadonlySet<number>;
  pending: readonly PendingInvite[];
  /** Friends invited while the sheet is open (shown as "Invited" in place). */
  justInvited: ReadonlySet<number>;
  /** Search text; matches the name or the username. */
  query: string;
}

export interface InviteLists {
  /** Friends who aren't in the group. */
  notMembers: InvitableFriend[];
  /** Friends who can be invited, plus the ones just invited (they keep their row). */
  invitable: InvitableFriend[];
  /** `invitable` filtered by the search. */
  shown: InvitableFriend[];
  /** Invitations of the group still waiting for an answer, except the ones just sent. */
  waiting: PendingInvite[];
}

/** Each person shows once: either as a friend to invite (or just invited) or as waiting. */
export function inviteLists({ friends, memberIds, pending, justInvited, query }: InviteListsInput): InviteLists {
  const pendingIds = new Set(pending.map((invite) => invite.userId));
  const notMembers = friends.filter((friend) => !memberIds.has(friend.id));
  const invitable = notMembers.filter((friend) => !pendingIds.has(friend.id) || justInvited.has(friend.id));
  const waiting = pending.filter((invite) => !memberIds.has(invite.userId) && !justInvited.has(invite.userId));
  const search = query.trim().toLocaleLowerCase();
  const shown = search
    ? invitable.filter(
        (friend) =>
          friend.name.toLocaleLowerCase().includes(search) ||
          (friend.username ?? '').toLocaleLowerCase().includes(search.replace(/^@/, '')),
      )
    : invitable;
  return { notMembers, invitable, shown, waiting };
}
