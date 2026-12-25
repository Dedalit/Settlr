// pnpm test:api: end-to-end checks of the API (auth, push, idempotency, settling up, cron,
// account deletion) against the built Worker, run here in its own Miniflare on a free port, and the running
// Postgres + PostgREST of this copy (`pnpm start`).
//
// It replaces all data with a fresh random seed first (SETTLR_TEST_SEED, default 7) and loads the demo
// data again at the end, unless SETTLR_KEEP_TEST_DATA=1 (to look at what the tests left behind).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PASSWORD, REPO_DIR, ports, urls } from "./lib/config.js";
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
  await check("public pages: shown when finished, hidden while they have [PLACEHOLDERS]", async () => {
    for (const p of ["/privacy", "/support", "/delete-account"]) {
      const draft = /= '\[[A-Z ]+\]'/.test(fs.readFileSync(path.join(REPO_DIR, `src/pages${p}.astro`), "utf8"));
      const r = await api("GET", p);
      assert.equal(r.status === 200, !draft, `${p} ${r.status}`);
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
  // A form that was changed after a save that timed out comes back with the same clientId.
  const taxi = { description: "Taxi", amount: 10, paidByUserId: 1, splits, groupId: gid, clientId };
  const expenseCount = async () => (await q(`select count(*)::int n from expenses`))[0].n;
  const conflicts = (r) => {
    assert.deepEqual([r.status, r.json.code], [409, "client_id_conflict"], JSON.stringify(r.json));
    assert.match(r.json.message, /already (saved|recorded)/);
  };
  await check("changed expense with a used clientId → 409, nothing written", async () => {
    const n0 = await expenseCount();
    const log0 = await q(`select count(*)::int n from activity_log`);
    const otherSplits = splits.map((s, i) => ({ ...s, amount: i === 0 ? s.amount + 1 : i === 1 ? s.amount - 1 : s.amount }));
    for (const change of [
      { description: "Taxi home" },
      { amount: 10.01, splits: splits.map((s, i) => (i === 0 ? { ...s, amount: Math.round((s.amount + 0.01) * 100) / 100 } : s)) },
      { paidByUserId: splits[1].userId },
      { splits: otherSplits },
      { splits: [{ userId: 1, amount: 10 }] },
      { category: "transport" },
      { groupId: undefined, friendId: splits[1].userId },
      { description: "" },
    ]) {
      conflicts(await api("POST", "/api/expenses", { user: 1, body: { ...taxi, ...change } }));
    }
    assert.equal(await expenseCount(), n0);
    assert.deepEqual(await q(`select count(*)::int n from activity_log`), log0);
    // The original request is still answered, also when it's written down differently.
    for (const same of [{}, { description: " Taxi " }, { amount: "10.00" }, { splits: [...splits].reverse() }, { category: "" }]) {
      const r = await api("POST", "/api/expenses", { user: 1, body: { ...taxi, ...same } });
      assert.deepEqual([r.status, r.json.expenseId], [200, first.json.expenseId], JSON.stringify(r.json));
    }
    // With a new clientId the changed one is saved too.
    const r = await api("POST", "/api/expenses", { user: 1, body: { ...taxi, description: "Taxi home", clientId: crypto.randomUUID() } });
    assert.equal(r.status, 200);
    assert.notEqual(r.json.expenseId, first.json.expenseId);
    assert.equal(await expenseCount(), n0 + 1);
  });
  await check("a refused expense doesn't use up its clientId", async () => {
    const n0 = await expenseCount();
    const body = { ...taxi, clientId: crypto.randomUUID() };
    assert.equal((await api("POST", "/api/expenses", { user: 1, body: { ...body, splits: [{ userId: 1, amount: 3 }] } })).json.code, "validation_failed");
    assert.equal((await api("POST", "/api/expenses", { user: 1, body })).status, 200);
    assert.equal(await expenseCount(), n0 + 1);
  });
  await check("two versions of an expense at the same moment: one saved, one 409", async () => {
    for (let round = 0; round < 8; round++) {
      const n0 = await expenseCount();
      const body = { ...taxi, clientId: crypto.randomUUID() };
      const versions = [body, { ...body, description: "Taxi home" }, body, { ...body, description: "Taxi home" }];
      const answers = await Promise.all(versions.map((v) => api("POST", "/api/expenses", { user: 1, body: v })));
      assert.equal(await expenseCount(), n0 + 1);
      const [{ description }] = await q(`select description from expenses where client_id = $1`, [body.clientId]);
      answers.forEach((r, i) => (versions[i].description === description ? assert.equal(r.status, 200) : conflicts(r)));
    }
  });
  await check("without a clientId (the web) every expense counts; a row without a hash answers as before", async () => {
    const n0 = await expenseCount();
    for (let i = 0; i < 2; i++) assert.equal((await api("POST", "/api/expenses", { user: 1, body: { ...taxi, clientId: undefined } })).status, 200);
    assert.equal(await expenseCount(), n0 + 2);
    const body = { ...taxi, clientId: crypto.randomUUID() };
    const saved = await api("POST", "/api/expenses", { user: 1, body });
    await q(`update expenses set request_hash = null where client_id = $1`, [body.clientId]);
    const r = await api("POST", "/api/expenses", { user: 1, body: { ...body, description: "Taxi home" } });
    assert.deepEqual([r.status, r.json.expenseId], [200, saved.json.expenseId]);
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

  // ---------- expenses with a friend: the direct group ----------
  // Three new people: `anna` is friends with `ben` (who only has a username), not with `carl`.
  const [anna, benno, carl] = await (async () => {
    const ids = [];
    for (const [i, name, username] of [[901, "Ann", "anna"], [902, "", "ben"], [903, "Carl", "carl"]]) {
      await q(`insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), '{"full_name": "New"}')`, [uid(i), email(i)]);
      const [row] = await q(`update users set full_name = $2, username = $3 where auth_id = $1 returning id`, [uid(i), name, username]);
      ids.push(Number(row.id));
    }
    await q(`insert into friendships(user_id_1, user_id_2, status) values ($1, $2, 'accepted')`, ids.slice(0, 2));
    return ids;
  })();
  const withFriend = (me, friendId, extra = {}) => ({
    description: "Lunch",
    amount: 10,
    paidByUserId: me,
    splits: [{ userId: me, amount: 5 }, { userId: friendId, amount: 5 }],
    friendId,
    clientId: crypto.randomUUID(),
    ...extra,
  });
  const groupsOf = (user) =>
    q(
      `select g.id::int, g.group_name name, g.type, array_agg(m.user_id::int order by m.id) members
       from groups g left join group_members m on m.group_id = g.id where g.created_by = $1 group by g.id order by g.id`,
      [user],
    );
  const expensesBy = async (user) => (await q(`select count(*)::int n from expenses where created_by = $1`, [user]))[0].n;

  await check("refused first expense with a friend: right answer, no group or activity left behind", async () => {
    for (const [body, status, code] of [
      [withFriend(anna, carl), 403, "not_a_member"],
      [withFriend(anna, 999999), 403, "not_a_member"],
      [withFriend(anna, 1.5), 403, "not_a_member"],
      [withFriend(anna, anna), 403, "not_a_member"],
      [withFriend(anna, carl, { paidByUserId: 1 }), 403, "not_a_member"],
      [withFriend(anna, benno, { paidByUserId: carl }), 400, "validation_failed"],
      [withFriend(anna, benno, { splits: [{ userId: carl, amount: 10 }] }), 400, "validation_failed"],
      [withFriend(anna, "x"), 400, "validation_failed"],
    ]) {
      const r = await api("POST", "/api/expenses", { user: 901, body });
      assert.deepEqual([r.status, r.json.code], [status, code], JSON.stringify([body, r.json]));
    }
    assert.deepEqual(await groupsOf(anna), []);
    assert.equal(await expensesBy(anna), 0);
    assert.equal((await q(`select count(*)::int n from activity_log where actor_id = $1`, [anna]))[0].n, 0);
  });
  await check("simultaneous first expenses from both friends, with retries: one direct group, one expense each", async () => {
    const [a, b] = [withFriend(anna, benno), withFriend(benno, anna)];
    const answers = await Promise.all([a, b, a, b, a, b].map((body) => api("POST", "/api/expenses", { user: body === a ? 901 : 902, body })));
    for (const r of answers) assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(new Set(answers.map((r) => r.json.expenseId)).size, 2);
    const groups = [...(await groupsOf(anna)), ...(await groupsOf(benno))];
    assert.equal(groups.length, 1);
    const byAnn = groups[0].members[0] === anna;
    assert.deepEqual(groups[0], { ...groups[0], name: byAnn ? "ben & Ann" : "Ann & ben", type: "other", members: byAnn ? [anna, benno] : [benno, anna] });
  });
  await check("activity of a first expense: the expense above the new group, once each", async () => {
    await q(`insert into friendships(user_id_1, user_id_2, status) values ($1, $2, 'accepted')`, [carl, anna]);
    assert.equal((await api("POST", "/api/expenses", { user: 903, body: withFriend(carl, anna) })).status, 200);
    const r = await api("GET", "/api/activity", { user: 903 });
    assert.deepEqual(r.json.activities.map((x) => [x.type, x.group, x.amount]), [["expense_added", "Ann & Carl", 10], ["group_created", "Ann & Carl", null]]);
  });
  await check("with several direct groups the oldest is used; larger shared groups never are", async () => {
    const [{ id: first }] = await groupsOf(carl);
    const [{ id: second }] = await q(`insert into groups(group_name, created_by) values ('Second', $1) returning id`, [carl]);
    const [{ id: trio }] = await q(`insert into groups(group_name, created_by) values ('Trio', $1) returning id`, [carl]);
    await q(`insert into group_members(user_id, group_id) values ($1, $3), ($2, $3), ($1, $4), ($2, $4), ($5, $4)`, [carl, anna, second, trio, benno]);
    const use = async () => {
      const r = await api("POST", "/api/expenses", { user: 903, body: withFriend(carl, anna) });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return Number((await q(`select group_id from expenses where id = $1`, [r.json.expenseId]))[0].group_id);
    };
    assert.equal(await use(), first);
    await q(`delete from group_members where group_id = $1 and user_id = $2`, [first, anna]);
    assert.equal(await use(), Number(second));
  });
  await check("a retry after leaving the direct group → 409, no new group", async () => {
    const body = withFriend(carl, anna);
    assert.equal((await api("POST", "/api/expenses", { user: 903, body })).status, 200);
    await q(`delete from group_members where user_id = $1`, [carl]);
    const [groups0, n0] = [await groupsOf(carl), await expensesBy(carl)];
    conflicts(await api("POST", "/api/expenses", { user: 903, body }));
    // The database refuses this one with an error, on purpose.
    assert.match(errors.pop(), /add_expense .*"23505"/);
    assert.deepEqual([await groupsOf(carl), await expensesBy(carl)], [groups0, n0]);
  });
  await check("add_expense() is one request, and closed to anonymous callers", async () => {
    state.calls.length = 0;
    assert.equal((await api("POST", "/api/expenses", { user: 901, body: withFriend(anna, benno) })).status, 200);
    const calls = state.calls.filter((c) => c.includes("/rest/v1") && !c.includes("push_notifications"));
    assert.equal(calls.length, 1, calls.join());
    assert.match(calls[0], /^POST .*\/rpc\/add_expense$/);
    const [{ anon, signed_in }] = await q(
      `select has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') signed_in from pg_proc p where proname = 'add_expense'`,
    );
    assert.deepEqual([anon, signed_in], [false, true]);
  });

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

  // ---------- settling up without a group ----------
  // New people without any history, so every balance is known. All are friends with each other.
  // `n` is what the API helper signs in with, `id` the profile.
  let nextPerson = 100;
  const newPeople = async (...names) => {
    const people = [];
    for (const name of names) {
      const n = nextPerson++;
      await q(`insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [uid(n), email(n), { full_name: name }]);
      const [{ id }] = await q(`select id from users where auth_id = $1`, [uid(n)]);
      for (const p of people) await q(`insert into friendships(user_id_1, user_id_2, status) values ($1, $2, 'accepted')`, [p.id, id]);
      people.push({ n, id: Number(id), name });
    }
    return people;
  };
  const groupWith = async (name, ...people) => {
    const [{ id }] = await q(`insert into groups(group_name, created_by) values ($1, $2) returning id`, [name, people[0].id]);
    await q(`insert into group_members(user_id, group_id) select unnest($1::bigint[]), $2`, [people.map((p) => p.id), id]);
    return Number(id);
  };
  // An expense that makes `debtor` owe `creditor` this much more in the group.
  const addDebt = (groupId, debtor, creditor, amount) =>
    q(
      `with e as (insert into expenses(group_id, description, value_amout, created_by) values ($1, 'Debt', $4, $3) returning id),
        p as (insert into paid_by(expense_id, user_id, group_id, tot_paid) select id, $3, $1, $4 from e)
      insert into expense_split(expense_id, user_id, amount_owed) select id, $2, $4 from e`,
      [groupId, debtor.id, creditor.id, amount],
    );
  // A payment recorded the old way: one settlement without a group.
  const oldPayment = (payer, payee, amount) =>
    q(`insert into settlements(group_id, payer_id, payee_id, amount) values (null, $1, $2, $3)`, [payer.id, payee.id, amount]);
  const pay = (who, otherPerson, amount, extra = {}) =>
    api("POST", "/api/settlements", { user: who.n, body: { payeeId: otherPerson.id, amount, ...extra } });
  const paid = async (...args) => {
    const r = await pay(...args);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json;
  };
  const recorded = (json) => json.settlements.map((s) => [s.groupId, s.amount, s.payerId]);
  const settlementCount = async (a, b) =>
    (await q(`select count(*)::int n from settlements where payer_id in ($1, $2) and payee_id in ($1, $2)`, [a.id, b.id]))[0].n;
  const cents = (amount) => Math.round(Number(amount) * 100);
  const get = async (who, path) => {
    const r = await api("GET", path, { user: who.n });
    assert.equal(r.status, 200, `${path} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  // Everything that shows a balance, as one person sees it: with the other person, and their own.
  const look = async (who, otherPerson, groupIds) => {
    const friendPage = (await get(who, `/api/friends/${otherPerson.id}`)).friend.balance;
    const friendsList = (await get(who, "/api/friends")).friends.find((f) => f.id === otherPerson.id).balance;
    assert.equal(friendPage, friendsList);
    const list = new Map((await get(who, "/api/groups")).groups.map((g) => [g.id, g.balance]));
    const inGroups = [];
    const own = [];
    for (const id of groupIds) {
      const g = await get(who, `/api/groups/${id}`);
      inGroups.push(g.members.find((m) => m.id === otherPerson.id).balanceWithYou);
      own.push(g.group.balance);
      assert.equal(list.get(id), g.group.balance);
    }
    const { stats } = await get(who, "/api/dashboard");
    const summary = await get(who, "/api/balances/summary");
    const settls = await get(who, "/api/settls");
    const totals = [stats.owedToYou, stats.youOwe, stats.totalBalance];
    assert.deepEqual([summary.owedToYou, summary.youOwe, summary.net], totals);
    assert.deepEqual([settls.owedToYou, settls.youOwe, settls.netBalance], totals);
    const person = summary.people.find((p) => p.id === otherPerson.id);
    assert.equal(person?.balance ?? 0, friendPage);
    return { overall: friendPage, inGroups, own, totals };
  };
  const leave = (who, groupId) => api("DELETE", `/api/groups/${groupId}`, { user: who.n });

  let ann, ben, cleo, flat, trip, gym;
  await check("settle a friend: every group in its own direction, and what an old payment left", async () => {
    [ann, ben, cleo] = await newPeople("Ann", "Ben", "Cleo");
    flat = await groupWith("Flat", ann, ben, cleo);
    trip = await groupWith("Trip", ann, ben);
    gym = await groupWith("Gym", ben, ann);
    await addDebt(flat, ben, ann, 50);
    await addDebt(flat, cleo, ann, 5);
    await addDebt(trip, ann, ben, 20);
    await addDebt(gym, ben, ann, 5.05);
    await oldPayment(ben, ann, 10);
    const groups = [flat, trip, gym];
    assert.deepEqual(await look(ann, ben, groups), { overall: 25.05, inGroups: [50, -20, 5.05], own: [55, -20, 5.05], totals: [50.05, 20, 30.05] });
    assert.equal((await look(ben, ann, groups)).overall, -25.05);

    // Far more than what's owed: capped.
    const json = await paid(ann, ben, 999, { note: "Bank transfer" });
    assert.deepEqual(recorded(json), [[flat, 50, ben.id], [gym, 5.05, ben.id], [trip, 20, ann.id], [null, 10, ann.id]]);
    assert.equal(json.settlementId, json.settlements[0].id);
    const rows = await q(`select id, group_id, payer_id, payee_id, amount, note, created_by from settlements where id = any($1) order by id`, [json.settlements.map((s) => s.id)]);
    assert.deepEqual(rows.map((r) => Number(r.id)), json.settlements.map((s) => s.id));
    assert.ok(rows.every((r) => r.note === "Bank transfer" && Number(r.created_by) === ann.id && r.payer_id !== r.payee_id));
    assert.equal(rows.reduce((sum, r) => sum + (Number(r.payer_id) === ben.id ? 1 : -1) * cents(r.amount), 0), 2505);

    assert.deepEqual(await look(ann, ben, groups), { overall: 0, inGroups: [0, 0, 0], own: [5, 0, 0], totals: [5, 0, 5] });
    assert.deepEqual(await look(ben, ann, groups), { overall: 0, inGroups: [0, 0, 0], own: [0, 0, 0], totals: [0, 0, 0] });
    assert.equal((await look(cleo, ann, [flat])).overall, -5);
    for (const groupId of [...groups, null]) assert.equal((await pay(ben, ann, 5, { groupId })).json.code, "already_settled");
  });
  await check("settle a friend: history and activity show each group's part once", async () => {
    const parts = [["Flat", 50, ben.id], ["Gym", 5.05, ben.id], ["Trip", 20, ann.id], ["", 10, ann.id]];
    for (const [who, withPerson] of [[ann, ben], [ben, ann]]) {
      const { transactions } = await get(who, `/api/friends/${withPerson.id}`);
      const latest = transactions.filter((t) => t.kind === "settlement").slice(0, 4);
      assert.deepEqual(latest.map((t) => [t.group, t.amount, t.payerId]), parts);
      const settls = (await get(who, "/api/settls")).transactions.filter((t) => t.type === "settled").slice(0, 4);
      assert.deepEqual(settls.map((t) => [t.group, t.amount]), parts.map(([group, amount]) => [group, amount]));
    }
    const feed = async (who) =>
      (await get(who, "/api/activity")).activities.filter((a) => a.type === "settlement").map((a) => [a.groupId, a.amount, `${a.actor} ${a.action}`]);
    const inFeed = (groupId, amount) => [groupId, amount, "Ann settled up with Ben"];
    assert.deepEqual(await feed(ann), [inFeed(flat, 50), inFeed(gym, 5.05), inFeed(trip, 20), inFeed(null, 10)]);
    assert.deepEqual(await feed(ben), [inFeed(flat, 50), inFeed(gym, 5.05), inFeed(trip, 20)]);
    assert.deepEqual(await feed(cleo), [inFeed(flat, 50)]);
    for (const who of [ann, ben, cleo]) {
      for (const a of (await get(who, "/api/dashboard")).recentActivity) assert.equal(`${a.name} ${a.description}`, "Ann settled up with Ben");
    }
  });
  await check("settle a friend: the groups can be left, and leaving changes no balance", async () => {
    for (const who of [ann, ben]) {
      for (const groupId of [trip, gym]) assert.equal((await leave(who, groupId)).status, 200);
    }
    assert.equal((await leave(ann, flat)).json.code, "outstanding_balance"); // Cleo still owes Ann
    assert.equal((await leave(ben, flat)).status, 200);
    assert.deepEqual(await look(ben, ann, []), { overall: 0, inGroups: [], own: [], totals: [0, 0, 0] });
    const { overall, totals } = await look(ann, ben, []);
    assert.deepEqual({ overall, totals }, { overall: 0, totals: [5, 0, 5] });
  });
  await check("settle a friend as the one who pays, with an old payment that was never owed", async () => {
    const [a, b] = await newPeople("Dan", "Eve");
    const one = await groupWith("One", a, b);
    const two = await groupWith("Two", a, b);
    await addDebt(one, a, b, 3);
    await addDebt(two, b, a, 4);
    await oldPayment(a, b, 7); // so Eve owes Dan 7 more
    assert.deepEqual(recorded(await paid(b, a, 8)), [[two, 4, b.id], [one, 3, a.id], [null, 7, b.id]]);
    for (const [who, withPerson] of [[a, b], [b, a]]) {
      assert.deepEqual(await look(who, withPerson, [one, two]), { overall: 0, inGroups: [0, 0], own: [0, 0], totals: [0, 0, 0] });
    }
  });
  await check("an old payment without a group doesn't hide what others owe in the totals", async () => {
    const [a, b, c] = await newPeople("Fay", "Gus", "Hal");
    const shared = await groupWith("Shared", a, b, c);
    await addDebt(shared, b, a, 30);
    await addDebt(shared, c, a, 100);
    await oldPayment(b, a, 30);
    await addDebt(shared, b, a, 10);
    assert.deepEqual((await look(a, b, [shared])).totals, [110, 0, 110]);
    assert.deepEqual(recorded(await paid(a, b, 10)), [[shared, 40, b.id], [null, 30, a.id]]);
    assert.deepEqual((await look(a, b, [shared])).totals, [100, 0, 100]);
    // Paid twice (the old way): Fay now owes Gus, and Hal still owes the whole 100.
    await oldPayment(b, a, 30);
    assert.deepEqual((await look(a, b, [shared])).totals, [100, 30, 70]);
    assert.deepEqual((await look(b, a, [shared])).totals, [30, 0, 30]);
  });
  await check("part payment: largest debt first, to the cent, nothing in the other direction", async () => {
    const [a, b] = await newPeople("Ida", "Jon");
    const ids = [];
    for (const [name, amount] of [["P1", 10], ["P2", 10], ["P3", 12.34]]) {
      ids.push(await groupWith(name, a, b));
      await addDebt(ids.at(-1), b, a, amount);
    }
    const [p1, p2, p3] = ids;
    const p4 = await groupWith("P4", a, b);
    await addDebt(p4, a, b, 5);
    await oldPayment(a, b, 10);
    const groups = [p1, p2, p3, p4];
    assert.equal((await look(a, b, groups)).overall, 37.34);

    assert.deepEqual(recorded(await paid(a, b, 12.35)), [[p3, 12.34, b.id], [p1, 0.01, b.id]]);
    // Open now: P2 10, the old payment 10, P1 9.99. The old payment comes after a group of the same size.
    assert.deepEqual(recorded(await paid(b, a, 22.649)), [[p2, 10, b.id], [p1, 2.65, b.id], [null, 10, b.id]]);
    const after = await look(a, b, groups);
    assert.deepEqual([after.overall, after.inGroups], [2.34, [7.34, 0, 0, -5]]);
    assert.deepEqual((await look(b, a, groups)).overall, -2.34);

    assert.equal((await pay(a, b, 0.004)).json.code, "validation_failed");
    assert.deepEqual(recorded(await paid(a, b, 0.01)), [[p1, 0.01, b.id]]);
    assert.deepEqual(recorded(await paid(a, b, 2.33)), [[p1, 7.33, b.id], [p4, 5, a.id]]);
    for (const [who, withPerson] of [[a, b], [b, a]]) {
      assert.deepEqual(await look(who, withPerson, groups), { overall: 0, inGroups: [0, 0, 0, 0], own: [0, 0, 0, 0], totals: [0, 0, 0] });
    }
  });
  await check("settling one group leaves the others alone; leaving it changes no balance", async () => {
    const [a, b] = await newPeople("Kim", "Lou");
    const done = await groupWith("Done", a, b);
    const open = await groupWith("Open", a, b);
    await addDebt(done, b, a, 30);
    await addDebt(open, b, a, 12);
    const part = await paid(a, b, 10, { groupId: done });
    assert.deepEqual(recorded(part), [[done, 10, b.id]]);
    assert.deepEqual(recorded(await paid(a, b, 999, { groupId: done })), [[done, 20, b.id]]);
    const before = await look(a, b, [open]);
    assert.deepEqual(before, { overall: 12, inGroups: [12], own: [12], totals: [12, 0, 12] });
    assert.equal((await leave(a, done)).status, 200);
    assert.deepEqual(await look(a, b, [open]), before);
    assert.deepEqual(await look(b, a, [done, open]).catch((e) => e.message.includes("balanceWithYou")), true); // Kim isn't in Done anymore
    assert.equal((await get(b, `/api/friends/${a.id}`)).friend.balance, -12);
    assert.equal((await leave(b, done)).status, 200);
    assert.deepEqual((await look(b, a, [open])).totals, [0, 12, -12]);
    // The history still has both payments.
    const { transactions } = await get(a, `/api/friends/${b.id}`);
    assert.ok(transactions.some((t) => t.id === `s-${part.settlementId}`));
    assert.equal((await pay(a, b, 5, { groupId: done })).json.code, "not_a_member");
  });
  await check("groups that cancel each other out: settled overall, still settled one by one", async () => {
    const [a, b] = await newPeople("Max", "Nia");
    const plus = await groupWith("Plus", a, b);
    const minus = await groupWith("Minus", a, b);
    await addDebt(plus, b, a, 20);
    await addDebt(minus, a, b, 20);
    const r = await pay(a, b, 20);
    assert.deepEqual([r.status, r.json.code], [400, "already_settled"]);
    assert.equal(await settlementCount(a, b), 0);
    assert.deepEqual(recorded(await paid(a, b, 20, { groupId: plus })), [[plus, 20, b.id]]);
    assert.deepEqual(recorded(await paid(a, b, 20)), [[minus, 20, a.id]]);
    assert.deepEqual(await look(a, b, [plus, minus]), { overall: 0, inGroups: [0, 0], own: [0, 0], totals: [0, 0, 0] });
  });
  await check("settle a friend: a replay returns the same settlements and writes nothing", async () => {
    const [a, b] = await newPeople("Oda", "Pim");
    const groups = [await groupWith("R1", a, b), await groupWith("R2", a, b)];
    for (const g of groups) await addDebt(g, b, a, 15);
    const cid = crypto.randomUUID();
    const logged = async () => (await q(`select count(*)::int n from activity_log where actor_id = $1 and event_type = 'settlement'`, [a.id]))[0].n;
    const json = await paid(a, b, 30, { clientId: cid });
    assert.equal(json.settlements.length, 2);
    assert.equal(await logged(), 2);
    await addDebt(groups[0], b, a, 4); // something to pay again, if the replay were to write
    assert.deepEqual(await paid(a, b, 30, { clientId: cid }), json);
    assert.equal(await settlementCount(a, b), 2);
    assert.equal(await logged(), 2);
    const rows = await q(`select client_id from settlements where id = any($1) order by id`, [json.settlements.map((s) => s.id)]);
    assert.deepEqual(rows.map((r) => r.client_id), [cid, null]);
  });
  await check("a capped payment recognises its retry; a changed one → 409, nothing written", async () => {
    const [a, b, c] = await newPeople("Pia", "Roy", "Sam");
    const g = await groupWith("Cap", a, b, c);
    const g2 = await groupWith("Cap 2", a, b);
    await addDebt(g, b, a, 20);
    await addDebt(g, c, a, 20);
    const sent = { clientId: crypto.randomUUID(), groupId: g, note: "Cash" };
    const json = await paid(a, b, 50, sent);
    assert.deepEqual(recorded(json), [[g, 20, b.id]]);
    await addDebt(g, b, a, 40); // owed again, so a payment would be possible
    await addDebt(g2, b, a, 5);
    const n0 = [await settlementCount(a, b), await settlementCount(a, c)];
    for (const again of [[50, sent], [50.001, { ...sent, note: " Cash " }]]) assert.deepEqual(await paid(a, b, ...again), json);
    conflicts(await pay(a, b, 20, sent)); // what was recorded, but not what was asked
    conflicts(await pay(a, b, 40, sent));
    conflicts(await pay(a, b, 50, { ...sent, note: "Bank transfer" }));
    conflicts(await pay(a, b, 50, { ...sent, note: undefined }));
    conflicts(await pay(a, b, 50, { ...sent, groupId: g2 }));
    conflicts(await pay(a, b, 50, { ...sent, groupId: undefined }));
    conflicts(await pay(a, c, 50, sent));
    assert.deepEqual([await settlementCount(a, b), await settlementCount(a, c)], n0);
    assert.deepEqual(recorded(await paid(a, b, 15, { ...sent, clientId: crypto.randomUUID() })), [[g, 15, b.id]]);
  });
  await check("two versions of a payment at the same moment: one recorded, one 409", async () => {
    for (let round = 0; round < 8; round++) {
      const [a, b, c] = await newPeople("Tia", "Uli", "Val");
      const g = await groupWith("Versions", a, b, c);
      await addDebt(g, b, a, 30);
      await addDebt(g, c, a, 30);
      const sent = { clientId: crypto.randomUUID() };
      // Another amount (same two people, one waits for the other) or another person (nobody waits).
      const answers = await Promise.all([pay(a, b, 10, sent), round % 2 ? pay(a, c, 10, sent) : pay(a, b, 12, sent)]);
      assert.equal((await settlementCount(a, b)) + (await settlementCount(a, c)), 1);
      const [ok, refused] = answers[0].status === 200 ? answers : answers.reverse();
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      conflicts(refused);
    }
    // With two different people the unique index decides, and the API turns its error into the 409.
    for (let i = errors.length - 1; i >= 0; i--) {
      if (/record_settlement .*"23505".*settlements_created_by_client_id_idx/.test(String(errors[i]))) errors.splice(i, 1);
    }
  });
  await check("simultaneous payments don't overpay", async () => {
    const cid = () => ({ clientId: crypto.randomUUID() });
    for (let round = 0; round < 5; round++) {
      const same = cid();
      const races = [
        (a, b) => [pay(a, b, 35), pay(b, a, 35)], // both people
        (a, b) => [pay(a, b, 35, cid()), pay(a, b, 35, cid()), pay(a, b, 35)], // one person, several times
        (a, b, g) => [pay(a, b, 35), pay(b, a, 25, { groupId: g })], // everything and one group
        (a, b) => [pay(a, b, 35, same), pay(a, b, 35, same)], // one request and its retry
      ];
      for (const [i, race] of races.entries()) {
        const [a, b] = await newPeople("Quin", "Rae");
        const groups = [await groupWith("S1", a, b), await groupWith("S2", a, b)];
        await addDebt(groups[0], b, a, 25);
        await addDebt(groups[1], b, a, 10);
        const answers = await Promise.all(race(a, b, groups[0]));
        for (const r of answers) assert.ok(r.status === 200 || r.json.code === "already_settled", JSON.stringify(r.json));
        const view = await look(a, b, groups);
        assert.deepEqual([view.overall, view.inGroups], [0, [0, 0]], `race ${i}`);
        assert.equal(await settlementCount(a, b), 2, `race ${i}`);
        if (i === 3) assert.deepEqual(answers[0].json, answers[1].json);
      }
    }
  });

  // Straight to the database API, as anyone with an account could.
  const rpc = async (who, args) => {
    const r = await fetch(`${urls.rest}/rpc/record_settlement`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${token(uid(who.n))}` } : {}) },
      body: JSON.stringify(args),
    });
    return { status: r.status, json: await r.json() };
  };
  await check("outsiders and signed-out callers can't record anything", async () => {
    const [a, b, outsider] = await newPeople("Sue", "Tom", "Uma");
    const g = await groupWith("Private", a, b);
    await addDebt(g, b, a, 40);
    const total = async () => (await q(`select count(*)::int n from settlements`))[0].n;
    const n0 = await total();
    for (const person of [a, b]) {
      assert.deepEqual(await rpc(outsider, { p_other_id: person.id, p_amount: 5 }), { status: 200, json: [] });
      assert.equal((await rpc(outsider, { p_other_id: person.id, p_amount: 5, p_group_id: g })).json.code, "42501");
      assert.equal((await pay(outsider, person, 5)).json.code, "already_settled");
      assert.equal((await pay(outsider, person, 5, { groupId: g })).json.code, "not_a_member");
    }
    const signedOut = await rpc(null, { p_other_id: a.id, p_amount: 5 });
    assert.equal(signedOut.status, 401);
    assert.equal(signedOut.json.code, "42501");
    assert.equal((await rpc(a, { p_other_id: a.id, p_amount: 5 })).json.code, "22023");
    assert.equal((await rpc(a, { p_other_id: b.id, p_amount: -5 })).json.code, "22023");
    assert.equal(await total(), n0);
  });

  // Settlements written straight through the database API, without record_settlement().
  const insertRows = async (who, rows) => {
    const r = await fetch(`${urls.rest}/settlements`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token(uid(who.n))}` },
      body: JSON.stringify(rows),
    });
    return r.status === 201 ? "ok" : (await r.json()).code;
  };
  const settlement = (groupId, payer, payee, amount) => ({
    ...(groupId === undefined ? {} : { group_id: groupId }),
    payer_id: payer.id,
    payee_id: payee.id,
    amount,
  });
  const paidTo = async (payee, payer) =>
    cents(
      (
        await q(
          `select coalesce(sum(case when payer_id = $1 then amount else -amount end), 0) n
          from settlements where payer_id in ($1, $2) and payee_id in ($1, $2)`,
          [payer.id, payee.id],
        )
      )[0].n,
    );
  await check("settlements written together count each other", async () => {
    const [a, b] = await newPeople("Abe", "Bea");
    const g = await groupWith("Together", a, b);
    await addDebt(g, b, a, 50);
    for (const who of [a, b]) {
      for (const [what, rows] of [
        ["in a group", [settlement(g, b, a, 50), settlement(g, b, a, 50)]],
        ["without a group", [settlement(null, b, a, 50), settlement(null, b, a, 50)]],
        ["group left out", [settlement(undefined, b, a, 50), settlement(undefined, b, a, 50)]],
        ["both", [settlement(g, b, a, 50), settlement(null, b, a, 50)]],
        ["small amounts", Array(101).fill(settlement(g, b, a, 0.5))],
        ["fractions of a cent", Array(2).fill(settlement(g, b, a, 0.004))],
      ]) assert.equal(await insertRows(who, rows), "42501", what);
    }
    assert.equal(await settlementCount(a, b), 0);
    assert.equal(await insertRows(b, [settlement(g, b, a, 20), settlement(g, b, a, 30)]), "ok");
    assert.equal(await insertRows(b, settlement(g, b, a, 0.01)), "42501");
    assert.equal(await paidTo(a, b), 5000);
  });
  await check("a settlement without a group only covers what is owed outside groups", async () => {
    const [a, b] = await newPeople("Cal", "Dot");
    const g = await groupWith("Outside", a, b);
    await addDebt(g, b, a, 50);
    assert.equal(await insertRows(b, settlement(null, b, a, 50)), "42501");
    await oldPayment(a, b, 10); // now 10 is owed outside the group, 60 in total
    assert.equal(await insertRows(b, settlement(null, b, a, 10.01)), "42501");
    assert.equal(await insertRows(b, settlement(null, b, a, 10)), "ok");
    assert.equal(await insertRows(b, settlement(null, b, a, 0.01)), "42501");
    assert.equal(await insertRows(b, settlement(g, b, a, 50)), "ok");
    assert.deepEqual((await look(a, b, [g])).inGroups, [0]);
    assert.equal((await look(a, b, [g])).overall, 0);
  });
  await check("settlements at the same moment: together no more than what's owed", async () => {
    for (const direct of [1, 2]) {
      const [a, b] = await newPeople("Eli", "Flo");
      const g = await groupWith("Moment", a, b);
      await addDebt(g, b, a, 25);
      // All direct, then every other one through the API.
      const answers = await Promise.all(
        Array.from({ length: 20 }, async (_, i) => {
          if (i % direct === 0) return insertRows(i % 4 ? a : b, settlement(g, b, a, 10));
          const r = await pay(a, b, 10);
          return r.status === 200 ? "ok" : r.json.code;
        }),
      );
      assert.ok(answers.every((x) => ["ok", "42501", "already_settled"].includes(x)), answers.join());
      const total = await paidTo(a, b);
      assert.ok(total <= 2500 && total >= 2000, String(total));
    }
  });
  await check("paying everything works with shares of half a cent", async () => {
    const [a, b] = await newPeople("Gia", "Hal");
    const groups = [await groupWith("Half 1", a, b), await groupWith("Half 2", a, b)];
    for (const g of groups) await addDebt(g, b, a, 5.005);
    // 10.01 is owed and 5.01 in each group, so a cent goes back without a group.
    const json = await paid(b, a, 100);
    assert.deepEqual(recorded(json), [[groups[0], 5.01, b.id], [groups[1], 5.01, b.id], [null, 0.01, a.id]]);
    assert.equal((await pay(b, a, 1)).json.code, "already_settled");
  });
  await check("the function behind the settlement check can't be called through the database API", async () => {
    const [a] = await newPeople("Ida");
    const call = (headers) =>
      fetch(`${urls.rest}/rpc/check_new_settlement`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token(uid(a.n))}`, ...headers },
        body: JSON.stringify({ p_group_id: null, p_payer_id: 1, p_payee_id: 2, p_amount: 1 }),
      });
    assert.equal((await call({})).status, 404);
    assert.equal((await call({ "content-profile": "private" })).status, 406);
    const [{ anon }] = await q(`select has_function_privilege('anon', 'private.check_new_settlement(bigint, bigint, bigint, numeric)', 'execute') as anon`);
    assert.equal(anon, false);
  });

  // ---------- amounts of an expense ----------
  await check("an expense's shares and payer are real amounts that add up to the total", async () => {
    const [a, b] = await newPeople("Jan", "Kim");
    const g = await groupWith("Shares", a, b);
    const call = async (method, path, body) => {
      const r = await fetch(`${urls.rest}/${path}`, {
        method,
        headers: { "content-type": "application/json", authorization: `Bearer ${token(uid(a.n))}` },
        body: JSON.stringify(body),
      });
      return r.ok ? "ok" : (await r.json()).code;
    };
    const create = (total, first, second) =>
      call("POST", "rpc/create_expense", {
        p_group_id: g,
        p_description: "Shares",
        p_amount: total,
        p_paid_by: a.id,
        p_splits: [{ user_id: a.id, amount: first }, { user_id: b.id, amount: second }],
      });
    const count = async () => (await q(`select count(*)::int n from expenses where group_id = $1`, [g]))[0].n;
    for (const args of [[10, 20, -10], [10, 10, "NaN"], [10, "Infinity", 0], [10, 50, 50], [10, 5, 4.98], ["NaN", 5, 5], [-10, -5, -5], [0, 0, 0]]) {
      assert.equal(await create(...args), "23514", args.join());
    }
    assert.equal(await count(), 0);
    for (const args of [[10, 10, 0], [10, 3.33, 6.66], [10.01, 5.005, 5.005], [10, 5, 5]]) {
      assert.equal(await create(...args), "ok", args.join());
    }
    assert.equal(await count(), 4);

    const [{ id }] = await q(`select max(id) id from expenses where group_id = $1`, [g]);
    for (const amount of ["NaN", -5, 99]) {
      assert.equal(await call("PATCH", `expenses?id=eq.${id}`, { value_amout: amount }), "23514");
      assert.equal(await call("PATCH", `paid_by?expense_id=eq.${id}`, { tot_paid: amount }), "23514");
      assert.equal(await call("PATCH", `expense_split?expense_id=eq.${id}`, { amount_owed: amount }), "23514");
      assert.equal(await call("POST", "expense_split", { expense_id: id, user_id: b.id, amount_owed: amount }), "23514");
    }
    assert.equal(await call("PATCH", `expenses?id=eq.${id}`, { description: "Renamed" }), "ok");
    assert.equal((await look(a, b, [g])).overall, 0 + 6.66 + 5.01 + 5);
  });
  await check("shares added to one expense at the same moment still add up", async () => {
    const [a, b] = await newPeople("Lou", "Mia");
    const g = await groupWith("Same moment", a, b);
    const [{ id }] = await q(`insert into expenses(group_id, description, value_amout, created_by) values ($1, 'x', 10, $2) returning id`, [g, a.id]);
    const add = () =>
      fetch(`${urls.rest}/expense_split`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token(uid(a.n))}` },
        body: JSON.stringify({ expense_id: id, user_id: b.id, amount_owed: 10 }),
      });
    const answers = await Promise.all(Array.from({ length: 10 }, add));
    assert.equal(answers.filter((r) => r.ok).length, 1);
  });

  await check("settlements inserted through the database API: only what's owed, by the one who owes it", async () => {
    const [a, b, c, outsider] = await newPeople("Abe", "Bea", "Cal", "Dot");
    const g = await groupWith("Direct", a, b, c);
    const g2 = await groupWith("Direct 2", a, b);
    await addDebt(g, b, a, 30);
    await addDebt(g, c, b, 9);
    await addDebt(g2, a, b, 10);
    const insert = async (who, rows) => {
      const r = await fetch(`${urls.rest}/settlements`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token(uid(who.n))}` },
        body: JSON.stringify(rows),
      });
      return r.status === 201 ? "ok" : (await r.json()).code;
    };
    const row = (group_id, payer, payee, amount) => ({ group_id, payer_id: payer.id, payee_id: payee.id, amount });
    const total = async () => (await q(`select count(*)::int n from settlements`))[0].n;
    const n0 = await total();
    for (const [what, who, refused] of [
      ["a cent too much", a, row(g, b, a, 30.01)],
      ["the wrong direction", a, row(g, a, b, 1)],
      ["the wrong direction, by the other person", b, row(g, a, b, 1)],
      ["more than the overall balance, without a group", a, row(null, b, a, 20.01)],
      ["a group where it's the other way round", a, row(g2, b, a, 1)],
      ["someone else's debt", a, row(g, c, b, 9)],
      ["someone outside the group", outsider, row(g, b, a, 1)],
      ["someone who owes nothing", a, row(g, c, a, 1)],
      ["themselves", a, row(g, a, a, 1)],
      ["one good and one bad row", a, [row(g, b, a, 1), row(g, b, a, 31)]],
    ]) assert.equal(await insert(who, refused), "42501", what);
    assert.equal(await total(), n0);

    assert.equal(await insert(a, row(g, b, a, 12)), "ok"); // by the one who is owed
    assert.equal(await insert(b, row(g, b, a, 18.01)), "42501"); // the first one counts
    assert.equal(await insert(b, row(g, b, a, 18)), "ok"); // by the one who owes
    assert.equal(await insert(a, row(null, a, b, 10.01)), "42501");
    assert.equal(await insert(a, row(g2, a, b, 10)), "ok");
    assert.equal(await total(), n0 + 3);
  });
  await check("the function behind the balance check can't be called through the database API", async () => {
    const [a, b] = await newPeople("Eli", "Flo");
    const call = (headers) =>
      fetch(`${urls.rest}/rpc/my_balances_with`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token(uid(a.n))}`, ...headers },
        body: JSON.stringify({ p_other_id: b.id }),
      });
    assert.equal((await call({})).status, 404);
    assert.equal((await call({ "content-profile": "private" })).status, 406);
    const [grants] = await q(
      `select has_function_privilege('anon', f, 'execute') as anon, has_schema_privilege('anon', 'private', 'usage') as anon_schema,
        (select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = f) as safe
      from (select 'private.my_balances_with(bigint, bigint)'::regprocedure as f) x`,
    );
    assert.deepEqual(grants, { anon: false, anon_schema: false, safe: true });
  });
  await check("a payment reads the balances once, and once more for each settlement it writes", async () => {
    const [a, b] = await newPeople("Gia", "Hank");
    for (let i = 0; i < 12; i++) await addDebt(await groupWith(`Many ${i}`, a, b), b, a, 5 + i);
    await db.query("begin");
    try {
      await db.query("set local track_functions = 'all'");
      await db.query("set local role authenticated");
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid(a.n), role: "authenticated" })]);
      assert.equal((await q(`select * from record_settlement($1, 1000)`, [b.id])).length, 12);
      await db.query("reset role");
      const calls = await q(
        `select proname, pg_stat_get_xact_function_calls(oid)::int as n from pg_proc
        where proname in ('my_balances_with', 'get_friend_balances') and pg_stat_get_xact_function_calls(oid) > 0`,
      );
      assert.deepEqual(calls, [{ proname: "my_balances_with", n: 13 }]);
    } finally {
      await db.query("rollback");
    }
  });
  await check("20 payments at the same moment: together no more than what's owed", async () => {
    const [a, b] = await newPeople("Ike", "Jan");
    const groups = [await groupWith("T1", a, b), await groupWith("T2", a, b)];
    await addDebt(groups[0], b, a, 25);
    await addDebt(groups[1], b, a, 10);
    const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? pay(a, b, 3) : pay(b, a, 3))));
    for (const r of answers) assert.ok(r.status === 200 || r.json.code === "already_settled", JSON.stringify(r.json));
    assert.equal(answers.filter((r) => r.status === 200).length, 12); // 11 x 3 and the last 2
    const [{ paid: sum }] = await q(`select sum(amount) as paid from settlements where payer_id = $1 and payee_id = $2`, [b.id, a.id]);
    assert.equal(cents(sum), 3500);
    assert.deepEqual((await look(a, b, groups)).inGroups, [0, 0]);
  });
  await check("a connection lost during a payment leaves nothing; the retry records it once", async () => {
    const [a, b] = await newPeople("Kay", "Leo");
    for (let i = 0; i < 3; i++) await addDebt(await groupWith(`Lost ${i}`, a, b), b, a, 10);
    const clientId = crypto.randomUUID();
    const lost = await connect();
    lost.on("error", () => {});
    await lost.query("begin");
    await lost.query("set local role authenticated");
    await lost.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid(a.n), role: "authenticated" })]);
    assert.equal((await lost.query(`select * from record_settlement($1, 30, null, null, $2, 'x')`, [b.id, clientId])).rows.length, 3);
    const retry = pay(a, b, 30, { clientId }); // waits for the first one
    await sleep(100);
    lost.connection.stream.destroy();
    const first = await retry;
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal(first.json.settlements.length, 3);
    assert.deepEqual((await pay(a, b, 30, { clientId })).json, first.json);
    assert.equal(await settlementCount(a, b), 3);
  });

  // ---------- settling up: random histories ----------
  // Straight in SQL, each history in a transaction that is rolled back, against a second implementation
  // of the rules in JavaScript, in cents.
  await check("one payment waits for another one between the same two people", async () => {
    const [a, b] = await newPeople("Vic", "Wyn");
    await addDebt(await groupWith("Wait", a, b), b, a, 20);
    const [one, two] = [await connect(), await connect()];
    try {
      const start = async (client, who) => {
        await client.query("begin");
        await client.query("set local role authenticated");
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid(who.n), role: "authenticated" })]);
      };
      await start(one, a);
      await start(two, b);
      assert.equal((await one.query(`select * from record_settlement($1, 20)`, [b.id])).rows.length, 1);
      let finished = false;
      const second = two.query(`select * from record_settlement($1, 20)`, [a.id]).finally(() => (finished = true));
      await sleep(300);
      assert.equal(finished, false, "the second payment didn't wait");
      await one.query("commit");
      assert.deepEqual((await second).rows, []);
      await two.query("commit");
    } finally {
      await one.end();
      await two.end();
    }
    assert.equal(await settlementCount(a, b), 1);
  });

  const HISTORIES = 400;
  await check(`${HISTORIES} random histories: overall = groups + remainder, for part and full payments`, async () => {
    let state32 = seed;
    const random = () => {
      state32 = (state32 + 0x6d2b79f5) | 0;
      let t = Math.imul(state32 ^ (state32 >>> 15), 1 | state32);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min, max) => min + Math.floor(random() * (max - min + 1));
    const one = (list) => list[int(0, list.length - 1)];
    const people = await newPeople("Xan", "Yve", "Zed");
    const asUser = async (who, sql, params) => {
      await db.query("set local role authenticated");
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid(who.n), role: "authenticated" })]);
      const rows = await q(sql, params);
      await db.query("reset role");
      return rows;
    };
    const seen = { part: 0, full: 0, offset: 0, remainder: 0, left: 0, settled: 0 };

    for (let i = 0; i < HISTORIES; i++) {
      const where = `history ${i}`;
      await db.query("begin");
      try {
        // Only this history (the rollback brings everything back): the policies run on every row.
        await db.query("truncate expenses, expense_split, paid_by, settlements, group_members, groups cascade");
        const groups = [];
        const ledger = []; // { group, from, to, amount }: `from` owes `to` (a payment is a debt back)
        for (let g = int(1, 5); g > 0; g--) groups.push({ id: await groupWith(`H${g}`, ...people), members: new Set(people) });
        for (const g of groups) {
          for (let e = int(0, 4); e > 0; e--) {
            const [from, to] = [one(people), one(people)];
            if (from === to) continue;
            const amount = random() < 0.2 ? 1000 : int(1, 9000);
            await addDebt(g.id, from, to, amount / 100);
            ledger.push({ group: g, from, to, amount });
          }
        }
        for (let p = int(0, 4); p > 0; p--) {
          const [payer, payee] = [one(people), one(people)];
          if (payer === payee) continue;
          const g = random() < 0.5 ? null : one(groups);
          const amount = int(1, 6000);
          await q(`insert into settlements(group_id, payer_id, payee_id, amount) values ($1, $2, $3, $4)`, [g?.id ?? null, payer.id, payee.id, amount / 100]);
          ledger.push({ group: g, from: payee, to: payer, amount });
        }
        for (const g of groups) {
          for (const p of people) {
            if (random() < 0.9) continue;
            await q(`delete from group_members where group_id = $1 and user_id = $2`, [g.id, p.id]);
            g.members.delete(p);
            seen.left++;
          }
        }

        const expected = (who, withPerson) => {
          const parts = new Map(groups.filter((g) => g.members.has(who)).map((g) => [g.id, 0]));
          parts.set(null, 0);
          for (const l of ledger) {
            const key = l.group?.id ?? null;
            if (!parts.has(key)) continue;
            if (l.from === withPerson && l.to === who) parts.set(key, parts.get(key) + l.amount);
            if (l.from === who && l.to === withPerson) parts.set(key, parts.get(key) - l.amount);
          }
          return parts;
        };
        const sum = (parts) => [...parts.values()].reduce((total, n) => total + n, 0);
        // What the database says for everyone, checked against the ledger.
        const verify = async (when) => {
          for (const who of people) {
            let net = 0;
            // In every group, and overall (no group).
            const rows = await asUser(
              who,
              `select g as group_id, f.user_id, f.balance from unnest($1::bigint[]) g cross join lateral get_friend_balances(null, g) f`,
              [[null, ...groups.filter((g) => g.members.has(who)).map((g) => g.id)]],
            );
            const found = new Map(rows.map((r) => [`${r.user_id} in ${r.group_id ?? "total"}`, cents(r.balance)]));
            for (const withPerson of people) {
              if (withPerson === who) continue;
              const parts = expected(who, withPerson);
              for (const [group, balance] of parts) {
                const key = `${withPerson.id} in ${group ?? "total"}`;
                assert.equal(found.get(key) ?? 0, group === null ? sum(parts) : balance, `${where} ${when}: ${who.name} with ${key}`);
              }
              net += sum(parts);
            }
            const [t] = await asUser(who, `select * from get_balance_totals()`);
            const owedToYou = cents(t.claims) - cents(t.received);
            const youOwe = cents(t.debts) - cents(t.sent);
            assert.equal(owedToYou - youOwe, net, `${where} ${when}: net of ${who.name}`);
            assert.ok(owedToYou >= 0 && youOwe >= 0, `${where} ${when}: totals of ${who.name} ${owedToYou} ${youOwe}`);
          }
        };
        const settle = async (who, withPerson, amount) => {
          const parts = expected(who, withPerson);
          const overall = sum(parts);
          const sign = Math.sign(overall);
          const total = Math.min(amount, Math.abs(overall));
          const full = total === Math.abs(overall);
          let left = total;
          const order = [...parts].sort(([g1, b1], [g2, b2]) => sign * (b2 - b1) || (g1 ?? Infinity) - (g2 ?? Infinity));
          const want = [];
          for (const [group, balance] of overall === 0 ? [] : order) {
            const take = full ? Math.abs(balance) : Math.min(Math.max(0, sign * balance), left);
            left -= take;
            if (take > 0) want.push({ group, amount: take, payer: balance > 0 ? withPerson : who });
          }
          want.sort((x, y) => (x.group === null) - (y.group === null)); // the remainder is written last
          const rows = await asUser(who, `select * from record_settlement($1, $2)`, [withPerson.id, amount / 100]);
          assert.deepEqual(
            rows.map((r) => [r.group_id === null ? null : Number(r.group_id), cents(r.amount), Number(r.payer_id), r.created]),
            want.map((w) => [w.group, w.amount, w.payer.id, true]),
            `${where}: settlements`,
          );
          const signed = want.reduce((s, w) => s + (w.payer === withPerson ? w.amount : -w.amount), 0);
          assert.equal(signed, sign * total, `${where}: adds up to the payment`);
          for (const w of want) {
            ledger.push({ group: groups.find((g) => g.id === w.group) ?? null, from: w.payer === who ? withPerson : who, to: w.payer, amount: w.amount });
          }
          const now = expected(who, withPerson);
          assert.equal(Math.abs(sum(now)), Math.abs(overall) - total, `${where}: what stays open`);
          for (const [group, balance] of now) {
            assert.ok(full && overall !== 0 ? balance === 0 : balance === parts.get(group) || balance * parts.get(group) >= 0, `${where}: sign in ${group}`);
          }
          seen.offset += Number(full && want.some((w) => (w.payer === withPerson) !== overall > 0));
          seen.remainder += Number(want.some((w) => w.group === null));
          return overall;
        };

        const who = one(people);
        const withPerson = one(people.filter((p) => p !== who));
        await verify("before");
        const open = Math.abs(sum(expected(who, withPerson)));
        if (open > 1) {
          await settle(who, withPerson, int(1, open - 1));
          await verify("after a part payment");
          seen.part++;
        }
        if ((await settle(who, withPerson, Math.max(1, open) + int(0, 1) * 1000)) === 0) seen.settled++;
        else {
          await verify("after paying everything");
          seen.full++;
        }
      } finally {
        await db.query("rollback");
      }
    }
    console.log(`Random histories: ${JSON.stringify(seen)}`);
    assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen));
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

  // ---------- Supabase failing ----------
  await check("a failed query is a 500, never empty data, not found or signed out", async () => {
    const paths = [
      "/api/account", "/api/notifications", "/api/dashboard", "/api/activity", "/api/groups", `/api/groups/${gid}`, "/api/groups/invites",
      `/api/groups/${gid}/invites`, "/api/friends", "/api/settls", "/api/balances/summary", "/api/users?q=User", `/api/users?q=${email(12)}`,
    ];
    const [{ friend }] = await q(
      `select case when user_id_1=1 then user_id_2 else user_id_1 end friend from friendships where status='accepted' and 1 in (user_id_1,user_id_2) limit 1`,
    );
    paths.push(`/api/friends/${friend}`);
    const wrong = [];
    try {
      for (const p of paths) {
        // Fail the first call, then only the second, and so on, until none is left to fail.
        for (let nth = 0, hit = true; hit; nth++) {
          let n = 0;
          hit = false;
          state.fault = (_, url) => {
            if (!url.pathname.startsWith("/rest/v1") || n++ !== nth) return;
            hit = true;
            return Response.json({ code: "57014", message: "canceling statement due to statement timeout" }, { status: 500 });
          };
          const r = await api("GET", p, { user: 1 });
          if (hit ? r.status !== 500 || r.json.code !== "server_error" : r.status !== 200) wrong.push(`${p} call ${nth}: ${r.status} ${r.json.code}`);
        }
      }
    } finally {
      state.fault = undefined;
    }
    assert.deepEqual(wrong, []);
  });
  await check("an id that can't exist is a 4xx, not a failed query", async () => {
    const got = [];
    for (const [method, p, body] of [
      ["GET", "/api/groups/1.5"], ["GET", "/api/groups/1e30/invites"], ["GET", "/api/friends/1.5"],
      ["POST", "/api/friendships", { userId: 1.5 }], ["PATCH", "/api/groups/invites/1.5", { action: "accept" }],
    ]) got.push((await api(method, p, { user: 1, body })).status);
    assert.deepEqual(got, [404, 403, 400, 400, 400]);
  });
  await check("a read is tried once more when Supabase is briefly unavailable, a change isn't", async () => {
    const seen = {};
    state.fault = (request, url) => {
      const key = `${request.method} ${url.pathname}`;
      seen[key] = (seen[key] ?? 0) + 1;
      if (seen[key] === 1) return Response.json({ message: "unavailable" }, { status: 503 });
    };
    try {
      assert.equal((await api("GET", "/api/groups", { user: 1 })).status, 200);
      assert.equal((await api("POST", "/api/groups", { user: 1, body: { name: "Never saved" } })).status, 500);
      assert.equal(seen["POST /rest/v1/groups"], 1);
    } finally {
      state.fault = undefined;
    }
  });
  await check("no answer from Supabase: a 500 before the app gives up at 15 s", async () => {
    state.fault = (_, url) => (url.pathname.startsWith("/rest/v1") ? new Promise(() => {}) : undefined);
    try {
      const started = Date.now();
      const r = await api("GET", "/api/groups", { user: 1 });
      assert.equal(r.status, 500);
      assert.equal(r.json.code, "server_error");
      assert.ok(Date.now() - started < 14_000, `${Date.now() - started} ms`);
    } finally {
      state.fault = undefined;
    }
  });

  // ---------- unknown routes ----------
  // Receipts are read on the phone; the endpoint that read them on the server is gone.
  await check("receipt scanning is gone: 404 JSON", async () => {
    const form = new FormData();
    form.append("image", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" }), "r.jpg");
    const r = await api("POST", "/api/receipts/scan", { user: 2, form });
    assert.equal(r.status, 404);
    assert.match(r.type, /json/);
    assert.equal(r.json.success, false);
    assert.equal(r.json.code, "not_found");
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

  // Queues n notifications for one person with this many devices, and removes them all afterwards.
  const withQueue = async ({ n, devices, person = other }, fn) => {
    const kept = await q(`delete from push_tokens where user_id=$1 returning token, platform`, [person]);
    await q(`insert into push_tokens(user_id, token, platform) select $1, 'ExponentPushToken[queue-' || i || ']', 'ios' from generate_series(1, $2::int) i`, [person, devices]);
    const [{ last }] = await q(`select coalesce(max(id), 0)::bigint as last from notifications`);
    await q(`insert into notifications(user_id, actor_id, type, payload) select $1, 1, 'friend_request', '{}' from generate_series(1, $2::int)`, [person, n]);
    state.expo.length = state.calls.length = 0;
    const count = async () => {
      const rows = await q(`select push_state, count(*)::int n from notifications where id > $1 group by 1`, [last]);
      return Object.fromEntries(rows.map((r) => [r.push_state, r.n]));
    };
    try {
      await fn({ count, last });
    } finally {
      state.answerExpo = null;
      await q(`delete from notifications where id > $1`, [last]);
      await q(`delete from push_tokens where user_id=$1`, [person]);
      for (const t of kept) await q(`insert into push_tokens(user_id, token, platform) values ($1, $2, $3)`, [person, t.token, t.platform]);
    }
  };
  const sentOnce = () => {
    const keys = state.expo.flatMap((c) => c.body).map((m) => `${m.to} ${m.data.notificationId}`);
    assert.equal(new Set(keys).size, keys.length, "a push was sent twice");
    return keys.length;
  };
  await check("an empty cron run is one request", async () => {
    await q(`update notifications set push_state = 'skipped' where push_state in ('pending', 'sending')`);
    state.calls.length = 0;
    await H.scheduled();
    assert.equal(state.calls.length, 1, state.calls.join());
  });
  await check("cron: 10 devices each stays under 50 requests and 600 messages a second, nothing twice", async () => {
    await withQueue({ n: 300, devices: 10 }, async ({ count }) => {
      await H.scheduled();
      assert.ok(state.calls.length <= 48, `${state.calls.length} requests`);
      assert.equal(sentOnce(), 2000);
      assert.deepEqual(await count(), { sent: 200, pending: 100 });
      for (const { at } of state.expo) {
        const second = state.expo.filter((c) => c.at >= at && c.at < at + 1000).reduce((n, c) => n + c.body.length, 0);
        assert.ok(second <= 600, `${second} messages in a second`);
      }
    });
  });
  await check("cron stops after one round when Expo is down, and the rest keeps its attempts", async () => {
    await withQueue({ n: 300, devices: 1 }, async ({ count, last }) => {
      state.answerExpo = () => Response.json({ errors: [{ code: "TOO_MANY_REQUESTS" }] }, { status: 429 });
      await H.scheduled();
      assert.equal(state.expo.length, 1);
      assert.deepEqual(await count(), { pending: 300 });
      const [{ n }] = await q(`select count(*)::int n from notifications where id > $1 and push_attempts = 1`, [last]);
      assert.equal(n, 100);
    });
  });
  await check("a request sends a small part of a backlog", async () => {
    await withQueue({ n: 300, devices: 1 }, async ({ count }) => {
      const r = await api("POST", "/api/expenses", { user: 1, body: { ...taxi, clientId: crypto.randomUUID() } });
      assert.equal(r.status, 200);
      await sleep(6000);
      const pushCalls = state.calls.filter((c) => /exp\.host|push_notifications/.test(c)).length;
      assert.ok(pushCalls <= 14, `${pushCalls} requests`);
      assert.ok(sentOnce() <= 200);
      assert.equal((await count()).sending, undefined);
    });
  });
  await check("a claim settles at most 5,000 that can't be sent and never returns the others", async () => {
    await withQueue({ n: 0, devices: 1 }, async ({ count, last }) => {
      await q(`insert into notifications(user_id, actor_id, type, payload, read, created_at)
        select $1, 1, 'friend_request', '{}', i % 2 = 0, case when i % 2 = 0 then now() else now() - interval '2 days' end from generate_series(1, 6000) i`, [other]);
      await q(`insert into notifications(user_id, actor_id, type, payload, push_state, push_attempts, push_claimed_at)
        values ($1, 1, 'friend_request', '{}', 'sending', 3, now() - interval '6 minutes')`, [other]);
      const [{ id }] = await q(`insert into notifications(user_id, actor_id, type, payload) values ($1, 1, 'friend_request', '{}') returning id`, [other]);
      const claim = async () => (await q(`select notification_id from claim_push_notifications(500)`)).map((r) => String(r.notification_id));
      assert.deepEqual(await claim(), [String(id)]);
      assert.deepEqual(await count(), { skipped: 5000, pending: 1000, sending: 2 });
      assert.deepEqual(await claim(), []);
      assert.deepEqual(await count(), { skipped: 6000, failed: 1, sending: 1 });
      assert.equal((await q(`select push_attempts from notifications where id=$1 and id > $2`, [id, last]))[0].push_attempts, 1);
    });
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
