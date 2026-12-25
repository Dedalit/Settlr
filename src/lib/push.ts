// Push notifications for the mobile app, sent through the Expo push service.
//
// New rows in `notifications` start with push_state 'pending'. deliverPendingPushes() claims them in
// the database (two runs never get the same row), sends one message per device and records the result.
// It runs right after an API request that created notifications (sendPushesInBackground) and every
// 5 minutes from the cron trigger in src/worker.ts, which also picks up retries and interrupted runs.
// The rules (attempts, delays, what gets skipped) live in claim_push_notifications() and
// finish_push_notifications(), see supabase/migrations/20261214133348_push.sql.
//
// Push receipts aren't checked in v1. A ticket already tells us when Expo knows a device is gone
// (DeviceNotRegistered); receipts would add the cases that APNs/FCM report later. Tokens that stop
// working without that are removed when the app signs out, when the account is deleted, or when the
// person goes over 10 devices.

// @ts-ignore -- provided by the Workers runtime; its types (@cloudflare/workers-types) aren't installed.
import { env } from "cloudflare:workers";
import { getAdminClient } from "./supabase-admin";

const EXPO_SEND_URL = "https://exp.host/--/api/v2/push/send";
// Expo accepts at most 100 messages per request.
const EXPO_BATCH_SIZE = 100;
const CLAIM_LIMIT = 100;
// Bounds one run; anything left is picked up by the next one.
const MAX_ROUNDS = 5;
const REQUEST_TIMEOUT_MS = 10_000;

// ExponentPushToken[...] or ExpoPushToken[...]. Same rule as the push_tokens_token_format constraint.
const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[\x21-\x5a\x5e-\x7e]{1,200}\]$/;

export type PushPlatform = "ios" | "android";

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && EXPO_PUSH_TOKEN.test(value);
}

export function isPushPlatform(value: unknown): value is PushPlatform {
  return value === "ios" || value === "android";
}

// One row of claim_push_notifications().
export interface ClaimedNotification {
  notification_id: number;
  notification_type: string;
  attempt: number;
  recipient_id: number;
  actor_id: number | null;
  actor_name: string;
  group_id: number | null;
  group_name: string | null;
  expense_id: number | null;
  tokens: { token: string; platform: PushPlatform }[];
}

export interface PushContent {
  body: string;
  // Android notification channel; the app creates `social` and `expenses` at startup.
  channelId: "social" | "expenses";
  // Path the app opens when the notification is tapped.
  url: string;
  threadId?: string;
}

export interface ExpoPushMessage {
  to: string;
  body: string;
  sound: "default";
  priority: "high";
  channelId?: string;
  threadId?: string;
  data: { url: string; type: string; notificationId: number };
}

interface ExpoPushTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string; expoPushToken?: string };
}

export interface PushRunSummary {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  removedTokens: number;
}

interface PushEnv {
  EXPO_ACCESS_TOKEN?: string;
}

// Names and group names are chosen by users: one line, and short enough for a lock screen.
function clean(text: string | null | undefined, fallback: string, max = 60): string {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return fallback;
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

// The text shown on the lock screen: who and where, never amounts or descriptions.
// Returns null for types the app doesn't know, which are then skipped.
export function pushContent(n: ClaimedNotification): PushContent | null {
  const actor = clean(n.actor_name, "Someone", 40);
  const group = clean(n.group_name, "a group");
  const groupUrl = n.group_id != null ? `/groups/${n.group_id}` : "/activity";
  const threadId = n.group_id != null ? `group-${n.group_id}` : undefined;

  switch (n.notification_type) {
    case "friend_request":
      return { body: `${actor} sent you a friend request`, channelId: "social", url: "/friends", threadId: "friends" };
    case "friend_request_accepted":
      return {
        body: `${actor} accepted your friend request`,
        channelId: "social",
        url: n.actor_id != null ? `/friends/${n.actor_id}` : "/friends",
        threadId: "friends",
      };
    case "group_invite":
      // Not a member yet, so the invite list rather than the group.
      return { body: `${actor} invited you to ${group}`, channelId: "social", url: "/groups", threadId };
    case "group_invite_accepted":
      return { body: `${actor} joined ${group}`, channelId: "social", url: groupUrl, threadId };
    case "expense_added":
      return { body: `${actor} added an expense in ${group}`, channelId: "expenses", url: groupUrl, threadId };
    default:
      return null;
  }
}

function buildMessage(n: ClaimedNotification, content: PushContent, device: ClaimedNotification["tokens"][number]): ExpoPushMessage {
  return {
    to: device.token,
    body: content.body,
    sound: "default",
    priority: "high",
    ...(device.platform === "android" ? { channelId: content.channelId } : {}),
    ...(content.threadId ? { threadId: content.threadId } : {}),
    data: { url: content.url, type: n.notification_type, notificationId: n.notification_id },
  };
}

// Sends one batch. Returns the tickets in message order, or null if the whole request failed
// (network, 429, 5xx, bad access token...). Never logs tokens or message text.
async function sendBatch(messages: ExpoPushMessage[], accessToken: string): Promise<ExpoPushTicket[] | null> {
  try {
    const response = await fetch(EXPO_SEND_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        // Enhanced push security: Expo rejects sends without this once it's turned on.
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    let json: { data?: unknown; errors?: { code?: string }[] } | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      // handled below
    }
    if (!response.ok || !json || json.errors?.length) {
      const codes = json?.errors?.map((e) => e.code).join(", ");
      console.error(`Expo push request failed: HTTP ${response.status}${codes ? ` (${codes})` : ""}`);
      return null;
    }
    if (!Array.isArray(json.data) || json.data.length !== messages.length) {
      console.error("Expo push request returned an unexpected number of tickets");
      return null;
    }
    return json.data as ExpoPushTicket[];
  } catch (err) {
    console.error("Expo push request failed:", err instanceof Error ? err.name : "unknown error");
    return null;
  }
}

interface Outcome {
  sent: number[];
  failed: number[];
  skipped: number[];
  deadTokens: string[];
}

// Sends the claimed notifications and sorts them by result:
//   sent     at least one device accepted (retrying would repeat it on that device)
//   skipped  unknown type, no devices, or every device is unregistered
//   failed   nothing accepted and at least one device may work later
export async function sendClaimed(rows: ClaimedNotification[], accessToken: string): Promise<Outcome> {
  const outcome: Outcome = { sent: [], failed: [], skipped: [], deadTokens: [] };
  const messages: ExpoPushMessage[] = [];
  const owners: number[] = [];

  for (const n of rows) {
    const content = pushContent(n);
    const devices = (Array.isArray(n.tokens) ? n.tokens : []).filter((d) => isExpoPushToken(d?.token));
    if (!content || devices.length === 0) {
      outcome.skipped.push(n.notification_id);
      continue;
    }
    for (const device of devices) {
      messages.push(buildMessage(n, content, device));
      owners.push(n.notification_id);
    }
  }

  const accepted = new Set<number>();
  const retry = new Set<number>();
  const dead = new Set<string>();

  for (let start = 0; start < messages.length; start += EXPO_BATCH_SIZE) {
    const batch = messages.slice(start, start + EXPO_BATCH_SIZE);
    const tickets = await sendBatch(batch, accessToken);
    batch.forEach((message, i) => {
      const id = owners[start + i];
      const ticket = tickets?.[i];
      if (ticket?.status === "ok") {
        accepted.add(id);
      } else if (ticket?.details?.error === "DeviceNotRegistered") {
        dead.add(message.to);
      } else {
        if (ticket) console.error(`Expo push ticket error: ${ticket.details?.error ?? "unknown"}`);
        retry.add(id);
      }
    });
  }

  const claimedForSending = new Set(owners);
  for (const id of claimedForSending) {
    if (accepted.has(id)) outcome.sent.push(id);
    else if (retry.has(id)) outcome.failed.push(id);
    else outcome.skipped.push(id);
  }
  outcome.deadTokens = [...dead];
  return outcome;
}

let warnedMissingSecrets = false;

// Sends every pending push notification. Never throws: it runs after the response or from the cron.
export async function deliverPendingPushes(): Promise<PushRunSummary> {
  const summary: PushRunSummary = { claimed: 0, sent: 0, failed: 0, skipped: 0, removedTokens: 0 };
  const admin = getAdminClient();
  const accessToken = (env as unknown as PushEnv | undefined)?.EXPO_ACCESS_TOKEN?.trim();
  if (!admin || !accessToken) {
    // Nothing is claimed, so notifications wait (up to a day) until the secrets are set.
    if (!warnedMissingSecrets) {
      console.warn("Push notifications are off: set the SUPABASE_SECRET_KEY and EXPO_ACCESS_TOKEN secrets");
      warnedMissingSecrets = true;
    }
    return summary;
  }

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const { data, error } = await admin.rpc("claim_push_notifications", { p_limit: CLAIM_LIMIT });
      if (error) {
        console.error("claim_push_notifications failed:", error.message);
        break;
      }
      const rows = (data ?? []) as ClaimedNotification[];
      if (rows.length === 0) break;
      summary.claimed += rows.length;

      const outcome = await sendClaimed(rows, accessToken);
      const results = {
        p_sent: outcome.sent,
        p_failed: outcome.failed,
        p_skipped: outcome.skipped,
        p_dead_tokens: outcome.deadTokens,
      };
      // If this fails twice the rows stay in `sending`; the sweeper takes them again after 5 minutes,
      // which can repeat a push that did go out.
      let finish = await admin.rpc("finish_push_notifications", results);
      if (finish.error) finish = await admin.rpc("finish_push_notifications", results);
      if (finish.error) {
        console.error("finish_push_notifications failed:", finish.error.message);
        break;
      }
      summary.sent += outcome.sent.length;
      summary.failed += outcome.failed.length;
      summary.skipped += outcome.skipped.length;
      summary.removedTokens += outcome.deadTokens.length;

      if (rows.length < CLAIM_LIMIT) break;
    }
  } catch (err) {
    console.error("Push delivery failed:", err instanceof Error ? err.message : err);
  }
  return summary;
}

// Call after creating notifications in an API handler. Sending happens after the response is
// returned; the cron sweeper covers anything this misses.
export function sendPushesInBackground(locals: App.Locals): void {
  const task = deliverPendingPushes().then(() => undefined);
  const context = (locals as { cfContext?: { waitUntil(promise: Promise<unknown>): void } }).cfContext;
  context?.waitUntil(task);
}
