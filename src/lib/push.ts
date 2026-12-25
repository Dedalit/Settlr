// Push notifications for the mobile app, sent through the Expo push service.
//
// New rows in `notifications` start with push_state 'pending'. deliverPendingPushes() claims them in
// the database (two runs never get the same row), sends one message per device and records the result.
// It runs right after an API request that created notifications (sendPushesInBackground) and every
// 5 minutes from the cron trigger in src/worker.ts (sweepPendingPushes), which also picks up retries,
// interrupted runs and anything a request's small run left.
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
const REQUEST_TIMEOUT_MS = 10_000;
// Expo refuses more than 600 messages per second for the whole project. A run starts at most
// 5 requests (500 messages) at once, and the next ones at least this much later. The extra 250 ms is
// for requests that arrive closer together than they left. Workers also allow only 6 at a time.
const PARALLEL_SENDS = 5;
const SEND_INTERVAL_MS = 1_250;
// register_push_token() keeps at most 10 devices per person.
const MAX_DEVICES = 10;
// claim_push_notifications() never returns more than this.
const MAX_CLAIM = 500;
// Per round, besides the sends: the claim, the finish, and a second try of the finish.
const ROUND_OVERHEAD = 3;

// Which Cloudflare plan the Worker runs on. Workers Free allows 50 subrequests (fetches) and 10 ms of
// CPU per invocation, Workers Paid 10,000 and 30 seconds, and a run is cut off when it goes over.
// Set this to true on Paid: the cron then sends 10,000 notifications in one run instead of eight, but
// a run that is cut off can then repeat up to 500 of them instead of 100.
const WORKERS_PAID: boolean = false;

interface PushRunLimits {
  // Every fetch of the run counts, whatever its result.
  subrequests: number;
  // Most notifications claimed at once. They are sent again if the run is cut off before recording them.
  claim: number;
  // No new round starts once this many messages have been sent (CPU: about 5 ms per 1,000).
  messages: number;
  // No new round starts after this, and no new send after sendUntilMs (measured from the run's start).
  roundUntilMs: number;
  sendUntilMs: number;
}

// Anything a run leaves is picked up by the next one.
// The cron has the invocation to itself (on Free, 2 subrequests stay spare). It may take 15 minutes but
// stays under 5, so two cron runs don't overlap and a claim never expires while its messages are still
// going out.
const CRON_RUN: PushRunLimits = {
  ...(WORKERS_PAID
    ? { subrequests: 1_000, claim: MAX_CLAIM, messages: Infinity }
    : { subrequests: 48, claim: 100, messages: 1_500 }),
  roundUntilMs: 120_000,
  sendUntilMs: 230_000,
};
// After an API request: the request's own queries count towards the same limit, and Cloudflare stops
// waitUntil() 30 seconds after the response. The last send ends within 20 seconds, which leaves 10 to
// record the result.
const REQUEST_RUN: PushRunLimits = { subrequests: 14, claim: 50, messages: 500, roundUntilMs: 5_000, sendUntilMs: 10_000 };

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
  // Expo refused or didn't answer a whole group of parallel requests: it is down or refusing us.
  expoDown: boolean;
}

// The limits of one run and what it has used so far.
class PushRun {
  private readonly startedAt = Date.now();
  private used = 0;
  private messages = 0;
  private lastSendAt = -Infinity;

  constructor(private readonly limits: PushRunLimits) {}

  // Call before every fetch.
  count(fetches = 1): void {
    this.used += fetches;
  }

  countMessages(messages: number): void {
    this.messages += messages;
  }

  private get subrequestsLeft(): number {
    return this.limits.subrequests - this.used;
  }

  // How many notifications the next round may claim: few enough to send them all even if everybody has
  // the maximum number of devices. 0 when the run is over.
  nextClaim(): number {
    if (Date.now() - this.startedAt > this.limits.roundUntilMs || this.messages >= this.limits.messages) return 0;
    const sends = this.subrequestsLeft - ROUND_OVERHEAD;
    const fits = Math.floor((sends * EXPO_BATCH_SIZE) / MAX_DEVICES);
    return Math.max(0, Math.min(fits, this.limits.claim));
  }

  // Waits until the next group of requests may start. Returns how many, 0 when there's no room left.
  async nextSends(wanted: number): Promise<number> {
    const wait = this.lastSendAt + SEND_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (Date.now() - this.startedAt > this.limits.sendUntilMs) return 0;
    // 2: the finish and its second try.
    const allowed = Math.max(0, Math.min(wanted, PARALLEL_SENDS, this.subrequestsLeft - 2));
    this.lastSendAt = Date.now();
    this.count(allowed);
    return allowed;
  }
}

// Sends the claimed notifications and sorts them by result:
//   sent     at least one device accepted (retrying would repeat it on that device)
//   skipped  unknown type, no devices, or every device is unregistered
//   failed   nothing accepted and at least one device may work later, or the run had no room to send it
async function sendClaimed(rows: ClaimedNotification[], accessToken: string, run: PushRun): Promise<Outcome> {
  const outcome: Outcome = { sent: [], failed: [], skipped: [], deadTokens: [], expoDown: false };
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

  const batches: number[] = [];
  for (let start = 0; start < messages.length; start += EXPO_BATCH_SIZE) batches.push(start);

  while (batches.length > 0) {
    const sends = await run.nextSends(batches.length);
    if (sends === 0) {
      // nextClaim() leaves room for everything, so only a very slow run gets here.
      for (const start of batches) owners.slice(start, start + EXPO_BATCH_SIZE).forEach((id) => retry.add(id));
      break;
    }
    const group = batches.splice(0, sends);
    run.countMessages(group.reduce((n, start) => n + Math.min(EXPO_BATCH_SIZE, messages.length - start), 0));
    const answers = await Promise.all(
      group.map((start) => sendBatch(messages.slice(start, start + EXPO_BATCH_SIZE), accessToken)),
    );
    if (answers.every((tickets) => tickets === null)) outcome.expoDown = true;
    group.forEach((start, g) => {
      const tickets = answers[g];
      messages.slice(start, start + EXPO_BATCH_SIZE).forEach((message, i) => {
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

// Sends pending push notifications, oldest first, until none are left or the run reaches its limits.
// Never throws: it runs after the response or from the cron.
async function deliverPendingPushes(limits: PushRunLimits): Promise<PushRunSummary> {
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
    const run = new PushRun(limits);
    for (let limit = run.nextClaim(); limit > 0; limit = run.nextClaim()) {
      run.count();
      const { data, error } = await admin.rpc("claim_push_notifications", { p_limit: limit });
      if (error) {
        console.error("claim_push_notifications failed:", error.message);
        break;
      }
      const rows = (data ?? []) as ClaimedNotification[];
      if (rows.length === 0) break;
      summary.claimed += rows.length;

      const outcome = await sendClaimed(rows, accessToken, run);
      const results = {
        p_sent: outcome.sent,
        p_failed: outcome.failed,
        p_skipped: outcome.skipped,
        p_dead_tokens: outcome.deadTokens,
      };
      // If this fails twice the rows stay in `sending`; the sweeper takes them again after 5 minutes,
      // which can repeat a push that did go out.
      run.count();
      let finish = await admin.rpc("finish_push_notifications", results);
      if (finish.error) {
        run.count();
        finish = await admin.rpc("finish_push_notifications", results);
      }
      if (finish.error) {
        console.error("finish_push_notifications failed:", finish.error.message);
        break;
      }
      summary.sent += outcome.sent.length;
      summary.failed += outcome.failed.length;
      summary.skipped += outcome.skipped.length;
      summary.removedTokens += outcome.deadTokens.length;

      // Claiming more while Expo is down would only use up their attempts.
      if (rows.length < limit || outcome.expoDown) break;
    }
  } catch (err) {
    console.error("Push delivery failed:", err instanceof Error ? err.message : err);
  }
  return summary;
}

// The cron trigger's run (src/worker.ts): the one that clears a backlog.
export function sweepPendingPushes(): Promise<PushRunSummary> {
  return deliverPendingPushes(CRON_RUN);
}

// Call after creating notifications in an API handler. Sending happens after the response is
// returned; the cron sweeper covers anything this misses.
export function sendPushesInBackground(locals: App.Locals): void {
  const task = deliverPendingPushes(REQUEST_RUN).then(() => undefined);
  const context = (locals as { cfContext?: { waitUntil(promise: Promise<unknown>): void } }).cfContext;
  context?.waitUntil(task);
}
