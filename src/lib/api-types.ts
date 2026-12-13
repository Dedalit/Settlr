// JSON shapes of the /api/* endpoints, shared by the website's handlers and the mobile app
// (apps/mobile imports this file as `@settlr/api-types`).
//
// Types only and no imports: the app reads this file from outside its own project and must
// never bundle it. Money values are euros as JSON numbers (the app converts them to cents).
// Dates are ISO 8601 strings. API changes are additive: add fields, don't rename or remove them.

// ---------------------------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------------------------

/**
 * Error codes the API sends in `code`. Mirrors ApiErrorCode in src/lib/http.ts (meanings are
 * there). Codes never change once released; new ones are added. Clients must cope with codes
 * they don't know yet. Receipt scanning has its own codes (src/lib/receipts.ts).
 */
export type ApiErrorCode =
  | "invalid_json"
  | "validation_failed"
  | "unauthorized"
  | "auth_failed"
  | "reauthentication_required"
  | "not_a_member"
  | "not_found"
  | "method_not_allowed"
  | "already_settled"
  | "request_exists"
  | "already_member"
  | "invite_pending"
  | "not_friends"
  | "outstanding_balance"
  | "client_id_conflict"
  | "update_required"
  | "server_error"
  | "delete_failed"
  | "auth_unavailable";

/** Body of every error response (4xx/5xx). `message` is written for people. */
export interface ApiErrorBody {
  success: false;
  code: ApiErrorCode;
  message: string;
}

/** Body of a successful change that returns nothing else. */
export interface ApiOk {
  success: true;
}

/** A user as shown next to an expense or a settlement. */
export interface ApiUserName {
  id: number;
  name: string;
}

export type ActivityEventType =
  | "expense_added"
  | "settlement"
  | "member_joined"
  | "member_removed"
  | "group_created"
  | "group_renamed";

export type NotificationType =
  | "friend_request"
  | "friend_request_accepted"
  | "group_invite"
  | "group_invite_accepted"
  /** Someone added an expense you're part of (created by the database with the splits). */
  | "expense_added";

/**
 * Expense categories. Mirrors RECEIPT_CATEGORIES in src/lib/receipts.ts (receipt scanning returns
 * one of these). Older expenses can have other values, `""` or null, so read `category` as a string.
 */
export type ExpenseCategory =
  | "food"
  | "groceries"
  | "transport"
  | "travel"
  | "accommodation"
  | "entertainment"
  | "shopping"
  | "utilities"
  | "rent"
  | "health"
  | "other";

/** Group types offered when creating a group. Older groups can have other values. */
export type GroupType = "trip" | "roommates" | "event" | "other";

// ---------------------------------------------------------------------------------------------
// GET /api/app/config (public)
// ---------------------------------------------------------------------------------------------

export interface AppConfigResponse {
  minimumVersion: { ios: string; android: string };
}

// ---------------------------------------------------------------------------------------------
// /api/account
// ---------------------------------------------------------------------------------------------

export interface AccountUser {
  id: number;
  full_name: string | null;
  username: string | null;
  email: string;
  phone: string | null;
  avatar_url: string | null;
}

/** GET /api/account */
export interface AccountResponse {
  success: true;
  user: AccountUser;
}

/** PATCH /api/account */
export interface UpdateAccountRequest {
  name: string;
}
export type UpdateAccountResponse = ApiOk;

// ---------------------------------------------------------------------------------------------
// GET /api/activity
// ---------------------------------------------------------------------------------------------

export interface ActivityItem {
  /** Activity log rows: the numeric id as a string. Notifications: "n-<id>". */
  id: string;
  type: ActivityEventType | NotificationType | (string & {});
  group: string | null;
  actor: string;
  /** Ready-made English sentence without the actor, e.g. "added expense: Dinner — €12.00". */
  action: string;
  amount: number | null;
  time: string;
  // The ids below are always sent; optional only because an API deployed before they were added
  // leaves them out.
  /** The group it's about, for a link: only while you're a member of it, otherwise null. */
  groupId?: number | null;
  /** The user id of `actor`. Can be yourself, or someone who isn't your friend. */
  actorId?: number | null;
  /**
   * The friend whose page to open. Only on friend_request and friend_request_accepted, and only
   * while that person is an accepted friend; otherwise null.
   */
  friendId?: number | null;
}

export interface ActivityResponse {
  activities: ActivityItem[];
}

// ---------------------------------------------------------------------------------------------
// GET /api/dashboard
// ---------------------------------------------------------------------------------------------

export interface DashboardStats {
  totalBalance: number;
  youOwe: number;
  owedToYou: number;
  pendingSettls: number;
}

export interface DashboardResponse {
  stats: DashboardStats;
  /** Seven entries, Monday first. `name` is a short weekday label. */
  weeklySpending: { name: string; amount: number }[];
  categorySpending: { name: string; value: number }[];
  /** `name` is a short month label. */
  monthlyOverview: { name: string; total: number; settled: number }[];
  recentActivity: {
    name: string;
    description: string;
    time: string;
    kind: "paid" | "owed" | "settled";
  }[];
}

// ---------------------------------------------------------------------------------------------
// GET /api/balances/summary (the home-screen widget)
// ---------------------------------------------------------------------------------------------

export interface BalancesSummaryPerson {
  id: number;
  name: string;
  avatar: string | null;
  /** Positive: this person owes you. Negative: you owe them. */
  balance: number;
}

export interface BalancesSummaryResponse {
  /** At least 0. */
  owedToYou: number;
  /** At least 0. */
  youOwe: number;
  /** owedToYou minus youOwe (before rounding each). */
  net: number;
  /** The three people with the largest open balance, largest first. */
  people: BalancesSummaryPerson[];
}

// ---------------------------------------------------------------------------------------------
// POST /api/expenses
// ---------------------------------------------------------------------------------------------

export interface CreateExpenseRequest {
  description: string;
  amount: number;
  paidByUserId: number;
  /** Each participant's share; the amounts must add up to `amount`. */
  splits: { userId: number; amount: number }[];
  /** Either a group, or a friend (the API finds or creates the two-person group). */
  groupId?: number;
  friendId?: number;
  category?: ExpenseCategory | (string & {});
  imgUrl?: string;
  /**
   * Optional UUID made once per user action and resent on every retry: the same request with a
   * clientId this person already used returns the first expense instead of creating another one.
   * A changed request with that clientId gets 409 `client_id_conflict`: the first version was saved,
   * this one wasn't (send it with a new clientId to save it too).
   */
  clientId?: string;
}

export interface CreateExpenseResponse {
  success: true;
  expenseId: number;
}

// ---------------------------------------------------------------------------------------------
// /api/friends
// ---------------------------------------------------------------------------------------------

export interface Friend {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  /** The accepted friendship; removing the friend is DELETE /api/friendships/[friendship_id]. */
  friendship_id: number;
  /** Positive: the friend owes you. Negative: you owe the friend. */
  balance: number;
  settls: number;
  lastActive: string | null;
}

export interface FriendRequest {
  friendship_id: number;
  /** The requester's user id. */
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
}

/** GET /api/friends */
export interface FriendsResponse {
  friends: Friend[];
  requests: FriendRequest[];
}

export interface FriendTransaction {
  /** "e-<expense id>" or "s-<settlement id>". */
  id: string;
  kind: "expense" | "settlement";
  /** Group name, or "" when unknown. */
  group: string;
  description: string;
  amount: number;
  date: string;
  direction: "you-paid" | "you-owe" | "settled";
  // The fields below are always sent; optional only because an API deployed before they were added
  // leaves them out.
  /** Who paid the expense, or who paid the settlement: your id or the friend's. */
  payerId?: number;
  /** The whole expense (`amount` is one person's share of it). Null for settlements. */
  total?: number | null;
  /** The expense's category, null when it has none and for settlements (see ExpenseCategory). */
  category?: string | null;
}

/** GET /api/friends/[id] */
export interface FriendDetailResponse {
  friend: {
    id: number;
    name: string;
    avatar: string | null;
    username: string | null;
    /** Always sent, except by an API deployed before it was added. See Friend.friendship_id. */
    friendship_id?: number;
    balance: number;
  };
  /** The signed-in user, so a new expense with this friend can include them. */
  me: ApiUserName;
  transactions: FriendTransaction[];
}

// ---------------------------------------------------------------------------------------------
// /api/friendships
// ---------------------------------------------------------------------------------------------

/** POST /api/friendships */
export interface CreateFriendshipRequest {
  userId: number;
}
export interface CreateFriendshipResponse {
  success: true;
  friendshipId: number;
}

/** PATCH /api/friendships/[id] */
export interface UpdateFriendshipRequest {
  action: "accept" | "reject";
}
export type UpdateFriendshipResponse = ApiOk;

/** DELETE /api/friendships/[id] */
export type DeleteFriendshipResponse = ApiOk;

// ---------------------------------------------------------------------------------------------
// /api/groups
// ---------------------------------------------------------------------------------------------

export interface GroupSummary {
  id: number;
  name: string;
  image_url: string | null;
  type: GroupType | (string & {});
  members: number;
  /** Your balance in the group. Positive: you're owed. */
  balance: number;
  totalSettls: number;
  totalSpent: number;
  lastActive: string | null;
}

/** GET /api/groups */
export interface GroupsResponse {
  groups: GroupSummary[];
}

/** POST /api/groups */
export interface CreateGroupRequest {
  name: string;
  imageUrl?: string;
  /** Defaults to "other". */
  type?: GroupType | (string & {});
}
export interface CreateGroupResponse {
  success: true;
  group: { id: number; name: string };
}

export interface GroupMember {
  id: number;
  name: string;
  avatar: string | null;
  balance: number;
  /** Positive: this member owes you. Always 0 for yourself. */
  balanceWithYou: number;
}

export interface GroupExpense {
  id: number;
  description: string;
  amount: number;
  category: string | null;
  img_url: string | null;
  created_at: string;
  /** `{ id: 0, name: "Unknown" }` when the payer row is missing. */
  paid_by: ApiUserName;
  splits: { user_id: number; name: string; amount_owed: number }[];
  yourShare: number;
  paidByYou: boolean;
}

export interface GroupSettlement {
  id: number;
  created_at: string;
  payer: ApiUserName;
  payee: ApiUserName;
  amount: number;
  note: string | null;
}

/** GET /api/groups/[id] */
export interface GroupDetailResponse {
  group: {
    id: number;
    name: string;
    image_url: string | null;
    type: GroupType | (string & {});
    created_at: string;
    created_by: number | null;
    memberCount: number;
    totalSpent: number;
    balance: number;
  };
  members: GroupMember[];
  expenses: GroupExpense[];
  settlements: GroupSettlement[];
}

/** PATCH /api/groups/[id] (rename) */
export interface RenameGroupRequest {
  name: string;
}
export type RenameGroupResponse = ApiOk;

/** DELETE /api/groups/[id] (leave the group; fails while you have a balance in it) */
export type LeaveGroupResponse = ApiOk;

/** GET /api/groups/[id]/invites: pending invites of one group. */
export interface GroupPendingInvitesResponse {
  invites: { id: number; invitee_id: number; invitee_name: string; created_at: string }[];
}

/** POST /api/groups/[id]/invites */
export interface CreateGroupInviteRequest {
  userId: number;
}
export interface CreateGroupInviteResponse {
  success: true;
  inviteId: number;
}

export interface GroupInvite {
  id: number;
  group_id: number;
  group_name: string;
  inviter_id: number;
  inviter_name: string;
  created_at: string;
}

/** GET /api/groups/invites: invites waiting for the signed-in user. */
export interface MyGroupInvitesResponse {
  invites: GroupInvite[];
}

/** PATCH /api/groups/invites/[id] */
export interface AnswerGroupInviteRequest {
  action: "accept" | "decline";
}
export type AnswerGroupInviteResponse = ApiOk;

// ---------------------------------------------------------------------------------------------
// /api/notifications
// ---------------------------------------------------------------------------------------------

export interface AppNotification {
  id: number;
  type: NotificationType | (string & {});
  actor: string;
  actor_id: number;
  payload: Record<string, unknown>;
  read: boolean;
  created_at: string;
}

/** GET /api/notifications */
export interface NotificationsResponse {
  unread: number;
  notifications: AppNotification[];
}

/** PATCH /api/notifications (marks all as read) */
export type MarkNotificationsReadResponse = ApiOk;

// ---------------------------------------------------------------------------------------------
// POST /api/settlements
// ---------------------------------------------------------------------------------------------

export interface CreateSettlementRequest {
  /** The other person; the API works out who pays whom from the balance. */
  payeeId: number;
  /** Capped at the outstanding balance. */
  amount: number;
  /**
   * Settle inside this group only. Without it, the payment goes towards everything between the two
   * people: paying the whole balance settles every group they share, paying less goes to the largest
   * debts first.
   */
  groupId?: number | null;
  note?: string;
  /** Optional UUID made once per user action and resent on retries (see CreateExpenseRequest). */
  clientId?: string;
}

/** One settlement of a recorded payment. */
export interface RecordedSettlement {
  id: number;
  /** Null for what's left of older payments that were recorded without a group. */
  groupId: number | null;
  /** Above 0. */
  amount: number;
  /** Who pays in this group: your id or the other person's. */
  payerId: number;
}

export interface CreateSettlementResponse {
  success: true;
  /** The first of `settlements`. */
  settlementId: number;
  /**
   * What was recorded: one settlement, or one per group when settling without a `groupId`. In groups
   * where the debt goes the other way the other person pays, so add them up by `payerId` to get the
   * amount paid. Always sent; optional only because an API deployed before it was added leaves it out.
   */
  settlements?: RecordedSettlement[];
}

// ---------------------------------------------------------------------------------------------
// GET /api/settls
// ---------------------------------------------------------------------------------------------

export interface SettlTransaction {
  id: string;
  type: "owed-to-you" | "you-owe" | "settled";
  friend: string;
  group: string;
  description: string;
  amount: number;
  status: "pending" | "settled";
  date: string;
}

export interface SettlsResponse {
  owedToYou: number;
  youOwe: number;
  netBalance: number;
  /** Newest first, at most 50. */
  transactions: SettlTransaction[];
}

// ---------------------------------------------------------------------------------------------
// GET /api/users?q=
// ---------------------------------------------------------------------------------------------

export interface UserSearchResult {
  id: number;
  name: string;
  username: string | null;
  avatar: string | null;
  /** You already sent this person a friend request. */
  requestSent: boolean;
}

export interface UserSearchResponse {
  users: UserSearchResult[];
}

// ---------------------------------------------------------------------------------------------
// /api/auth/* (website only: form posts with session cookies; the app uses Supabase Auth directly)
// ---------------------------------------------------------------------------------------------

export interface WebAuthFormResponse {
  success: boolean;
  message: string;
}
