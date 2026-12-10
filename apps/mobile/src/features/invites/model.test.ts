import { type InvitableFriend, type PendingInvite, inviteLists } from './model';

const friend = (id: number, name: string, username: string | null = null): InvitableFriend => ({
  id,
  name,
  username,
  avatar: null,
});
const invite = (id: number, userId: number, name: string): PendingInvite => ({ id, userId, name, createdAt: null });

const friends = [friend(1, 'Ann', 'annie'), friend(2, 'Bea'), friend(3, 'Carl', 'carlito'), friend(4, 'Dan')];

describe('inviteLists', () => {
  it('leaves out members and lists earlier invitations as waiting', () => {
    const lists = inviteLists({
      friends,
      memberIds: new Set([2, 99]),
      pending: [invite(10, 3, 'Carl'), invite(11, 7, 'Not a friend')],
      justInvited: new Set(),
      query: '',
    });
    expect(lists.notMembers.map((f) => f.name)).toEqual(['Ann', 'Carl', 'Dan']);
    expect(lists.invitable.map((f) => f.name)).toEqual(['Ann', 'Dan']);
    expect(lists.waiting.map((i) => i.name)).toEqual(['Carl', 'Not a friend']);
  });

  it('keeps a friend invited during this visit in place, not twice', () => {
    const lists = inviteLists({
      friends,
      memberIds: new Set(),
      pending: [invite(10, 1, 'Ann')],
      justInvited: new Set([1]),
      query: '',
    });
    expect(lists.invitable.map((f) => f.name)).toEqual(['Ann', 'Bea', 'Carl', 'Dan']);
    expect(lists.waiting).toEqual([]);
  });

  it('drops an invitation once the person joined', () => {
    const lists = inviteLists({
      friends,
      memberIds: new Set([3]),
      pending: [invite(10, 3, 'Carl')],
      justInvited: new Set(),
      query: '',
    });
    expect(lists.waiting).toEqual([]);
  });

  it('searches names and usernames, ignoring case and a leading @', () => {
    const search = (query: string) =>
      inviteLists({ friends, memberIds: new Set(), pending: [], justInvited: new Set(), query }).shown.map((f) => f.name);
    expect(search('  an ')).toEqual(['Ann', 'Dan']);
    expect(search('@CARLI')).toEqual(['Carl']);
    expect(search('zzz')).toEqual([]);
  });
});
