// Test data. Both seeds replace every row in the public schema and auth.users.
//
// randomSeed: N users (u1@example.test … with auth id uid(i)), groups of 1–6 members, expenses with
// uneven splits, settlements, friendships and activity, all from a deterministic generator, so the
// same arguments give the same data (dates are relative to `now`).
// demoSeed: randomSeed(12 users, 15 groups, 12 expenses per group, seed 7) with real-looking names.
import { uid } from "./jwt.js";

const DEMO_PEOPLE = [
  "Alice Rossi", "Marco Bianchi", "Giulia Verdi", "Luca Romano", "Sara Gallo", "Davide Costa",
  "Elena Conti", "Paolo Greco", "Chiara Ricci", "Matteo Bruno", "Anna Marino", "Fabio Rinaldi",
];
const DEMO_GROUPS = [
  "Trip to Lisbon", "Flat 4B", "Ski weekend", "Birthday dinner", "Road trip", "Book club", "Summer house",
  "Office lunch", "Concert", "Wedding gifts", "Camping", "Padel", "Barcelona", "Christmas", "Football",
];

export const email = (i) => `u${i}@example.test`;

/** Multi-row insert in batches (Postgres allows at most 65535 parameters per statement). */
async function insert(client, table, columns, rows) {
  const perBatch = Math.floor(60000 / columns.length);
  for (let i = 0; i < rows.length; i += perBatch) {
    const batch = rows.slice(i, i + perBatch);
    const values = batch.map((_, r) => `(${columns.map((_, c) => `$${r * columns.length + c + 1}`).join(",")})`);
    await client.query(`insert into ${table} (${columns.join(",")}) values ${values.join(",")}`, batch.flat());
  }
}

/** Generates the rows. Keep the order of rnd() calls: it decides which data a seed number gives. */
function generate({ users: U, groups: G, expensesPerGroup: E, seed, now }) {
  let s = seed || 1;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (list) => list[int(0, list.length - 1)];
  const day = 864e5;
  // 30% of dates in the last 8 days, the rest in the last 260.
  const when = () => new Date(now - (rnd() < 0.3 ? rnd() * 8 : rnd() * 260) * day).toISOString();
  const categories = ["Food", "Travel", "Home", null, ""];

  const authUsers = Array.from({ length: U }, (_, i) => [uid(i + 1), email(i + 1), JSON.stringify({ full_name: `User ${i + 1}` })]);
  const profiles = Array.from({ length: U }, (_, i) => [i + 1, `User ${i + 1}`, uid(i + 1), `u${i + 1}`]);
  const groups = Array.from({ length: G }, (_, i) => [i + 1, `Group ${i + 1}`, 1 + (i % U), "other"]);

  const members = {};
  const memberships = [];
  for (let g = 1; g <= G; g++) {
    const set = new Set([1 + ((g - 1) % U)]); // the creator
    const size = int(1, Math.min(6, U));
    while (set.size < size) set.add(int(1, U));
    members[g] = [...set];
    for (const u of set) memberships.push([u, g]);
  }

  const expenses = [];
  const payers = [];
  const splits = [];
  const settlements = [];
  let id = 0;
  for (let g = 1; g <= G; g++) {
    const m = members[g];
    for (let k = 0; k < E; k++) {
      id++;
      const cents = int(1, 30000);
      const payer = pick(m);
      const at = when();
      const amount = (cents / 100).toFixed(2);
      expenses.push([id, at, g, `Expense ${id}`, amount, payer, pick(categories)]);
      payers.push([id, payer, g, amount]);
      // About 80% of members take part; shares are uneven on purpose (rounding, zero shares).
      const who = m.filter(() => rnd() < 0.8);
      if (!who.length) who.push(pick(m));
      let left = cents;
      who.forEach((u, i) => {
        const share = i === who.length - 1 ? left : rnd() < 0.5 ? Math.min(left, Math.floor(cents / who.length)) : int(0, left);
        left -= share;
        splits.push([id, u, (share / 100).toFixed(2)]);
      });
    }
    for (let k = 0; k < Math.ceil(E / 5); k++) {
      if (m.length < 2) continue;
      const from = pick(m);
      let to = pick(m);
      while (to === from) to = pick(m);
      const at = when();
      const groupId = rnd() < 0.25 ? null : g; // a quarter are settled outside the group
      settlements.push([at, groupId, from, to, (int(1, 9000) / 100).toFixed(2)]);
    }
  }

  const friendships = [];
  for (let a = 1; a <= Math.min(U, 40); a++) {
    for (let b = a + 1; b <= Math.min(U, 40); b++) {
      if (rnd() < 0.6) friendships.push([a, b, rnd() < 0.8 ? "accepted" : "pending"]);
    }
  }

  const activity = Array.from({ length: 40 }, () => {
    const g = int(1, G);
    const at = when();
    return [at, g, pick(members[g]), "group_created", "{}"];
  });

  return { authUsers, profiles, groups, memberships, expenses, payers, splits, settlements, friendships, activity };
}

/**
 * Replaces all data with generated data, in one transaction. The sign-up trigger on auth.users is off
 * meanwhile, so the profiles get the fixed ids 1…N.
 */
export async function randomSeed(client, { users = 12, groups = 15, expensesPerGroup = 12, seed = 7, now = Date.now(), names } = {}) {
  const d = generate({ users, groups, expensesPerGroup, seed, now });
  if (names) applyNames(d, names);
  await client.query("begin");
  try {
    const { rows } = await client.query(
      "select string_agg(format('%I.%I', schemaname, tablename), ', ') as list from pg_tables where schemaname = 'public'",
    );
    await client.query(`truncate auth.users, ${rows[0].list} restart identity cascade`);
    await client.query("alter table auth.users disable trigger user");
    await insert(client, "auth.users", ["id", "email", "raw_user_meta_data"], d.authUsers);
    await client.query("update auth.users set email_confirmed_at = now()");
    await insert(client, "public.users", ["id", "full_name", "auth_id", "username"], d.profiles);
    await insert(client, "public.groups", ["id", "group_name", "created_by", "type"], d.groups);
    await insert(client, "public.group_members", ["user_id", "group_id"], d.memberships);
    await insert(client, "public.expenses", ["id", "created_at", "group_id", "description", "value_amout", "created_by", "category"], d.expenses);
    await insert(client, "public.paid_by", ["expense_id", "user_id", "group_id", "tot_paid"], d.payers);
    await insert(client, "public.expense_split", ["expense_id", "user_id", "amount_owed"], d.splits);
    await insert(client, "public.settlements", ["created_at", "group_id", "payer_id", "payee_id", "amount"], d.settlements);
    await insert(client, "public.friendships", ["user_id_1", "user_id_2", "status"], d.friendships);
    await insert(client, "public.activity_log", ["created_at", "group_id", "actor_id", "event_type", "payload"], d.activity);
    for (const table of ["public.users", "public.groups", "public.expenses"]) {
      await client.query(`select setval(pg_get_serial_sequence('${table}', 'id'), (select max(id) from ${table}))`);
    }
    await client.query("alter table auth.users enable trigger user");
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
  await client.query("analyze");
  return {
    users: users,
    groups: groups,
    expenses: d.expenses.length,
    splits: d.splits.length,
    settlements: d.settlements.length,
    friendships: d.friendships.length,
  };
}

function applyNames(d, { people, groups }) {
  for (const row of d.profiles) {
    const name = people[row[0] - 1];
    if (!name) continue;
    row[1] = name;
    row[3] = name.split(" ")[0].toLowerCase();
  }
  for (const row of d.authUsers) {
    const i = Number(row[0].slice(-12));
    if (people[i - 1]) row[2] = JSON.stringify({ full_name: people[i - 1] });
  }
  for (const row of d.groups) if (groups[row[0] - 1]) row[1] = groups[row[0] - 1];
}

/** The data `pnpm db:reset` and `pnpm db:seed` load: 12 named people (u1…u12@example.test), 15 groups. */
export const demoSeed = (client) =>
  randomSeed(client, { users: 12, groups: 15, expensesPerGroup: 12, seed: 7, names: { people: DEMO_PEOPLE, groups: DEMO_GROUPS } });
