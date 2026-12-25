# AGENTS.md

# CRITICAL RULES - MUST FOLLOW

## RESPONSES

- Keep responses concise and to the point - unless the user asks otherwise

## PLANNING MODE

- Always ask clarifying questions 
- Never assume design, tech stack or features 
- Use deep-dive sub-agents to assist with research 
- Use deep-dive sub-agents to review the different aspects of your plan before presenting to the user

## CHANGE / BUILD MODE

- Never implement features yourself when possible - use sub-agents! 
- Identify changes from the plan that can be implemented in parallel, and use sub-agents to implement the features efficiently 
- When using sub-agents to implement features, act as a coordinator only 
- Use the best model for the task — premium models for complex tasks (like coding) and mid-tier models for simpler tasks, like documentation 
- After completing features (large or small), always run commands like lint, type check and next build to check code quality

## TESTING

- Use any testing tools, libraries available to the project for testing your changes 
- Never assume your changes simply work, always test! 
- If the project does not have any testing tools, scripts, MCP tools, skills, etc. available for testing, ask the user whether testing should be skipped.

## UI DESIGN

- Always follow the UI design system when creating or reviewing components or pages. The design system is described in the "Appearance & theming" section below.

```bash
pnpm dev       # astro dev (localhost:4321, runs on Cloudflare workerd)
pnpm build     # astro build (Cloudflare Workers output → dist/)
pnpm preview   # astro preview (run production build on workerd)
pnpm deploy    # astro build && wrangler deploy (push to Cloudflare Workers)
pnpm astro     # raw astro CLI passthrough
```

No lint, typecheck, or test commands exist. `pnpm build` is the only verification gate — always run it after changes. API end-to-end checks run against the local test backend (`tools/local-backend`, see below).

## Stack

- **Astro 7** — `output: "server"`, `@astrojs/cloudflare` adapter (Workers runtime via `workerd`; `astro dev`/`preview` run on the real Workers runtime, not Node)
- **React 19** — `.tsx` islands hydrated with `client:load`; `.astro` files are server-only
- **Tailwind CSS v4** — via `@tailwindcss/vite` plugin (not PostCSS); gradients use v4 syntax `bg-linear-to-*` (NOT v3's `bg-gradient-to-*`)
- **shadcn/ui** — built on **Base UI** (not Radix); components in `src/components/ui/`
- **Supabase SSR** — `@supabase/ssr` with cookie-based sessions for the web (HttpOnly, SameSite=Lax, Secure on https; set in `src/lib/supabase.ts`); the mobile app sends `Authorization: Bearer <access token>` instead
- **pnpm** — package manager; a stale `package-lock.json` exists, ignore it
- **Node >= 22.23.4** required

## Path alias

`@/` → `src/` (tsconfig.json `paths`).

## Environment

| Variable | Purpose |
|---|---|
| `PUBLIC_SUPABASE_URL` | Supabase project URL |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase anon key |

Copy `.env.example` → `.env`. All env vars are Astro `PUBLIC_`-prefixed.
NOTE: `.env` is **git-tracked** (it was committed before `.gitignore`'s `.env*` rule). Do not add secrets to it / don't assume it's ignored. `.env.local` does not exist.

Worker secrets (never in `.env`, `wrangler.jsonc` or a commit): set with `pnpm dlx wrangler secret put <NAME>`, and locally in `.dev.vars` (git-ignored). Read them at runtime from `env` (`import { env } from "cloudflare:workers"`), never through `import.meta.env` (that is filled at build time from `.env`). Every feature that needs one turns itself off quietly when it's missing.

| Secret | Used by |
|---|---|
| `SUPABASE_SECRET_KEY` | `src/lib/supabase-admin.ts` (`sb_secret_…`, skips RLS): only the push sender uses it. Never put the admin client in `locals` or use it to answer a request |
| `EXPO_ACCESS_TOKEN` | push sending (Expo enhanced push security) |

Owner steps for these accounts and keys: `docs/mobile-setup.md`.

## Cloudflare deployment

- **Target**: Cloudflare Workers (NOT Pages — the adapter dropped Pages support in v13). Worker name: `settlr` → `https://settlr.<account>.workers.dev`.
- **Config**: `wrangler.jsonc` — `main` = `./src/worker.ts`, which re-exports the adapter's handler (`@astrojs/cloudflare/entrypoints/server`) and adds a `scheduled` handler: the cron trigger (`*/5 * * * *`) sends push notifications that are still waiting. Locally: `pnpm dev`, then `curl http://localhost:4321/cdn-cgi/local/scheduled`. Assets served from `dist/` via the `ASSETS` binding with `not_found_handling: "404-page"`, `nodejs_compat` flag.
- **Placement**: `placement.region` = `aws:eu-central-1` runs the request handler next to the Supabase project (Frankfurt), not next to the visitor, because requests make several Supabase calls in a row. Static assets are still served near the visitor, and the `scheduled` handler isn't affected. Pages that use no database (landing, sign-in) get slower for visitors far from Frankfurt. Change it if the Supabase project moves. Check: the response header `cf-placement` is normally `remote-FRA` (`local-FRA` for visitors who enter there).
- **Env vars**: the two `PUBLIC_*` Supabase keys live in `wrangler.jsonc` `vars` (they are public publishable keys) AND are inlined at build time from the git-tracked `.env`. Do NOT add real secrets to `wrangler.jsonc` — use `pnpm dlx wrangler secret put <NAME>` instead (see Environment).
- **Sessions**: `session: false` is set in `astro.config.ts` (no Astro Sessions usage) so no KV namespace is auto-provisioned.
- **Image service**: `imageService: 'passthrough'` — the app doesn't use Astro's image pipeline, so no Images binding is provisioned.
- **Local preview**: `pnpm build && pnpm preview` runs the production Worker on `workerd`. `pnpm dlx wrangler deploy --dry-run` validates the bundle without uploading.
- **Workers Builds** (Cloudflare dashboard): build command `npx astro build`, deploy command `npx wrangler deploy`. No GitHub Actions needed.
- Do NOT reintroduce `@astrojs/node` — the codebase must stay free of Node-only server APIs (`node:*`, `fs`, `process`, etc.).

## Routing & pages

- `src/pages/` — Astro file-based routing; `404.astro` handles unmatched routes automatically (SSR)
- `src/pages/api/` — API endpoints (`APIRoute` handlers), return JSON (see API conventions)
- `src/layouts/Layout.astro` — shared shell (`<html>`, head, body, `<slot />`); used by **all** pages. Optional `title` (default `"Settlr"`) and `description` props
- `src/components/FallingReceipts.astro` — reusable lavalamp background with falling receipt animations; wraps content via `<slot />` and emits global CSS + keyframes via `<style is:global>`

Pages: `index.astro`, `404.astro`, `auth/{signin,signup,forgot-password,update-password,callback}.astro`, the public `privacy.astro`, `support.astro` and `delete-account.astro` (needed for the App Store / Google Play; they are drafts with `[BRACKETED]` placeholder constants at the top; until those are filled in, production hides the page, see `src/lib/draft-page.ts`), and under `dashboard/`: `index`, `activity`, `friends`, `friends/[id]`, `groups`, `groups/[id]`, `settls`.

### Dashboard page pattern

Every `src/pages/dashboard/*.astro` follows the same shape (frontmatter → islands):

```astro
const userData = await getServerUser(Astro.locals);
if (!userData) return Astro.redirect('/auth/signin');
<Layout>
  <DashboardLayout client:load user={userData}>
    <SomePage client:load />
  </DashboardLayout>
</Layout>
```

The actual UI lives in React page components under `src/components/pages/` (`groups.tsx`, `friends.tsx`, `settls.tsx`, `activity.tsx`, `dashboard.tsx`, `group-page.tsx`, `friend-page.tsx`). `DashboardLayout` also exports a `PageHeader` helper that accepts an optional `actions` slot (buttons rendered to the right of the title — prefer this over placing action buttons elsewhere). Page components load their data from `/api/*` after hydration; no React island talks to Supabase directly. Recharts lives only in `dashboard-chart.tsx`, which `dashboard.tsx` loads with `import()` (not `React.lazy`: its Suspense fallback stays for at least 300 ms) — don't import `recharts` statically from a page component.

## Appearance & theming

- All light/dark colors are theme-aware CSS tokens in `src/styles/global.css` (`:root` = light, `.dark` = dark). Dashboard components MUST use the token classes (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, `text-primary`) — do NOT hardcode hex/purple classes.
- **Purple/violet is accent-only**: used for `--primary` (light: indigo `#6366f1`), primary/Settl Up buttons, active/selected states, and filter chips. The old purple-heavy dark theme (`#110B3B` card backgrounds, white→purple gradient headings, blur glow divs) is GONE from the dashboard — do not reintroduce it.
- **Sidebar**: uses a purple gradient via `--sidebar-gradient-from/to` (defined for light and dark in `global.css`), applied through the `[data-sidebar="sidebar"]` rule. The sidebar is collapsible; `SidebarMenuButton` collapsed sizing is `h-9! w-8! p-2!` (in `ui/sidebar.tsx`) — keeps rows aligned with the expanded `h-9` and centers icons. Don't revert to `size-8`.
- **Glass surfaces**: cards use `bg-card/70 backdrop-blur-xl`. The shared `Card` primitive still applies a solid `bg-card`, so `.dashboard-shell [data-slot="card"]` and `.dashboard-glass-modal` utilities in `global.css` enforce the translucent+blur look with `!important`. New modals should use the `dashboard-glass-modal` class on their shell. There are subtle color blobs behind the page content (in `dashboard-layout.tsx`) that the glass blurs.
- **Theme switching**: `DarkModeInit.astro` (inline script in `<head>`) reads `localStorage['theme']` / `prefers-color-scheme`, sets `.dark` on `<html>`, and persists changes via a `MutationObserver`. The Light/Dark/System control lives in the **Settings modal** (`modals/settings-modal.tsx`), which toggles the `.dark` class. There is no floating dark-mode toggle component anymore.
- **Out of scope for the dashboard theme**: the landing (`index.astro`) and `auth/*` pages deliberately keep the purple `FallingReceipts` lavalamp style. Don't restyle them to match the dashboard.

## Auth

Centralized in `src/middleware.ts` (runs in the Cloudflare Workers runtime):

1. Public routes bypass check: `/`, `/about`, `/privacy`, `/support`, `/delete-account`, the `/auth/*` pages, `/api/auth/` (prefix, with the slash), `/api/app/config`, static assets (note: `/about` is in the public list but no such page exists yet)
2. App version: a request with `X-Settlr-Platform: ios|android` and an `X-Settlr-App-Version` below `MINIMUM_APP_VERSION` (`src/lib/app-version.ts`) gets 426 `update_required` on every `/api/*` route except `/api/app/config`, which returns `{ minimumVersion: { ios, android } }`. The web never sends these headers.
3. Two ways in. On `/api/*`, a request with an `Authorization` header is judged on that header alone (`Bearer <Supabase access token>`, the app); otherwise the session cookies are used (the web). Tokens are verified locally with `auth.getClaims()` (ES256, the project's public keys, cached), not with a call to Supabase Auth. Never log the header or the token.
4. Failure: `/api/*` → JSON 401 `unauthorized` (with `WWW-Authenticate` for bearer requests), or 503 `auth_unavailable` if Supabase Auth couldn't be reached; pages → redirect to `/auth/signin?redirect=<path>`
5. Success: `context.locals.user` is an `AuthUser` (`id`, `email`, `user_metadata`, `amr`, read from the verified token; `amr` says how and when the person signed in) and `context.locals.supabase` a client that runs as that user (cookie client, or `createTokenClient(token)` for the app). Typed in `src/env.d.ts`, unset on public routes. Responses get `Cache-Control: no-store`

Two auth paths coexist (redundant):
- **Astro Actions** (`src/actions/index.ts`) — `signUp`, `signIn`, `signOut` (unused)
- **API Routes** (`src/pages/api/auth/*.ts`) — form-based signin, register, signout, forgot-password, update-password. Web only: the app talks to Supabase Auth directly.

Sign-out is POST-only and `scope: "local"` (ends this browser's session only; the app and other browsers stay signed in). The token client has no stored session, so `auth.updateUser` / `auth.signOut` don't work on app requests: password changes and sign-out happen on the device.

Email confirmation: `/auth/callback?token_hash=...&type=email` → verify OTP → redirect.
Password reset flow: `forgot-password` (enter email) → API sends link → `update-password` (set new password with recovery token).

## Supabase clients & data layer

`src/lib/supabase.ts` exports `createClient({ request, cookies })` — the server-side `@supabase/ssr` client for middleware, Astro Actions, and the public `auth/*` pages and `api/auth/*` routes — plus `createTokenClient(token)` and `verifyUser()` used by the middleware for app requests. Everything behind the middleware reuses its client through `locals` instead of creating another: dashboard pages via `getServerUser(Astro.locals)`, API handlers via `getApiSession(locals)` from `src/lib/database.ts`, which returns `{ supabase, user, me }` (`me` = numeric `users.id`) or `null` → respond 401. Don't call `auth.getUser()` again in a protected handler. There is no browser client: keep the Supabase SDK out of React islands and go through `/api/*`.

**When Supabase fails**: a failed query has `data: null`, which looks like "nothing found". Wrap reads in `dataOrThrow(what, result)` (`database.ts`) and use `maybeSingle()`, not `single()`, for a row that may not exist; the middleware answers anything thrown on `/api/*` with a JSON 500 `server_error`. Everything one request asks of Supabase shares one time limit (12 s for reads, 14 s for changes; the app gives up at 15 s). Reads (GET) are retried once after 100 ms when the connection fails; writes never, because a write without an answer may have been saved. After the main write has succeeded, don't throw.

`src/lib/user.ts` — `getServerUser(Astro.locals)` reads the profile of the user middleware already verified and returns `{ name, email, avatar }` (or `null`).

`src/lib/database.ts` — DB helpers for the API handlers. Table notes: `expenses` (the column is `value_amout`, misspelled in the DB), `paid_by`, `expense_split`, `group_members`, `groups`, `settlements`. New expenses are written by `add_expense()` (`supabase/migrations/20261225174954_add_expense.sql`), the only call `POST /api/expenses` makes: the replay check, finding or making the direct group, the membership checks, `create_expense()` (expense, payer and splits) and the activity entry, in one transaction as the caller; the database refuses negative or non-finite amounts, and shares or a payer amount more than a cent off the total (`expense_shares_rule`; a share of 0 is fine); payments by `record_settlement()` (see below), never by inserting into `settlements`.

**Balances and totals come from Postgres functions** (`get_friend_balances`, `get_group_balances`, `get_group_summaries`, `get_balance_totals`, `get_spending_summary`), called through the typed wrappers in `database.ts`. Don't add up money from downloaded rows: the API returns at most 1,000 rows per query, so totals would silently be wrong. The wrappers throw on failure so an error becomes a 500 instead of a zero balance. The functions are `security invoker`, so RLS applies, and only `authenticated` may call them.

**What counts in a balance** (`supabase/migrations/20261214133031_settle_friend.sql`): the expenses of the groups you're in now, and settlements that have no group or belong to a group you're in now. So the overall balance with someone = the sum of your balances with them in each of your groups + a remainder from settlements without a group (payments recorded before `record_settlement()` existed). Lists of past settlements show all of them, also from groups you left. `monthly.settled` in `get_spending_summary()` isn't a balance: it adds up every settlement paid to you.

**Payments** (`POST /api/settlements` → `record_settlement()`): with a `groupId`, one settlement in that group. Without one, the payment is divided: paying the whole balance writes one settlement per group that isn't at 0, in that group's own direction (a group where the debt goes the other way gets one the other way), plus one without a group for the remainder; paying less goes to the debts in the direction of the payment, largest first. It takes a lock per pair of people, so simultaneous payments can't overpay. The insert policy (`private.check_new_settlement()`, migration `settlement_insert_rule`) checks every row against the live balance (both read it with `private.my_balances_with()`, which has the same rules as `get_friend_balances()`: change them together) under the same lock, counting the rows before it: in a group against that group's balance, without a group against the remainder only. So they are inserted one by one, the one without a group last. The settlements of one payment share `created_by`, `created_at` and the two people; only the first has the `client_id`. The API returns them all in `settlements` (`settlementId` is the first) and logs one activity entry each, in its own group.

## API conventions

- **Responses**: use `json(body, init?)` and `jsonError(status, code, message, headers?)` from `src/lib/http.ts` (both set `Content-Type: application/json`; also `unauthorized()`, `invalidJson()`). Errors are `{ success: false, code, message }`: `message` is shown to people as is, `code` is for programs and never changes once released (add new codes, don't rename). Codes in use: `invalid_json`, `validation_failed`, `unauthorized`, `auth_failed`, `reauthentication_required`, `not_a_member`, `not_found`, `method_not_allowed`, `already_settled`, `request_exists`, `already_member`, `invite_pending`, `not_friends`, `outstanding_balance`, `client_id_conflict`, `update_required`, `server_error`, `delete_failed`, `auth_unavailable` (the list with meanings is `ApiErrorCode` in `http.ts`). Unknown `/api/*` paths get a JSON 404 `not_found` from `src/pages/api/[...path].ts`, not the 404 page.
- **Shared types**: `src/lib/api-types.ts` holds the JSON shapes of every endpoint, for the handlers and the app. Types only, no imports (the app reads the file from outside its project). Changes are additive: add fields, don't rename or remove them.
- **Retries (`clientId`)**: `POST /api/expenses` and `POST /api/settlements` accept an optional `clientId` (UUID, made once per user action and resent on retries). The same request with a `clientId` this person already used returns the first result (`expenseId` / `settlementId`) with the same success body, without writing, logging activity or sending pushes again. A request with other contents gets 409 `client_id_conflict`: the first version was saved, this one wasn't. Compared by `request_hash`, a hash of the original request (`src/lib/request-hash.ts`), not of what was saved from it, because payments are capped and divided. Stored as `client_id`, unique per creator (`expenses.created_by`; `settlements.created_by`, which a trigger fills in). The replay check runs before validation, since the first request changes balances.
- **Push**: after a handler creates notifications (`create_notification()`, or an expense, whose notifications come from a database trigger), call `sendPushesInBackground(locals)` from `src/lib/push.ts`. It sends after the response (`waitUntil`), a small part of the queue at most; the cron sweeper clears backlogs, picks up anything missed and retries failures. Both runs count their subrequests, because Workers Free cuts an invocation off at 50: count any new `fetch` there too. On Workers Paid, set `WORKERS_PAID` in `push.ts`. Lock-screen texts never contain amounts.

## Mobile app backend

- **Push notifications** (`src/lib/push.ts`, `src/worker.ts`, `POST`/`DELETE /api/push/tokens`, `supabase/migrations/20261214133348_push.sql`): devices are in `push_tokens` (registered through `register_push_token()`, max 10 per person, a token moves to whoever registers it last). Notifications carry a `push_state`; `claim_push_notifications()` / `finish_push_notifications()` (service role only) make sure each is sent once. Needs `SUPABASE_SECRET_KEY` and `EXPO_ACCESS_TOKEN`. Signed-in users can only change `read` on notifications.
- **Receipt scanning** has no backend: the app reads receipts on the phone, and the photo is never uploaded (decision of 2026-12-14). Don't add an endpoint or a cloud service for it; `privacy.astro` and `delete-account.astro` promise this.
- **Account deletion** (`DELETE /api/account`, the web account modal, the app, `/delete-account`): `delete_my_account()` (`supabase/migrations/20261214133353_account_deletion.sql`) anonymises the profile ("Deleted user") and the copies of the name, deletes friendships, invites, notifications and devices, and deletes the login, in one transaction. Shared expenses and settlements stay. Requires a sign-in in the last 10 minutes (`amr`), checked by the API and the function (403 `reauthentication_required`). Afterwards `users.auth_id` is NULL: skip such profiles in searches and notifications.
- **Widget**: `GET /api/balances/summary` → `{ owedToYou, youOwe, net, people }` (top 3 open balances).

## Mobile app (`apps/mobile`)

Expo app (see `docs/mobile-plan.md`), a **separate project** with its own `package.json`, `pnpm-workspace.yaml` and lockfile. It isn't part of the website build: the root `tsconfig.json` excludes `apps`, and you must never install it from the root (no root `pnpm install` for it, no workspace link). Run its commands inside `apps/mobile` (`pnpm typecheck`, `pnpm test`, `pnpm lint`). It imports `src/lib/api-types.ts` as `@settlr/api-types`. `.gitignore` covers signing keys and credentials (`*.p8`, `*.p12`, `*.jks`, `*.keystore`, `credentials.json`, Firebase admin keys, `apps/mobile/.env*.local`).

## Components

- **App components** — `src/components/*.tsx` (signin-form, signup-form, dashboard-layout, app-sidebar, nav-main, nav-user, inline-actions, card-actions-menu)
- **Page components** — `src/components/pages/*.tsx` (see Dashboard page pattern above)
- **Modals** — `src/components/modals/*.tsx` (account, settings, add-expense, add-friend, create-group, pin-more, settl-up, segmented). Modal shells use `src/components/ui/modal.tsx`.
- **shadcn/ui primitives** — `src/components/ui/*.tsx` (button, card, sheet, sidebar, dropdown-menu, modal, etc.)
- **Custom hooks** — `src/hooks/use-mobile.ts` (responsive sidebar)
- Use `cn()` from `@/lib/utils` (`clsx` + `tailwind-merge`) to merge Tailwind classes

Layout notes: `DashboardLayout` renders the collapsible sidebar with `NavUser` in its **footer** (bottom-left) and a **fixed sidebar toggle button at bottom-right of the screen** (not inside the sidebar). Page action buttons should use `InlineActions` (inline buttons/cards near the page header) — the old floating bottom action bar (`floating-actions.tsx`) was removed.

## Supabase local dev

`supabase/config.toml` — ports 54321–54324. Run `supabase start`. Auth email confirmations disabled locally; emails go to Inbucket at `http://127.0.0.1:54324`. Config references `./seed.sql` but that file doesn't exist yet.

`supabase/migrations/` — starts with the December 2026 changes; earlier migrations and the original tables exist only in the hosted project, so `supabase start` doesn't recreate the full schema. There is one hosted project and no staging branch: migrations go straight to production. Apply a migration before deploying code that needs it.

`supabase/drafts/` — for SQL written for upcoming changes that isn't applied yet (now `push_backlog.sql`, which the code works with and without; the folder only exists when there is some). Agents write SQL here only, never against the hosted project unless the owner asks for it; a tested draft is applied as a migration before deploying the code that needs it, then moved to `supabase/migrations/` under its version number.

`supabase/pending/` — for migrations that must wait until some code is live (none at the moment; the folder only exists when there is one). Apply them after that deploy, then move them to `supabase/migrations/`. `users.email` and `users.phone` are empty (the originals are in `auth.users`) and signed-in users can't select either column.

**Access rules**: anyone with an account can call the Supabase API directly, so checks in the API handlers are not enough; RLS and grants have to enforce them too. A policy can't compare a row with its old values, so also limit which columns can be updated (see `friendships` and `group_invites`, where only `status` can change). Settlements must match a real balance (`private.check_new_settlement()`) and can't be edited or deleted (only `group_id, payer_id, payee_id, amount, note, client_id, request_hash` can be inserted); only members can write to a group's activity; group creators can only add themselves and accepted friends; leaving a group is logged by a trigger, not by the API. Never select or filter on `users.email` / `users.phone`: use the verified auth user for the signed-in person, `displayName()` for names, and `find_user_id_by_email()` for search.

**Policy speed**: a policy that calls a function with a column (`is_group_member(group_id)`) runs it for every row in the table, whoever asks. In `using`, compare the column with the caller's groups instead: `group_id = any ((select public.my_group_ids())::bigint[])`, which runs once per query and can use the index. In `with check`, `is_group_member()` is right: it's one call per row written. Check a changed policy with `node scripts/compare-access.js <file.sql>` in `tools/local-backend`.

## Local test backend (`tools/local-backend`)

A Docker-free stand-in for the backend, for the API checks and the app's Maestro tests: Postgres 17 (schema = `tools/local-backend/sql/schema.sql` + `supabase/migrations/` + `supabase/drafts/`), PostgREST, a fake Supabase Auth on `:54321` and the built Worker (`dist/`) on `:8787`, with Expo push faked. Nothing reaches the hosted project. A standalone project like `apps/mobile` (own lockfile, excluded from the root `tsconfig.json`; never install it from the root). Inside it: `pnpm bootstrap`, `pnpm db:reset`, `pnpm start`, `pnpm test:api` (91 checks; run `pnpm build` at the root first), `pnpm stop`. Accounts `u1@example.test`…`u12@example.test` / `Password123!`, email codes `123456`. Ports and data folder are set with `SETTLR_*` variables (its `:54321` clashes with `supabase start`). When the production base schema changes outside a migration, update `sql/schema.sql`. Details: `tools/local-backend/README.md`.

## Known quirks

- `.env` is git-tracked despite `.gitignore` having `.env*`; don't assume it's safe from commits
- `pnpm astro` is how you run the Astro CLI directly (e.g., `pnpm astro add`)
- shadcn CLI (`npx shadcn add`) is configured via `components.json`; custom components live in the same `@/components/ui` directory (e.g. `modal.tsx` is custom, not a shadcn add)
- `nav-projects.tsx` and `team-switcher.tsx` are unused shadcn template leftovers — not imported anywhere
- `FallingReceipts.astro` emits global CSS via `<style is:global>` — the lavalamp/bg classes are available everywhere without per-page `<style>` blocks
- Use Tailwind v4 `bg-linear-to-*` for gradients — `bg-gradient-to-*` (v3) silently does nothing
- Dashboard page titles/headings are plain `text-foreground` uppercase — no more gradient text
