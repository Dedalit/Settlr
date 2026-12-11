# Settlr mobile app

Expo SDK 58 (React Native 0.88), iOS/iPadOS 26+ and Android. Plan and decisions: `docs/mobile-plan.md`.

A standalone project with its own `package.json`, `pnpm-workspace.yaml` and `pnpm-lock.yaml`: install and run
everything from this folder, never from the repository root.

```bash
pnpm install
pnpm start            # Metro (needs a development build on the device/simulator)
pnpm ios              # expo run:ios: prebuild if needed, build, install, start Metro
pnpm typecheck        # tsc --noEmit
pnpm lint             # expo lint (ESLint, expo config)
pnpm test             # Jest (jest-expo)
pnpm run doctor       # expo-doctor (plain `pnpm doctor` is pnpm's own command)
```

`ios/` and `android/` are generated (Continuous Native Generation, `npx expo prebuild`) and git-ignored: change
native settings in `app.config.ts`, not in those folders.

## Configuration

Public values only, in `.env` (committed) or `.env.local` (ignored, e.g. for a local Supabase):
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_API_URL`. Everything prefixed
`EXPO_PUBLIC_` ends up in the app binary, so no secrets.

## Layout

```
src/
  app/          routes (expo-router), thin files that render a screen
    _layout.tsx           providers + root stack: (auth) | (app) | form sheets | update-required
    (auth)/               sign in, sign up, email code, forgot password, reset code, new password
    (app)/_layout.tsx     NativeTabs: Home, Groups, Friends, Activity (sidebar on iPad)
    (app)/(home,groups,friends,activity)/   one stack per tab; shared /groups/[id], /friends/[id]
    (app)/(home)/, (groups)/, ...           each tab's first screen (never in the shared folder: the
                          same URL in several tabs opens the wrong tab when the app starts)
    add-expense.tsx ...   form sheets on the root stack (add-expense, create-group, rename-group, ...)
  screens/      screen components (written once for iOS and Android)
  features/     logic: api (client, errors, endpoints), auth, query, money, config, navigation,
                groups (models in cents, wording, query hooks), expenses (split maths, hooks),
                account (your user id), dates
  components/   UI kit; *.ios.tsx / *.android.tsx only where the native control differs
  theme/        colours (iOS system colours, Material 3 on Android), type scale, navigation styling
e2e/            Maestro flows (+ subflows/, scripts/)
```

## Data

- One hook per endpoint (`features/groups/hooks.ts`, `features/expenses/hooks.ts`), keys in
  `features/api/endpoints.ts`. Keys are hierarchical: invalidating `['groups']` refreshes the list,
  every group and the invites. After a change, `features/query/invalidate.ts` refreshes everything
  that shows a balance.
- Hooks convert the API's euros to cents and parse dates once (`select`), so screens only see the
  app's models (`features/groups/model.ts`).
- Expense splits (`features/expenses/split.ts`): equal, custom amounts or percentages, always in
  whole cents and always adding up exactly (leftover cents go to the payer first for equal splits,
  by largest remainder for percentages). Each add-expense form makes one `clientId` (UUID) and
  resends it when saving is retried, so a request that got through isn't saved twice.

## Layout on wide windows

Decided by the window width (`useIsWide()`, 700pt+), never by the device type. Lists are at most
720pt wide and forms 520pt, centred. Large titles are drawn inside the content column instead of
the header (pass `title` to `Screen`/`FormScreen`) so they line up with the content. The add-expense
form is a page sheet on iOS: the same full-height card on iPhone, a large sheet on iPad.

## End-to-end tests (Maestro)

Run against the local backend (`tools/local-backend`), with the app's `.env.local` pointing at it and
a debug build on the simulator:

```bash
export JAVA_HOME=$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home PATH=$JAVA_HOME/bin:$PATH
maestro --device <id> test e2e/setup/disable-password-autofill.yaml   # once per simulator
maestro --device <id> test e2e/sign-in-and-tabs.yaml -e EMAIL=u1@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/relaunch.yaml     -e EMAIL=u1@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/groups.yaml       -e EMAIL=u1@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/add-expense.yaml  -e EMAIL=u1@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/friends.yaml        -e EMAIL=u5@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/friend-expense.yaml -e EMAIL=u5@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/settle-up.yaml      -e EMAIL=u10@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/invite.yaml         -e EMAIL=u9@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/account.yaml        # signs up its own account
```

`groups.yaml` opens "Flat 4B" (members, history, leaving refused while you owe money) and creates,
renames and leaves a new group. `add-expense.yaml` adds a €10 expense split €1/€2/€3/€4 in "Flat 4B"
and checks the history and that your balance went up by €9 (both change the local data; any number
of runs works). Override the group with `-e GROUP=...`. Screenshot names must be plain names.

`friends.yaml` sends u7 ("Elena Conti") a request, accepts it as u7, opens the new friend's page,
removes the friend, asks again and declines that request as u5, so it ends where it started
(`-e FRIEND_EMAIL= FRIEND_NAME= MY_NAME=` for other accounts). `friend-expense.yaml` adds a €10
expense with "Paolo Greco" (`-e FRIEND=`) from his page and checks the history and that he owes €5
more. A flow's own `env:` block would win over `-e`, so defaults are set with `evalScript` instead.

`settle-up.yaml` gives "Fabio Rinaldi" a small debt through the API, then settles from the group, the
"+" menu and his page (`-e GROUP= MEMBER=` for others). `invite.yaml` creates a group, invites "Anna
Marino", joins as her and both leave (`-e FRIEND= FRIEND_EMAIL=`). `account.yaml` signs up a new
account, renames it, changes its password and deletes it.

## Rules

- Data comes from the Settlr API (`features/api`), never from Supabase directly. Supabase is used for Auth only.
- API response types come from `src/lib/api-types.ts` in the website, imported as `@settlr/api-types` with
  `import type` only (ESLint enforces it): type imports are erased, so Metro never bundles that file.
- Money is whole cents (`features/money`); convert from/to the API's euros at the boundary.
- Changes (mutations) are never retried automatically and are disabled offline (`useIsOnline`).
- Accessibility: every control has a label; text scales with Dynamic Type / font size, so never fix heights;
  amounts are never shown by colour alone.

## Auth

supabase-js handles sign-in, sign-up with a 6-digit email code, and password reset with a 6-digit code. The
Supabase email templates must contain `{{ .Token }}` for the codes to arrive. The session is encrypted with
AES-256-GCM (key in SecureStore/Keychain) and stored in AsyncStorage. supabase-js is the only token refresher;
the API client asks it to refresh once on a 401 and retries the request once.
