// JSON responses for the /api/* handlers.
//
// Every error body is { success: false, code, message }. `message` is for people (the web shows it
// as is); `code` is for programs (the app branches on it) and never changes once released, so add
// new codes rather than renaming old ones. The list below is mirrored by ApiErrorCode in
// src/lib/api-types.ts. Receipt scanning has its own codes (ReceiptScanErrorCode in src/lib/receipts.ts).
export type ApiErrorCode =
  // 400: the body isn't JSON
  | "invalid_json"
  // 400: a field is missing or wrong (the message says which)
  | "validation_failed"
  // 401: no session, or the session/token is invalid or expired
  | "unauthorized"
  // 400/401 on /api/auth/*: Supabase Auth refused the request (wrong password, expired link, …)
  | "auth_failed"
  // 403: a recent sign-in is required (account deletion)
  | "reauthentication_required"
  // 403: the caller isn't a member of the group
  | "not_a_member"
  // 404: doesn't exist, or the caller can't see it
  | "not_found"
  // 405: wrong HTTP method
  | "method_not_allowed"
  // 400: settling up with someone you have no balance with
  | "already_settled"
  // 400: a friend request between the two people already exists
  | "request_exists"
  // 400: inviting someone who is already in the group
  | "already_member"
  // 400: inviting someone who already has a pending invite to the group
  | "invite_pending"
  // 400: inviting someone who isn't an accepted friend
  | "not_friends"
  // 400: leaving a group while you still have a balance in it
  | "outstanding_balance"
  // 409: the clientId was already used for a request with other contents (or one this account can no
  // longer see). The first version was saved; this one wasn't. See src/lib/request-hash.ts
  | "client_id_conflict"
  // 426: the app is older than the minimum version (src/lib/app-version.ts)
  | "update_required"
  // 500: something failed on our side
  | "server_error"
  // 500: account deletion failed
  | "delete_failed"
  // 503: Supabase Auth couldn't be reached to check the session
  | "auth_unavailable";

// JSON.stringify(body) with Content-Type: application/json. Other headers in `init` are kept.
export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { ...init, headers });
}

export function jsonError(status: number, code: ApiErrorCode, message: string, headers?: HeadersInit): Response {
  return json({ success: false, code, message }, { status, headers });
}

// The usual answers, with the messages the handlers have always sent.
export const unauthorized = () => jsonError(401, "unauthorized", "Unauthorized");
export const invalidJson = () => jsonError(400, "invalid_json", "Invalid JSON");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The optional `clientId` of a create request: a UUID the app makes once per user action and resends
// on every retry, so a retried request returns the first result instead of creating a second row.
//   undefined -> not sent (or null): no replay protection
//   null      -> sent but not a UUID: answer 400
//   string    -> the UUID in lowercase
export function parseClientId(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return undefined;
  return typeof value === "string" && UUID.test(value.trim()) ? value.trim().toLowerCase() : null;
}

export const invalidClientId = () => jsonError(400, "validation_failed", "clientId must be a UUID");
