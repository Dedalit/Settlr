// node scripts/compare-access.js <change.sql> [--before <file.sql>] [--mutations]
// Does a change to the access rules (policies, grants, functions they use) alter who can do what?
//
// Runs as many different people: the exact rows each can read in every table, the balance functions, and
// thousands of inserts, updates and deletes, allowed and refused. Once with the rules as they are, once
// after <change.sql>, and lists every difference. Exits 1 if there is one.
//
//   --before <file>  SQL to run first, for a database that already contains the change (its rollback)
//   --mutations      also break the rules on purpose, one at a time, and check that each is noticed
//
// Needs Postgres running (`pnpm start`). Everything happens in one transaction that is rolled back, on its
// own test data, so the database is left as it was.
import fs from "node:fs";
import { connect } from "./lib/db.js";
import { uid } from "./lib/jwt.js";

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
const beforeFile = option("--before");
const withMutations = args.includes("--mutations");
const changeFile = args.find((a) => !a.startsWith("--"));
if (!changeFile) {
  console.error("Usage: node scripts/compare-access.js <change.sql> [--before <file.sql>] [--mutations]");
  process.exit(2);
}

const TABLES = ["users", "groups", "group_members", "expenses", "expense_split", "paid_by", "settlements", "friendships", "group_invites", "notifications", "activity_log", "push_tokens"];
const USERS = 18;
const GROUPS = 14;

// Who is who, on top of the generated members (user u is in group g when (u * 5 + g * 3) % 7 < 2):
const PEOPLE = {
  1: "member", 2: "member", 3: "member", 4: "left group 1", 5: "created group 5 and left", 6: "member",
  7: "pending invite to 7", 8: "accepted invite to 8, not a member", 9: "declined invite to 9", 10: "member",
  11: "in no group", 12: "deleted account, old token", 13: "member twice in group 3", 14: "member", 15: "member",
  16: "member", 17: "creator, in no group", 18: "member",
};
const callers = [
  ...Object.entries(PEOPLE).map(([id, what]) => ({ name: `user ${id} (${what})`, id: Number(id), role: "authenticated", sub: uid(Number(id)) })),
  { name: "login without a profile", id: 99, role: "authenticated", sub: uid(999) },
  { name: "no user in the token", id: 1, role: "authenticated", sub: null },
  { name: "anon", id: 1, role: "anon", sub: null },
];

const SCENARIO = `
  truncate auth.users, ${TABLES.map((t) => `public.${t}`).join(", ")} cascade;
  set local session_replication_role = replica;
  insert into auth.users (id, email, email_confirmed_at)
    select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'u' || i || '@example.test', now() from generate_series(1, ${USERS}) i where i <> 12;
  insert into public.users (id, full_name, username, auth_id)
    select i, case when i = 12 then 'Deleted user' else 'User ' || i end, case when i <> 12 then 'u' || i end,
      case when i <> 12 then ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid end from generate_series(1, ${USERS}) i;
  insert into public.groups (id, group_name, created_by) select g, 'Group ' || g, case when g in (7, 8, 9, 13, 14) then 17 else g end from generate_series(1, ${GROUPS}) g;
  insert into public.group_members (id, user_id, group_id)
    select row_number() over (order by g, u), u, g from generate_series(1, ${GROUPS - 1}) g, generate_series(1, ${USERS}) u
    where ((u * 5 + g * 3) % 7 < 2 or u = g) and u not in (11, 17)
      and (u, g) not in ((4, 1), (5, 5), (7, 7), (8, 8), (9, 9));
  insert into public.group_members (id, user_id, group_id) values (901, 13, 3), (902, 13, 3), (903, 1, null), (904, null, 2);
  insert into public.expenses (id, group_id, description, value_amout, created_by)
    select g * 10 + k, g, 'Expense', 30, coalesce((select min(m.user_id) from public.group_members m where m.group_id = g), 17)
    from generate_series(1, ${GROUPS}) g, generate_series(1, 3) k;
  -- people who left still have shares, payments, settlements and activity in the group
  insert into public.expense_split (id, expense_id, user_id, amount_owed)
    select row_number() over (order by e.id, p.u), e.id, p.u, 5 from public.expenses e
    cross join lateral (select m.user_id as u from public.group_members m where m.group_id = e.group_id and m.user_id is not null union select 4 where e.group_id = 1 union select 5 where e.group_id = 5) p;
  insert into public.paid_by (id, expense_id, user_id, group_id, tot_paid) select e.id, e.id, e.created_by, e.group_id, 30 from public.expenses e;
  insert into public.settlements (id, group_id, payer_id, payee_id, amount) values
    (1, 1, 4, 1, 2), (2, 5, 5, 16, 2), (3, null, 1, 2, 1), (4, null, 11, 12, 1), (5, 3, 3, 13, 1), (6, 2, 2, 12, 1), (7, 14, 17, 11, 1), (8, 10, 6, 7, 1);
  insert into public.friendships (id, user_id_1, user_id_2, status) values
    (1, 1, 2, 'accepted'), (2, 3, 1, 'accepted'), (3, 4, 1, 'pending'), (4, 1, 5, 'pending'), (5, 17, 11, 'accepted'), (6, 5, 6, 'accepted'), (7, 12, 6, 'accepted'), (8, 9, 10, 'pending');
  insert into public.group_invites (id, group_id, inviter_id, invitee_id, status) values
    (1, 7, 1, 7, 'pending'), (2, 8, 6, 8, 'accepted'), (3, 9, 10, 9, 'declined'), (4, 1, 4, 11, 'pending'), (5, 14, 17, 1, 'pending'), (6, 3, 13, 12, 'pending');
  insert into public.notifications (id, user_id, actor_id, type) select u, u, 1 + u % ${USERS}, 'friend_request' from generate_series(1, ${USERS}) u;
  insert into public.push_tokens (id, user_id, token, platform) overriding system value select u, u, 'ExponentPushToken[t' || u || ']', 'ios' from generate_series(1, ${USERS}) u;
  insert into public.activity_log (id, group_id, actor_id, event_type)
    select row_number() over (order by g, a), g, a, 'x' from generate_series(1, ${GROUPS}) g, unnest(array[1, 4, 5, 11, 12, 17]) a where (g + a) % 3 = 0
    union all select 500 + a, null, a, 'x' from unnest(array[1, 4, 11, 12]) a;
  set local session_replication_role = origin;
  -- new rows get ids far from the fixed ones above (undone with the rest)
  ${TABLES.map((t) => `alter table public.${t} alter column id restart with 100000;`).join(" ")}
`;

// ---------- what each person tries ----------

const range = (n, from = 1) => Array.from({ length: n }, (_, i) => i + from);

function reads() {
  const list = TABLES.map((t) => [`read ${t}`, `select id from public.${t} order by id`]);
  // The same rows reached in other ways, so that other query plans are used too.
  for (const t of ["expenses", "paid_by", "group_members", "activity_log", "settlements", "group_invites"]) {
    list.push([`read ${t} by group`, `select id from public.${t} where group_id = any (array(select generate_series(1, ${GROUPS}))) order by id`]);
  }
  list.push(
    ["read splits by expense", `select s.id from generate_series(1, 150) x, lateral (select id from public.expense_split where expense_id = x offset 0) s order by 1`],
    ["read splits joined to expenses", "select s.id from public.expenses e join public.expense_split s on s.expense_id = e.id order by 1"],
    ["read payers joined to splits", "select p.id, s.id as s from public.paid_by p join public.expense_split s using (expense_id) order by 1, 2"],
    ["read groups with members", "select g.id, m.id as m from public.groups g left join public.group_members m on m.group_id = g.id order by 1, 2"],
    ["read latest activity", "select id from public.activity_log order by created_at desc, id desc limit 5"],
    ["get_friend_balances", "select user_id, balance, settls from public.get_friend_balances() order by 1"],
    ["get_balance_totals", "select * from public.get_balance_totals()"],
    ["get_group_summaries", "select id, members, balance, total_settls, total_spent from public.get_group_summaries() order by 1"],
    ["get_spending_summary", "select public.get_spending_summary()"],
  );
  for (const g of range(GROUPS)) list.push([`get_group_balances(${g})`, `select * from public.get_group_balances(${g}) order by 1`]);
  return list;
}

function writes(me) {
  const list = [];
  const add = (name, ...sql) => list.push([name, ...sql]);
  const other = (me % USERS) + 1;
  for (const g of range(GROUPS)) {
    const e = g * 10 + 1;
    const next = (g % GROUPS) + 1;
    add(`insert expense in ${g}`, `insert into public.expenses (group_id, description, value_amout, created_by) values (${g}, 'n', 1, ${me})`);
    add(`insert expense in ${g}, returning`, `insert into public.expenses (group_id, description, value_amout, created_by) values (${g}, 'n', 1, ${other}) returning group_id`);
    add(`update expense ${e}`, `update public.expenses set description = 'n' where id = ${e}`);
    add(`move expense ${e} to group ${next}`, `update public.expenses set group_id = ${next} where id = ${e}`);
    add(`delete expense ${e}`, `delete from public.paid_by where expense_id = ${e}`, `delete from public.expenses where id = ${e}`);
    add(`insert split in ${e}`, `insert into public.expense_split (expense_id, user_id, amount_owed) values (${e}, ${me}, 1)`);
    add(`insert split in ${e}, returning`, `insert into public.expense_split (expense_id, user_id, amount_owed) values (${e}, ${other}, 1) returning expense_id`);
    add(`update splits of ${e}`, `update public.expense_split set amount_owed = 9 where expense_id = ${e}`);
    add(`move splits of ${e} to ${next * 10 + 2}`, `update public.expense_split set expense_id = ${next * 10 + 2} where expense_id = ${e}`);
    add(`delete splits of ${e}`, `delete from public.expense_split where expense_id = ${e}`);
    add(`insert payer in ${e}`, `insert into public.paid_by (expense_id, user_id, group_id, tot_paid) values (${e}, ${me}, ${g}, 1) returning expense_id`);
    add(`insert payer in ${e} under group ${next}`, `insert into public.paid_by (expense_id, user_id, group_id, tot_paid) values (${e}, ${me}, ${next}, 1)`);
    add(`update payer of ${e}`, `update public.paid_by set tot_paid = 2 where expense_id = ${e}`);
    add(`create_expense in ${g}`, `select created from public.create_expense(${g}, 'n', 10, ${me}, '[{"user_id":${me},"amount":5},{"user_id":${other},"amount":5}]')`);
    add(`rename group ${g}`, `update public.groups set group_name = 'n' where id = ${g}`);
    add(`delete group ${g}`, `delete from public.groups where id = ${g}`);
    add(`add self to ${g}`, `insert into public.group_members (user_id, group_id) values (${me}, ${g})`);
    add(`add self to ${g}, returning`, `insert into public.group_members (user_id, group_id) values (${me}, ${g}) returning group_id`);
    add(`add ${other} to ${g}`, `insert into public.group_members (user_id, group_id) values (${other}, ${g})`);
    add(`add friend to ${g}, returning`, `insert into public.group_members (user_id, group_id) values (${me === 1 ? 3 : 1}, ${g}) returning group_id`);
    add(`leave ${g}`, `delete from public.group_members where group_id = ${g} and user_id = ${me} returning group_id`);
    add(`remove everyone from ${g}`, `delete from public.group_members where group_id = ${g}`);
    add(`move memberships to ${g}`, `update public.group_members set group_id = ${g}`);
    add(`log activity in ${g}`, `insert into public.activity_log (actor_id, event_type, group_id) values (${me}, 'n', ${g}) returning group_id`);
    add(`log activity in ${g} as ${other}`, `insert into public.activity_log (actor_id, event_type, group_id) values (${other}, 'n', ${g})`);
    add(`invite to ${g}`, `insert into public.group_invites (group_id, inviter_id, invitee_id) values (${g}, ${me}, 11) returning group_id`);
    add(`invite to ${g} as ${other}`, `insert into public.group_invites (group_id, inviter_id, invitee_id) values (${g}, ${other}, 11)`);
    // Changes that decide access, followed by what depends on them.
    add(`leave ${g}, then use it`, `delete from public.group_members where group_id = ${g} and user_id = ${me}`,
      "select id from public.expenses order by id", "select id from public.expense_split order by id", "select id from public.groups order by id",
      `update public.expenses set description = 'n' where group_id = ${g}`, `insert into public.expense_split (expense_id, user_id, amount_owed) values (${e}, ${me}, 1)`);
    add(`join ${g}, then use it`, `insert into public.group_members (user_id, group_id) values (${me}, ${g})`,
      "select id from public.expenses order by id", "select id from public.expense_split order by id", "select id from public.activity_log order by id",
      `insert into public.expenses (group_id, description, value_amout, created_by) values (${g}, 'n', 1, ${me}) returning group_id`,
      `insert into public.expense_split (expense_id, user_id, amount_owed) values (${e}, ${me}, 1) returning expense_id`);
    // The same inside one statement, the way PostgREST writes and reads back related rows. "offset 0" fixes
    // the order: first the write, then the read. Not for user 13 in group 3: with two memberships the old
    // answer changed halfway through the statement, which rules that look once per query can't reproduce.
    if (me === 13 && g === 3) continue;
    const readBack = "left join lateral (select x.id from public.groups x where x.id = w.group_id offset 0) r on true";
    add(`leave ${g} and read it in one statement`, `with w as (delete from public.group_members where group_id = ${g} and user_id = ${me} returning group_id)
      select w.group_id, r.id from w ${readBack}`);
    add(`leave ${g} and add an expense in one statement`, `with w as (delete from public.group_members where group_id = ${g} and user_id = ${me} returning group_id)
      insert into public.expenses (group_id, description, value_amout, created_by) select w.group_id, 'n', 1, ${me} from w`);
    add(`add friend to ${g} and read back in one statement`, `with w as (insert into public.group_members (user_id, group_id) values (${me === 1 ? 3 : 1}, ${g}) returning group_id)
      select w.group_id, r.id from w ${readBack}`);
  }
  for (const u of range(USERS)) {
    add(`settle with ${u}`, `select group_id, payer_id, payee_id, amount from public.record_settlement(${u}, 1000)`);
    add(`settle 1 to ${u} directly`, `insert into public.settlements (group_id, payer_id, payee_id, amount) values (null, ${me}, ${u}, 1) returning payee_id`);
    add(`settle 1 from ${u} directly in 1`, `insert into public.settlements (group_id, payer_id, payee_id, amount) values (1, ${u}, ${me}, 1) returning payee_id`);
    add(`befriend ${u}`, `insert into public.friendships (user_id_1, user_id_2, status) values (${me}, ${u}, 'pending') returning user_id_2`);
    add(`update profile ${u}`, `update public.users set full_name = 'n' where id = ${u}`);
    add(`read notification ${u}`, `update public.notifications set read = true where id = ${u}`);
  }
  for (const i of range(8)) {
    add(`accept friendship ${i}`, `update public.friendships set status = 'accepted' where id = ${i} returning id`);
    add(`delete friendship ${i}`, `delete from public.friendships where id = ${i}`);
    add(`accept invite ${i}`, `update public.group_invites set status = 'accepted' where id = ${i} returning id`);
    add(`decline invite ${i}, then read groups`, `update public.group_invites set status = 'declined' where id = ${i}`, "select id from public.groups order by id");
    add(`delete invite ${i}`, `delete from public.group_invites where id = ${i}`);
    add(`change settlement ${i}`, `update public.settlements set amount = 9 where id = ${i}`);
    add(`delete settlement ${i}`, `delete from public.settlements where id = ${i}`);
  }
  add("create a group and use it",
    `insert into public.groups (id, group_name, created_by) values (5000, 'n', ${me}) returning id`,
    `insert into public.group_members (user_id, group_id) values (${me}, 5000)`,
    `insert into public.group_members (user_id, group_id) values (${me === 1 ? 3 : 1}, 5000) returning group_id`,
    `select created from public.create_expense(5000, 'n', 10, ${me}, '[{"user_id":${me},"amount":5},{"user_id":1,"amount":5}]')`,
    "select group_id, value_amout from public.expenses where group_id = 5000", "select * from public.get_group_balances(5000) order by 1");
  add("create a group for someone else", `insert into public.groups (group_name, created_by) values ('n', ${other})`);
  add("log activity without a group", `insert into public.activity_log (actor_id, event_type) values (${me}, 'n') returning group_id`);
  // Without a filter: the rows a person can change, not only how many.
  add("update every expense", "update public.expenses set category = 'n' returning id");
  add("update every split", "update public.expense_split set amount_owed = 8 returning id");
  add("update every group", "update public.groups set image_url = 'n' returning id");
  for (const t of ["expense_split", "paid_by", "group_members", "group_invites", "friendships", "notifications", "activity_log", "push_tokens"]) {
    add(`delete every row of ${t}`, `delete from public.${t} returning id`);
  }
  return list;
}

// ---------- running it ----------

const db = await connect();

/** Result of each attempt as text. Every attempt is undone before the next one. */
async function* attempts(people = callers) {
  for (const caller of people) {
    for (const [name, ...statements] of [...reads(), ...writes(caller.id)]) {
      await db.query("savepoint attempt");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ ...(caller.sub && { sub: caller.sub }), role: caller.role })]);
      await db.query(`set local role ${caller.role}`);
      const results = [];
      let failure = null;
      for (const sql of statements) {
        try {
          const { rows, rowCount } = await db.query(sql);
          results.push(`${rowCount} rows ${JSON.stringify(rows.map((r) => Object.values(r)))}`);
        } catch (error) {
          results.push(`error ${error.code}`);
          failure = error.message;
          break;
        }
      }
      await db.query("rollback to savepoint attempt; release savepoint attempt");
      yield { key: `${caller.name}: ${name}`, result: results.join(" ; "), failure };
    }
  }
}

async function record() {
  const all = new Map();
  for await (const a of attempts()) all.set(a.key, a);
  return all;
}

const policies = async () =>
  JSON.stringify((await db.query("select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2")).rows);

// Rules broken on purpose: [what, who should notice, SQL]. Added policies are combined with "or".
const IS_ME = (column) => `exists (select 1 from public.users u where u.auth_id = auth.uid() and ${column})`;
const MUTATIONS = [
  // User 11 is in no group, so any of these rows is one too many.
  ...TABLES.filter((t) => t !== "users").map((t) => [`${t}: a few extra rows readable`, "user 11", `create policy mutation on public.${t} for select to authenticated using (id in (3, 6, 21, 502))`]),
  ...["group_members", "expenses", "expense_split", "paid_by", "group_invites", "activity_log"].map((t) => [
    `${t}: user 11 can insert anything`,
    "user 11",
    `create policy mutation on public.${t} for insert to authenticated with check (${IS_ME("u.id = 11")})`,
  ]),
  ["settlements: people can record what isn't owed", "user 1 ", `create policy mutation on public.settlements for insert to authenticated with check (${IS_ME("u.id = payer_id")})`],
  ["groups: an invited person can rename", "user 7", `create policy mutation on public.groups for update to authenticated using (${IS_ME("u.id = 7")})`],
  ["group_members: members can remove others", "user 3", "create policy mutation on public.group_members for delete to authenticated using (public.is_group_member(group_id))"],
  ["expenses: creators keep access after leaving", "user 5", "create policy mutation on public.expenses for select to authenticated using (group_id in (select g.id from public.groups g where g.created_by in (select u.id from public.users u where u.auth_id = auth.uid())))"],
  ["expenses: one group hidden", "user 13", "create policy mutation on public.expenses as restrictive for select to authenticated using (group_id <> 3)"],
  ["notifications: signed-out visitors can read", "anon", "create policy mutation on public.notifications for select to anon using (true); alter policy h2 on public.notifications to authenticated"],
];

let exitCode = 0;
await db.query("begin");
try {
  if (beforeFile) await db.query(fs.readFileSync(beforeFile, "utf8"));
  await db.query(SCENARIO);
  await db.query("analyze");
  const oldPolicies = await policies();
  const before = await record();

  await db.query(fs.readFileSync(changeFile, "utf8"));
  if ((await policies()) === oldPolicies) throw new Error("The change didn't alter any policy, so there is nothing to compare. Already applied? Use --before with its rollback.");
  const after = await record();

  const different = [...before.values()].filter((a) => after.get(a.key).result !== a.result);
  const messages = new Set([...before.values()].filter((a) => a.failure !== after.get(a.key).failure).map((a) => `${a.failure} -> ${after.get(a.key).failure}`));
  const denied = [...before.values()].filter((a) => a.failure || /(^|; )0 rows/.test(a.result)).length;
  console.log(`${callers.length} people, ${before.size} attempts (${denied} refused or without rows): ${different.length} differences`);
  for (const a of different.slice(0, 40)) console.log(`  ${a.key}\n    before: ${a.result.slice(0, 300)}\n    after:  ${after.get(a.key).result.slice(0, 300)}`);
  for (const m of messages) console.log(`  same error code, other message: ${m}`);
  if (different.length) exitCode = 1;

  if (withMutations) {
    for (const [name, who, sql] of MUTATIONS) {
      await db.query("savepoint mutation");
      await db.query(sql);
      let noticed = null;
      for await (const a of attempts(callers.filter((c) => c.name.startsWith(who)))) {
        if (a.result !== before.get(a.key).result) {
          noticed = a.key;
          break;
        }
      }
      await db.query("rollback to savepoint mutation; release savepoint mutation");
      console.log(noticed ? `  noticed  ${name} (${noticed})` : `  MISSED   ${name}`);
      if (!noticed) exitCode = 1;
    }
  }
} finally {
  await db.query("rollback");
  await db.end();
}
process.exit(exitCode);
