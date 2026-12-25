# Local backend

A stand-in for Settlr's backend that runs on your machine without Docker, for the API tests and the
app's Maestro tests:

| Process | Default address | What it is |
|---|---|---|
| Postgres 17 | `127.0.0.1:54399` | npm `embedded-postgres`; the production schema rebuilt from `sql/schema.sql`, `supabase/migrations/` and `supabase/drafts/` |
| PostgREST 16.7 | `http://127.0.0.1:54398` | the REST API Supabase runs, with the same roles, row-level security and 1,000-row limit |
| Fake Supabase | `http://127.0.0.1:54321` | Auth endpoints + `/rest/v1` (forwarded to PostgREST), for the app |
| Worker | `http://127.0.0.1:8787` | the built website (`dist/`) in Miniflare, the runtime `wrangler dev` uses |

It is a standalone project like `apps/mobile`: its own `package.json`, lockfile and
`pnpm-workspace.yaml`. It isn't part of the root install, the website build or the deploy. Supported on
macOS and Linux (arm64 and x64); on macOS it needs the Xcode command line tools.

**It never talks to the hosted Supabase project or any other service.** The Worker's outgoing requests
are all answered locally (see below), and anything else is blocked and logged.

## Run it

```sh
# once, in the repository root: dependencies and the website build the Worker runs
pnpm install && pnpm build

cd tools/local-backend
pnpm bootstrap   # installs dependencies, downloads PostgREST, creates signing keys
pnpm db:reset    # new database: schema, migrations, drafts, demo data
pnpm start       # starts everything in the background
pnpm test:api    # 91 end-to-end API checks
pnpm stop
```

| Command | What it does |
|---|---|
| `pnpm bootstrap` | `pnpm install` here; PostgREST for this machine from its GitHub release (checked against a pinned SHA-256; on macOS re-linked to the bundled libpq and signed ad hoc) into `bin/`; an ES256 key pair into `keys/`. Safe to run again. (Not `setup`: `pnpm setup` is a pnpm command.) |
| `pnpm db:reset` | Creates a new database and loads the demo data. Applies `sql/schema.sql`, then `supabase/migrations/*.sql` by name, then any drafts (`DRAFT_ORDER` first, then by name), then `sql/local.sql`. `--no-drafts` skips the drafts (production as it is today); `--with-pending` also applies `supabase/pending/`. If the backend is running, it's stopped and started again. |
| `pnpm db:seed` | Loads the demo data again (keeps the schema). Needs Postgres running. |
| `pnpm start` / `pnpm stop` | Start or stop all four processes. `start` checks the ports first. |
| `pnpm status` | What's running, and where the data and logs are. |
| `pnpm test:api` | Replaces the data with a fresh random seed, runs the checks against the built Worker (in its own Miniflare on a free port) and the running Postgres + PostgREST, then loads the demo data again. Exits non-zero on a failure. `SETTLR_TEST_SEED=<n>` picks another seed (default 7); `SETTLR_KEEP_TEST_DATA=1` keeps what the tests left. |
| `node scripts/compare-access.js <change.sql>` | Shows whether a change to policies, grants or access functions alters who can read or write what: about 20 people and 14,000 attempts, before and after the file. `db:reset` already applies drafts, so for a draft add `--before <its rollback.sql>`. `--mutations` also checks that it notices rules broken on purpose. Runs in a transaction that is rolled back. |

Rebuild the website (`pnpm build` in the root) and `pnpm stop && pnpm start` after changing `src/`:
the Worker runs `dist/`, not the source.

### Settings

| Variable | Default | |
|---|---|---|
| `SETTLR_PG_PORT` | `54399` | Postgres |
| `SETTLR_REST_PORT` | `54398` | PostgREST |
| `SETTLR_AUTH_PORT` | `54321` | fake Supabase (what the app calls the Supabase URL) |
| `SETTLR_WORKER_PORT` | `8787` | Worker |
| `SETTLR_DATA_DIR` | `tools/local-backend/data` | database files, pid files, generated PostgREST config, logs |
| `SETTLR_DIST` | `<repository>/dist` | website build the Worker runs |

Set them for every command of a copy. Two copies with different ports and data folders run side by
side, for example:

```sh
export SETTLR_PG_PORT=55399 SETTLR_REST_PORT=55398 SETTLR_AUTH_PORT=55321 SETTLR_WORKER_PORT=8788 SETTLR_DATA_DIR=/tmp/settlr-2
pnpm db:reset && pnpm start
```

Logs: `<data>/logs/postgres.log`, `postgrest.log` and `backend.log` (Auth requests, emailed codes,
pushes that would have been sent, blocked requests, PostgREST errors).

## Accounts

`u1@example.test` … `u12@example.test`, password `Password123!` (user 1 is Alice Rossi). The demo data
has 15 groups with expenses, settlements, friendships and activity. Every emailed code (sign-up,
password reset) is `123456`; `backend.log` shows when one would have been sent. Signing up works:
the database trigger creates the profile as on the hosted project.

## Point the app at it

`apps/mobile/.env.local` (git-ignored):

```sh
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
EXPO_PUBLIC_API_URL=http://127.0.0.1:8787
```

Keep `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `apps/mobile/.env`; the stand-in accepts any key.
Restart Metro after changing it. The iOS simulator reaches `127.0.0.1` on your Mac directly; on the
Android emulator, either use `10.0.2.2` instead or run `adb reverse tcp:54321 tcp:54321 && adb reverse
tcp:8787 tcp:8787`.

Maestro, with the backend running:

```sh
maestro test -e EMAIL=u1@example.test -e PASSWORD='Password123!' apps/mobile/e2e/sign-in-and-tabs.yaml
```

The website is at `http://127.0.0.1:8787` with the same accounts.

## What is emulated and what isn't

This is not Supabase. It's enough for the website, the API and the app's flows, and no more.

**Database**: real Postgres with the real migrations, functions, triggers, row-level security and
grants. The `auth` schema is a stand-in: `auth.users` (id, email, email_confirmed_at,
raw_user_meta_data), `auth.uid()` and `auth.jwt()`. The roles are `anon`, `authenticated`,
`service_role` and `authenticator`. Postgres runs in UTC like the hosted project, listens on
127.0.0.1 only and trusts every connection there (no passwords): don't put real data in it.

**Auth** (`scripts/lib/supabase.js`): email + password sign-in, refresh tokens (rotated; a refresh
keeps the original sign-in time, which account deletion checks), sign-up with a 6-digit code, the
code for password reset, `GET`/`PUT /user` (password and metadata), sign-out, the JWKS. Access tokens
are ES256 and last an hour, signed with `keys/`; the Worker and PostgREST verify them like the hosted
project's. Not emulated: sending email, email links (`token_hash`, so the website's
`/auth/callback`), email changes, OAuth, phone sign-in, MFA, rate limits. Passwords set by sign-up or
a password change, and refresh tokens, are kept in memory: after `pnpm stop`, every account's password
is `Password123!` again and the app has to sign in again.

**REST**: PostgREST 16.7 on the `public` schema, at most 1,000 rows per request. The Worker's secret
key acts as `service_role`; a publishable key on its own is an anonymous request.

**Worker** (`scripts/lib/worker.js`): the real build, with placeholder secrets (`sb_secret_local`,
`expo-local`) and its cron every 5 minutes. Its outgoing requests are answered locally:

| Request | Answer |
|---|---|
| Supabase `/auth/v1`, `/rest/v1` | the stand-in above |
| Expo push (`exp.host`) | "ok"; nothing is delivered, `backend.log` shows each message (tests can change the answer with `state.answerExpo`) |
| anything else | blocked (502) and logged |

Not emulated: Storage (avatars), Realtime, Edge Functions.

## Keeping it in step with production

- **`sql/schema.sql` must be updated when the production base schema changes outside
  `supabase/migrations/`** (a table, column, function, policy or grant changed in the dashboard). It
  reconstructs what existed before the first migration; the migrations and drafts are applied on top.
  Policies that a migration refers to by name (`"Gestisci Amicizie"`, `"Gestisci propri settlement"`,
  `"Gestisci chi ha pagato"`, `"Registra eventi propri"`, `"Aggiungi membri al gruppo"`) must keep their
  production names.
- New migrations and drafts are picked up by `pnpm db:reset` automatically. If a new draft depends on
  another, add it to `DRAFT_ORDER` in `scripts/lib/config.js`. Once a draft becomes a migration, it's
  applied from `supabase/migrations/`.
- If the Worker calls a new outside service, add a fake for it in `scripts/lib/worker.js`.

## Files

```
scripts/
  bootstrap.js  db-reset.js  db-seed.js  start.js  stop.js  status.js   the commands
  serve.js        the background process: fake Supabase (HTTP) + the Worker
  test-api.js     the API checks
  compare-access.js  who can read and write what, before and after an SQL file
  lib/config.js   ports, paths, fixed local values
  lib/processes.js  starting/stopping Postgres, PostgREST and serve.js
  lib/supabase.js   fake Auth + REST forwarding
  lib/worker.js     Miniflare and the fake for Expo
  lib/jwt.js        keys and tokens
  lib/seed.js       random and demo data
  lib/db.js         Postgres connections
sql/schema.sql   production base schema (reconstruction)
sql/local.sql    the sign-up trigger
bin/ keys/ data/ node_modules/   generated, git-ignored
```

## Troubleshooting

- **Port already in use**: another copy or program has it (`supabase start` also uses 54321).
  `pnpm status`, or pick other ports (above).
- **PostgREST doesn't run** after the dependencies were reinstalled or updated: `pnpm bootstrap` again
  (on macOS it is linked to the libpq inside `node_modules`).
- **"No built Worker"**: `pnpm build` in the repository root.
- **Something didn't start**: the command prints the end of the log; the full logs are in
  `<data>/logs/`.
