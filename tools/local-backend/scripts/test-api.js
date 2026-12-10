// pnpm test:api: end-to-end checks of the API (auth, push, idempotency, receipts, cron, account
// deletion) against the built Worker, run here in its own Miniflare on a free port, and the running
// Postgres + PostgREST of this copy (`pnpm start`).
//
// It replaces all data with a fresh random seed first (SETTLR_TEST_SEED, default 7) and loads the demo
// data again at the end, unless SETTLR_KEEP_TEST_DATA=1 (to look at what the tests left behind).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { PASSWORD, ports } from "./lib/config.js";
import { connect, pool } from "./lib/db.js";
import { signToken as token, uid } from "./lib/jwt.js";
import { postgres, postgrest } from "./lib/processes.js";
import { demoSeed, email, randomSeed } from "./lib/seed.js";
import { createSupabase } from "./lib/supabase.js";
import { startWorker } from "./lib/worker.js";

if (!postgres.isRunning() || !postgrest.isRunning()) {
  console.error(`Postgres (port ${ports.postgres}) and PostgREST (port ${ports.rest}) must be running. Run \`pnpm start\` first.`);
  process.exit(1);
}

const seed = Number(process.env.SETTLR_TEST_SEED || 7);
const results = [];
let failed = 0;
const check = async (label, fn) => {
  try {
    await fn();
    results.push(`pass ${label}`);
  } catch (e) {
    failed++;
    results.push(`FAIL ${label} :: ${String(e.message).replace(/\s+/g, " ").slice(0, 260)}`);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const db = await connect();
const q = async (s, p) => (await db.query(s, p)).rows;
console.log(`Random seed ${seed}: ${JSON.stringify(await randomSeed(db, { users: 12, groups: 15, expensesPerGroup: 12, seed }))}`);

const authDb = pool();
const errors = []; // PostgREST errors caused by the API
const H = await startWorker({ supabase: createSupabase({ db: authDb, onRestError: (e) => errors.push(e) }) });
const { origin, state } = H;

const api = async (method, path, { user, tok, body, headers = {}, form } = {}) => {
  const h = { ...headers };
  if (user) h.Authorization = "Bearer " + token(uid(user));
  if (tok) h.Authorization = "Bearer " + tok;
  let b;
  if (form) b = form;
  else if (body !== undefined) {
    b = JSON.stringify(body);
    h["Content-Type"] = "application/json";
  }
  const r = await fetch(origin + path, { method, headers: h, body: b, redirect: "manual" });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text.slice(0, 80);
  }
  return { status: r.status, json, type: r.headers.get("content-type"), location: r.headers.get("location"), headers: r.headers };
};

try {
  // ---------- auth ----------
  await check("signed out /api → 401 JSON", async () => {
    const r = await api("GET", "/api/friends");
    assert.equal(r.status, 401);
    assert.equal(r.json.code, "unauthorized");
    assert.match(r.type, /json/);
  });
  await check("garbage bearer → 401", async () => assert.equal((await api("GET", "/api/friends", { tok: "abc" })).status, 401));
  await check("expired bearer → 401", async () => assert.equal((await api("GET", "/api/friends", { tok: token(uid(1), { exp: -60 }) })).status, 401));
  await check("anon-role bearer → 401", async () => assert.equal((await api("GET", "/api/friends", { tok: token(uid(1), { role: "anon" }) })).status, 401));
  await check("tampered bearer → 401", async () => {
    const t = token(uid(1)).split(".");
    t[1] = Buffer.from(JSON.stringify({ sub: uid(2), role: "authenticated", exp: 9e9 })).toString("base64url");
    assert.equal((await api("GET", "/api/friends", { tok: t.join(".") })).status, 401);
  });
  await check("valid bearer → 200", async () => {
    const r = await api("GET", "/api/friends", { user: 1 });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.json.friends));
  });
  await check("bearer never falls back to cookies", async () => {
    const l = await fetch(origin + "/api/auth/signin", {
      method: "POST",
      headers: { Origin: origin },
      body: new URLSearchParams({ email: email(1), password: PASSWORD }),
      redirect: "manual",
    });
    const cookie = l.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    assert.ok(cookie, "web sign-in set no cookies");
    assert.equal((await api("GET", "/api/friends", { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await api("GET", "/api/friends", { headers: { Cookie: cookie, Authorization: "Bearer abc" } })).status, 401);
    const page = await fetch(origin + "/dashboard", { headers: { Cookie: cookie }, redirect: "manual" });
    assert.equal(page.status, 200);
  });
  await check("/api/authX and /api/auth are not public", async () => {
    assert.equal((await api("GET", "/api/authX")).status, 401);
    assert.equal((await api("GET", "/api/auth")).status, 401);
  });
  await check("pages ignore bearer, still redirect", async () => {
    const r = await api("GET", "/dashboard", { user: 1 });
    assert.equal(r.status, 302);
    assert.match(r.location, /auth\/signin/);
  });
  await check("app config is public", async () => {
    const r = await api("GET", "/api/app/config");
    assert.equal(r.status, 200);
    assert.ok(r.json.minimumVersion.ios);
  });
  await check("old app version → 426", async () => {
    const r = await api("GET", "/api/friends", { user: 1, headers: { "X-Settlr-App-Version": "0.9.0", "X-Settlr-Platform": "ios" } });
    assert.equal(r.status, 426);
    assert.equal(r.json.code, "update_required");
    assert.equal((await api("GET", "/api/friends", { user: 1, headers: { "X-Settlr-App-Version": "1.0.0", "X-Settlr-Platform": "android" } })).status, 200);
  });
  await check("sign-out: GET 405, POST 303", async () => {
    assert.equal((await api("GET", "/api/auth/signout")).status, 405);
    assert.equal((await api("POST", "/api/auth/signout", { headers: { Origin: origin } })).status, 303);
  });
  await check("public pages render", async () => {
    for (const p of ["/privacy", "/support", "/delete-account"]) {
      const r = await api("GET", p);
      assert.equal(r.status, 200, p);
    }
  });

  // ---------- push tokens ----------
  const [{ group_id: gid }] = await q(
    `select group_id from group_members where user_id=1 and group_id in (select group_id from group_members group by 1 having count(*)>=3) limit 1`,
  );
  const members = (await q(`select user_id from group_members where group_id=$1 order by user_id`, [gid])).map((r) => Number(r.user_id));
  const other = members.find((m) => m !== 1);
  await check("register push token", async () => {
    const r = await api("POST", "/api/push/tokens", { user: other, body: { token: "ExponentPushToken[member-device]", platform: "ios" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
  });
  await check("android device gets its channel", async () => {
    await api("POST", "/api/push/tokens", { user: other, body: { token: "ExponentPushToken[member-android]", platform: "android" } });
  });
  await check("bad push token rejected", async () =>
    assert.equal((await api("POST", "/api/push/tokens", { user: other, body: { token: "nope", platform: "ios" } })).status, 400));
  await check("token moves to the last account that registers it", async () => {
    await api("POST", "/api/push/tokens", { user: 9, body: { token: "ExponentPushToken[shared]", platform: "android" } });
    await api("POST", "/api/push/tokens", { user: 10, body: { token: "ExponentPushToken[shared]", platform: "android" } });
    const rows = await q(`select user_id from push_tokens where token='ExponentPushToken[shared]'`);
    assert.deepEqual(rows.map((r) => Number(r.user_id)), [10]);
  });

  // ---------- expenses: atomic, idempotent, notifications + push ----------
  const before = await q(`select count(*)::int n from expenses`);
  const clientId = crypto.randomUUID();
  const splits = members.slice(0, 3).map((m, i, a) => ({ userId: m, amount: i === a.length - 1 ? 10 - 3.33 * (a.length - 1) : 3.33 }));
  splits.forEach((s) => (s.amount = Math.round(s.amount * 100) / 100));
  state.expo.length = 0;
  let first;
  await check("create expense with clientId", async () => {
    first = await api("POST", "/api/expenses", { user: 1, body: { description: "Taxi", amount: 10, paidByUserId: 1, splits, groupId: gid, clientId } });
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.ok(first.json.expenseId);
  });
  await sleep(800);
  await check("expense_added notifications for participants (not the author)", async () => {
    const n = await q(`select user_id from notifications where type='expense_added' and (payload->>'expense_id')::bigint=$1 order by user_id`, [first.json.expenseId]);
    assert.deepEqual(
      n.map((r) => Number(r.user_id)),
      splits.map((s) => s.userId).filter((u) => u !== 1).sort((a, b) => a - b),
    );
  });
  await check("push sent to the participant device, no amounts", async () => {
    const msgs = state.expo.flatMap((c) => c.body);
    const m = msgs.find((x) => x.to === "ExponentPushToken[member-device]");
    const a = msgs.find((x) => x.to === "ExponentPushToken[member-android]");
    assert.equal(a?.channelId, "expenses");
    assert.ok(m, "no push: " + JSON.stringify(msgs).slice(0, 200));
    assert.equal(m.channelId, undefined);
    assert.match(m.body, /added an expense/);
    assert.ok(!/\d+[.,]\d\d|€/.test(m.title + " " + m.body), m.body);
    assert.equal(state.expo[0].headers.authorization, "Bearer expo-local");
  });
  await check("replay returns the same expense, writes nothing", async () => {
    const notifBefore = await q(`select count(*)::int n from notifications`);
    state.expo.length = 0;
    const r = await api("POST", "/api/expenses", { user: 1, body: { description: "Taxi", amount: 10, paidByUserId: 1, splits, groupId: gid, clientId } });
    assert.equal(r.status, 200);
    assert.equal(r.json.expenseId, first.json.expenseId);
    await sleep(500);
    assert.equal((await q(`select count(*)::int n from expenses`))[0].n, before[0].n + 1);
    assert.equal((await q(`select count(*)::int n from notifications`))[0].n, notifBefore[0].n);
    assert.equal((await q(`select count(*)::int n from activity_log where payload->>'expense_id'=$1`, [String(first.json.expenseId)]))[0].n, 1);
  });
  await check("payer and splits saved with the expense", async () => {
    const p = await q(`select count(*)::int n from paid_by where expense_id=$1`, [first.json.expenseId]);
    const s = await q(`select count(*)::int n from expense_split where expense_id=$1`, [first.json.expenseId]);
    assert.equal(p[0].n, 1);
    assert.equal(s[0].n, splits.length);
  });
  await check("bad splits → 400 validation_failed, nothing written", async () => {
    const n0 = await q(`select count(*)::int n from expenses`);
    const r = await api("POST", "/api/expenses", { user: 1, body: { description: "X", amount: 10, paidByUserId: 1, splits: [{ userId: 1, amount: 3 }], groupId: gid } });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "validation_failed");
    assert.equal((await q(`select count(*)::int n from expenses`))[0].n, n0[0].n);
  });
  await check("non-UUID clientId → 400", async () =>
    assert.equal(
      (await api("POST", "/api/expenses", { user: 1, body: { description: "X", amount: 10, paidByUserId: 1, splits: [{ userId: 1, amount: 10 }], groupId: gid, clientId: "abc" } })).status,
      400,
    ));

  // ---------- settlements ----------
  const [{ f: friendOf1 }] = await q(
    `select case when user_id_1=1 then user_id_2 else user_id_1 end f from friendships where status='accepted' and 1 in (user_id_1,user_id_2) limit 1`,
  );
  const fb = await api("GET", `/api/friends/${friendOf1}`, { user: 1 });
  await check("friend detail has me and friendship ids in the list", async () => {
    assert.equal(fb.status, 200, JSON.stringify(fb.json));
    assert.equal(fb.json.me.id, 1);
    const l = await api("GET", "/api/friends", { user: 1 });
    assert.ok(l.json.friends.every((f) => typeof f.friendship_id === "number"));
  });
  await check("settlement with clientId, replay safe", async () => {
    const amount = 1;
    const cid = crypto.randomUUID();
    const r1 = await api("POST", "/api/settlements", { user: 1, body: { payeeId: other, amount, clientId: cid } });
    if (r1.status === 400 && r1.json.code === "already_settled") return; // no open balance with this person
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    const r2 = await api("POST", "/api/settlements", { user: 1, body: { payeeId: other, amount, clientId: cid } });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.settlementId, r1.json.settlementId);
    assert.equal((await q(`select count(*)::int n from settlements where client_id=$1`, [cid]))[0].n, 1);
    assert.equal(Number((await q(`select created_by from settlements where client_id=$1`, [cid]))[0].created_by), 1);
  });

  // ---------- ids and details for the app's links and history ----------
  // A group of user 1, a friend and a third person. The friend then owes user 1 €6.
  const friend = Number(friendOf1);
  const third = friend === 2 ? 3 : 2;
  const newGroup = async (name, others) => {
    const r = await api("POST", "/api/groups", { user: 1, body: { name } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    for (const u of others) await q(`insert into group_members(user_id, group_id) values ($1, $2)`, [u, r.json.group.id]);
    return r.json.group.id;
  };
  const newExpense = async (user, body) => {
    const r = await api("POST", "/api/expenses", { user, body: { paidByUserId: user, ...body } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.expenseId;
  };
  const newNotification = async (type, payload) =>
    `n-${(await q(`insert into notifications(user_id, actor_id, type, payload, push_state) values (1, $1, $2, $3, 'skipped') returning id`, [friend, type, payload]))[0].id}`;
  const activity = async (user) => {
    const r = await api("GET", "/api/activity", { user });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return new Map(r.json.activities.map((a) => [a.id, a]));
  };
  const history = async (user, withUser) => {
    const r = await api("GET", `/api/friends/${withUser}`, { user });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return { friend: r.json.friend, byId: new Map(r.json.transactions.map((t) => [t.id, t])) };
  };
  const pickKeys = (o, ...keys) => Object.fromEntries(keys.map((k) => [k, o?.[k]]));

  let linkGroup, mine, theirs;
  await check("friend detail: payer, total and category of a multi-person expense, from both sides", async () => {
    linkGroup = await newGroup("Links", [friend, third]);
    const all = (...amounts) => [1, friend, third].map((userId, i) => ({ userId, amount: amounts[i] }));
    mine = await newExpense(1, { description: "Dinner", amount: 30, splits: all(10, 10, 10), groupId: linkGroup, category: "food" });
    theirs = await newExpense(friend, { description: "Taxi", amount: 12.5, splits: all(4, 4.5, 4), groupId: linkGroup });
    const keys = ["kind", "direction", "amount", "payerId", "total", "category"];
    const a = (await history(1, friend)).byId;
    const b = (await history(friend, 1)).byId;
    const dinner = { kind: "expense", amount: 10, payerId: 1, total: 30, category: "food" };
    const taxi = { kind: "expense", payerId: friend, total: 12.5, category: null };
    assert.deepEqual(pickKeys(a.get(`e-${mine}`), ...keys), { ...dinner, direction: "you-paid" });
    assert.deepEqual(pickKeys(b.get(`e-${mine}`), ...keys), { ...dinner, direction: "you-owe" });
    assert.deepEqual(pickKeys(a.get(`e-${theirs}`), ...keys), { ...taxi, amount: 4, direction: "you-owe" });
    assert.deepEqual(pickKeys(b.get(`e-${theirs}`), ...keys), { ...taxi, amount: 4, direction: "you-paid" });
  });
  await check("friend detail: payerId of settlements in both directions", async () => {
    const settle = async (amount) => {
      const r = await api("POST", "/api/settlements", { user: 1, body: { payeeId: friend, amount, groupId: linkGroup } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return `s-${r.json.settlementId}`;
    };
    const received = await settle(2); // they owe €6: they pay user 1
    await newExpense(friend, { description: "Hotel", amount: 20, splits: [{ userId: 1, amount: 20 }], groupId: linkGroup });
    const sent = await settle(3); // now user 1 owes €16: user 1 pays them
    for (const [user, withUser] of [[1, friend], [friend, 1]]) {
      const { byId } = await history(user, withUser);
      const keys = ["kind", "direction", "amount", "payerId", "total", "category"];
      const settlement = { kind: "settlement", direction: "settled", total: null, category: null };
      assert.deepEqual(pickKeys(byId.get(received), ...keys), { ...settlement, amount: 2, payerId: friend });
      assert.deepEqual(pickKeys(byId.get(sent), ...keys), { ...settlement, amount: 3, payerId: 1 });
    }
  });
  await check("friend detail: payer, total and category match the database on every entry", async () => {
    const { byId } = await history(1, friend);
    assert.ok(byId.size > 4);
    for (const [id, t] of byId) {
      const [kind, rowId] = id.split("-");
      const [row] =
        kind === "e"
          ? await q(`select p.user_id payer, e.value_amout total, e.category from expenses e join paid_by p on p.expense_id = e.id where e.id = $1`, [rowId])
          : await q(`select payer_id payer, null total, null category from settlements where id = $1`, [rowId]);
      assert.deepEqual(
        pickKeys(t, "payerId", "total", "category"),
        { payerId: Number(row.payer), total: row.total === null ? null : Number(row.total), category: row.category },
        id,
      );
    }
  });
  await check("friend detail: friendship_id is the one in the friends list", async () => {
    const list = await api("GET", "/api/friends", { user: 1 });
    const { friend: detail } = await history(1, friend);
    assert.equal(typeof detail.friendship_id, "number");
    assert.equal(detail.friendship_id, list.json.friends.find((f) => f.id === friend).friendship_id);
  });
  await check("activity: every item has groupId, actorId and friendId, and groupId only for own groups", async () => {
    const groups = new Set((await api("GET", "/api/groups", { user: 1 })).json.groups.map((g) => g.id));
    const items = [...(await activity(1)).values()];
    assert.ok(items.length > 0);
    for (const item of items) {
      assert.ok(item.groupId === null || groups.has(item.groupId), JSON.stringify(item));
      assert.equal(typeof item.actorId, "number", JSON.stringify(item));
      assert.ok(item.friendId === null || typeof item.friendId === "number", JSON.stringify(item));
    }
  });
  await check("activity: log entries carry their group and who did it", async () => {
    const items = await activity(1);
    const rows = await q(`select id, actor_id from activity_log where group_id=$1`, [linkGroup]);
    assert.ok(rows.some((r) => Number(r.actor_id) === friend) && rows.some((r) => Number(r.actor_id) === 1));
    for (const r of rows) {
      assert.deepEqual(pickKeys(items.get(String(r.id)), "groupId", "actorId", "friendId"), { groupId: linkGroup, actorId: Number(r.actor_id), friendId: null });
    }
  });
  await check("activity: groupId of notifications only for the reader's groups", async () => {
    const [{ id: foreign }] = await q(`insert into groups(group_name, created_by) values ('Not mine', $1) returning id`, [friend]);
    const group = async (type, id) => newNotification(type, { group_id: Number(id), group_name: "G" });
    const ids = {
      accepted: await group("group_invite_accepted", linkGroup),
      invited: await group("group_invite", foreign),
      // Not in the activity log, so it's shown as a notification.
      expense: await newNotification("expense_added", { group_id: linkGroup, group_name: "G", expense_id: -1 }),
      otherExpense: await newNotification("expense_added", { group_id: Number(foreign), group_name: "G", expense_id: -2 }),
    };
    const items = await activity(1);
    const links = (id) => pickKeys(items.get(id), "groupId", "actorId", "friendId");
    assert.deepEqual(links(ids.accepted), { groupId: linkGroup, actorId: friend, friendId: null });
    assert.deepEqual(links(ids.invited), { groupId: null, actorId: friend, friendId: null });
    assert.deepEqual(links(ids.expense), { groupId: linkGroup, actorId: friend, friendId: null });
    assert.deepEqual(links(ids.otherExpense), { groupId: null, actorId: friend, friendId: null });
  });
  await check("activity: friendId only while the person is an accepted friend", async () => {
    const ids = [await newNotification("friend_request", {}), await newNotification("friend_request_accepted", {})];
    const links = async () => {
      const items = await activity(1);
      return ids.map((id) => pickKeys(items.get(id), "groupId", "actorId", "friendId"));
    };
    const pair = [1, friend];
    const [{ id: friendshipId }] = await q(`select id from friendships where user_id_1 = any($1) and user_id_2 = any($1) and status='accepted'`, [pair]);
    const linked = { groupId: null, actorId: friend, friendId: friend };
    assert.deepEqual(await links(), [linked, linked]);
    await q(`update friendships set status='pending' where id=$1`, [friendshipId]);
    const pending = await links();
    await q(`update friendships set status='accepted' where id=$1`, [friendshipId]);
    assert.deepEqual(pending, [{ ...linked, friendId: null }, { ...linked, friendId: null }]);
  });
  await check("activity: groupId null for a group the user left, still set for those in it", async () => {
    const left = await newGroup("Left", [friend]);
    assert.equal((await api("PATCH", `/api/groups/${left}`, { user: 1, body: { name: "Left behind" } })).status, 200);
    const note = await newNotification("group_invite_accepted", { group_id: left, group_name: "Left behind" });
    const rows = async () => (await q(`select id from activity_log where group_id=$1 order by id`, [left])).map((r) => String(r.id));
    const groupIds = async (user, ids) => {
      const items = await activity(user);
      return ids.map((id) => (items.has(id) ? items.get(id).groupId : "missing"));
    };
    const before = [...(await rows()), note];
    assert.deepEqual(await groupIds(1, before), [left, left, left]); // created, renamed, notification
    assert.equal((await api("DELETE", `/api/groups/${left}`, { user: 1 })).status, 200);
    const after = await rows();
    assert.equal(after.length, 3); // and the departure
    assert.deepEqual(await groupIds(1, [...after, note]), [null, null, null, null]);
    assert.deepEqual(await groupIds(friend, after), [left, left, left]);
  });

  // ---------- summary, dashboard ----------
  await check("balances summary matches totals", async () => {
    const s = await api("GET", "/api/balances/summary", { user: 1 });
    const d = await api("GET", "/api/dashboard", { user: 1 });
    assert.equal(s.status, 200);
    assert.equal(s.json.owedToYou, d.json.stats.owedToYou);
    assert.equal(s.json.youOwe, d.json.stats.youOwe);
    assert.ok(s.json.people.length <= 3 && s.json.people.every((p) => p.balance !== 0));
  });
  await check("dashboard labels in English", async () => {
    const d = await api("GET", "/api/dashboard", { user: 1 });
    assert.equal(d.json.weeklySpending[0].name, "Mon");
    assert.match(d.json.monthlyOverview.map((m) => m.name).join(), /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(,|$)/);
  });

  // ---------- receipts ----------
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
  const upload = (buf, type = "image/jpeg", user = 2) => {
    const f = new FormData();
    f.append("image", new Blob([buf], { type }), "r.jpg");
    return api("POST", "/api/receipts/scan", { user, form: f });
  };
  await check("receipt scan returns a validated prefill", async () => {
    const r = await upload(jpeg);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.receipt.total, 42.5);
    assert.equal(r.json.receipt.category, "food");
    const sent = state.anthropic.at(-1);
    assert.equal(sent.model, "claude-haiku-5-5");
    assert.ok(!sent.tools);
  });
  await check("receipt: wrong type → 400, not counted", async () => {
    const n0 = await q(`select coalesce(sum(scans),0)::int n from receipt_scan_usage`);
    const r = await upload(Buffer.from("GIF89a......"), "image/gif");
    assert.equal(r.status, 400);
    assert.equal((await q(`select coalesce(sum(scans),0)::int n from receipt_scan_usage`))[0].n, n0[0].n);
  });
  await check("receipt: 6th scan in a minute → 429 rate_limited", async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await upload(jpeg, "image/jpeg", 3);
    assert.equal(last.status, 429);
    assert.equal(last.json.code, "rate_limited");
  });
  await check("receipt: daily quota", async () => {
    await q(
      `insert into receipt_scan_usage(auth_user_id, day, scans) values ($1, (now() at time zone 'utc')::date, 30) on conflict (auth_user_id, day) do update set scans=30`,
      [uid(4)],
    );
    const r = await upload(jpeg, "image/jpeg", 4);
    assert.equal(r.status, 429);
    assert.equal(r.json.code, "quota_exceeded");
  });

  // ---------- cron sweeper ----------
  await check("cron sends pushes the request path missed", async () => {
    const [{ id }] = await q(`insert into notifications(user_id, actor_id, type, payload) values ($1, 1, 'friend_request', '{}') returning id`, [other]);
    state.expo.length = 0;
    await H.scheduled("*/5 * * * *");
    const [{ push_state }] = await q(`select push_state from notifications where id=$1`, [id]);
    assert.equal(push_state, "sent");
    assert.ok(state.expo.flatMap((c) => c.body).some((m) => /friend request/.test(m.body)));
  });

  // ---------- account deletion ----------
  const victim = members.find((m) => m !== 1 && m !== other) ?? 12;
  const groupBefore = await api("GET", `/api/groups/${gid}`, { user: 1 });
  await check("deletion needs a recent sign-in", async () => {
    const r = await api("DELETE", "/api/account", { tok: token(uid(victim), { amrAge: 3600 }) });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "reauthentication_required");
  });
  await check("delete account", async () => {
    const r = await api("DELETE", "/api/account", { tok: token(uid(victim)) });
    assert.equal(r.status, 200, JSON.stringify(r.json));
  });
  await check("deleted login is gone, token stops working", async () => {
    assert.equal((await q(`select count(*)::int n from auth.users where id=$1`, [uid(victim)]))[0].n, 0);
    assert.equal((await api("GET", "/api/friends", { user: victim })).status, 401);
  });
  await check("others still see the group, balances unchanged, name replaced", async () => {
    const g = await api("GET", `/api/groups/${gid}`, { user: 1 });
    assert.equal(g.status, 200);
    const strip = (x) => x.json.members.map((m) => [m.id, m.balance, m.balanceWithYou]);
    assert.deepEqual(strip(g), strip(groupBefore));
    assert.equal(g.json.members.find((m) => m.id === victim).name, "Deleted user");
  });
  await check("deleted profiles are not found by search", async () => {
    const r = await api("GET", "/api/users?q=Deleted", { user: 1 });
    assert.equal(r.json.users.length, 0);
  });
  await check("no database errors from the API", async () => assert.deepEqual(errors.filter((e) => !/ 4(01|03|09) /.test(e)), []));
} finally {
  console.log(results.join("\n"));
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  if (state.unexpected.length) console.log(`Blocked outbound requests: ${state.unexpected.join(", ")}`);
  await H.mf.dispose();
  await authDb.end();
  if (process.env.SETTLR_KEEP_TEST_DATA === "1") {
    console.log("Kept the test data (SETTLR_KEEP_TEST_DATA=1). `pnpm db:seed` loads the demo data again.");
  } else {
    await demoSeed(db);
    console.log("Demo data loaded again.");
  }
  await db.end();
}
process.exit(failed ? 1 : 0);
