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
                account (your user id), receipts (scanning and parsing), notifications,
                dates
  components/   UI kit; *.ios.tsx / *.android.tsx only where the native control differs
  widgets/      the iOS home screen widget (its logic is in features/widget)
  theme/        colours (iOS system colours, Material 3 on Android), type scale, navigation styling
modules/        our own native modules (receipt-text), linked by prebuild
scripts/        developer tools (receipt-eval)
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
  by largest remainder for percentages). Each add-expense and
  settle-up sheet makes one `clientId` (UUID) and resends it until something is saved, so a request that
  got through isn't saved twice. If the form was changed in between, the API answers `client_id_conflict`
  and the person chooses: keep the saved version, or save this one too (`features/query/save-attempt.ts`).

## Receipt scanning

"Scan receipt" in the "+" menu or in the Add expense form (`features/receipts`, `screens/receipts`). It all
happens inside the add-expense sheet: iOS can't open the scanner while another sheet is still moving.

**Receipts are read on the device.** The photo is never uploaded, there's no AI service and no key, and it
works offline (saving the expense needs a connection, as always). iOS only for now: `features/receipts/support.ts`
is the one switch that hides it on Android.

1. `capture.ts`: the system document scanner (all pages, as one receipt), or the photo picker when there is no
   scanner (simulator) or the person prefers it. `expo-document-scanner` throws at import without its native
   code, so it's loaded on use. Only start a capture from a tap.
2. `modules/receipt-text`: our own native module, around Apple's Vision. It returns pieces of text with their
   corners and a confidence, and decides nothing. `RecognizeDocumentsRequest` reads the same text as
   `RecognizeTextRequest`, but also tells how sure it is of each piece (the other one says 1.0 for misread
   amounts too). Small pictures are enlarged first. Language detection is off because more
   amounts were misread with it, and correction because it made no difference.
3. `read-receipt.ts`: reads every page twice when the text fills only part of the photo, the second time only
   that part. Vision shrinks large photos, so this is what makes a receipt on a table readable.
4. `parse/`: plain TypeScript from text to `{ description, total, currency, date, category }`. `rows.ts` puts
   labels and prices back on one row (tilted or curled paper), `labels.ts` says what a row is, `total.ts` picks
   the total, `shops.ts` has the known chains and words.
5. `prefill.ts`: what goes into the form and what is said about it. An amount that isn't in euros is never
   filled in, and what the person typed is only replaced after asking. Nothing is saved until they do it.

**A wrong total is much worse than none.** `total.ts` collects what confirms a total (what was paid, cash minus
change, the items added up) and what contradicts it. Anything in doubt stays empty, with a line that says so.
Keep it that way when adding a rule, and add a test with an invented receipt (`parse/test-receipt.ts`).

`session.ts` holds the steps without React, so every path (cancel, failure, late answers) is unit-tested. The
scanner's and picker's files are deleted as soon as they have been read, or aren't needed anymore.

Hermes isn't Node: named groups don't work with `matchAll` there (`groups` is undefined), while the tests pass.
Try new regular expressions in the app.

### Measuring it with real receipts

```bash
pnpm receipt-eval                    # ~/Documents/settlr-receipts, or give a folder
pnpm receipt-eval <folder> --rows    # also prints the text as it was read
```

Runs on a Mac, with the app's own Swift file and parser. With an `expected.json` in the folder it counts per
field what was right, empty and wrong (the format is at the top of `scripts/receipt-eval/run.mjs`). Results only go
to the terminal: never put real receipts, or text from them, in this public repository.

## Home screen widget (iOS)

`BalanceWidget`, small and medium. `features/widget/model.ts` words and formats everything it shows;
`features/widget/sync.ts` decides when it changes; `widgets/balance-widget.tsx` only draws.

- It refreshes when the app starts, opens or closes (if the numbers are over 30 seconds old), after
  signing in and after `invalidateBalances`. Nothing updates it while the app is closed: it counts the
  time since the last update by itself and asks to open Settlr once that is a day.
- Signing out, deleting the account, an expired session or another person signing in clears it right
  away, with everything planned for later. An answer that arrives after that is ignored.
- The function marked `'widget'` is turned into text and runs outside the app: it can't use anything
  declared outside it. `balance-widget.test.ts` runs it the same way.
- Amounts and names are `privacySensitive`, so iOS can hide them on a locked device. Keep that the last
  modifier, with no combined accessibility label around it: that label would still be read out.
- Android, and an app built without the widget extension, never load the widget or its data.

The layout reaches the widget the next time the app writes to it, so changing it needs no new build.
Changing its name, sizes or gallery texts (`app.config.ts`) does. "Cannot be cast to type String" from
`createWidget` means Metro has an old compiled copy: save the file again or restart Metro.

## Notifications and links

`features/notifications`, started from the root layout. `native.ts` is the only file that loads
expo-notifications, and nothing in it can stop the app from starting.

- **Asking**: call `suggestNotifications()` after something people want to hear about next time. Once no sheet
  or keyboard is open and the screen has been still for a moment (`ask.ts`), our own sheet explains what
  notifications are for; only its button opens the system's question. At most twice, 30 days apart
  (`ask-policy.ts`).
- **This device's token** (`device-registration.ts`): sent while someone is signed in and allows notifications,
  at most once a day unless it changes. Signing out removes it first, waiting 3 seconds at most; if the API
  can't be reached, the device stops receiving pushes instead. Needs `extra.eas.projectId` in `app.config.ts`;
  without it, and on simulators, there is no token and the app stays quiet. Tokens are never logged.
- **Taps and `settlr://` links** go through one allow-list (`features/navigation/links.ts`): `/friends`,
  `/groups`, either with an id, `/activity` and `/`. Anything else opens Activity (notifications) or Home
  (links). `+native-intent.ts` keeps links away from the router, which would open `/friends/5` in the wrong
  tab; `useOpenLinks` opens it in the Friends tab, on top of the list. Signed out, the link waits in memory.
- **Icon badge**: the unread count, set while the app runs. Pushes don't carry a number, so it doesn't change
  while the app is closed.

A test notification on a simulator (on iOS the API's `data` arrives under `body`, so write it that way):

```bash
echo '{"aps":{"alert":{"body":"Test"},"sound":"default"},"body":{"url":"/friends/5","type":"friend_request"}}' > push.json
xcrun simctl push <id> com.dedalit.settlr push.json
```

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
e2e/scripts/add-receipt-photos.sh <id>               # before each of the two scan flows
maestro --device <id> test e2e/scan-receipt.yaml      -e EMAIL=u9@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/scan-receipt-form.yaml -e EMAIL=u10@example.test -e PASSWORD='Password123!'
maestro --device <id> test e2e/notifications.yaml  -e EMAIL=u5@example.test -e PASSWORD='Password123!'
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

`scan-receipt.yaml` picks a photo without a receipt and then one with (the two newest photos, both invented),
and saves the prefilled expense in the first group. `scan-receipt-form.yaml` scans over typed values. The
simulator reads the photo itself. Maestro can't see the system photo picker, so photos are tapped by position.

`notifications.yaml` adds two €2 expenses with the account's first friend: the question about notifications
comes after the first one and, after "Not now", not after the second. Then the Account row, and `settlr://`
links with the app running, closed and signed out. In all other flows that question is off:
`subflows/sign-in.yaml` starts the app with the launch argument `notificationAsk: "off"` (iOS), and
`notifications.yaml` passes `NOTIFICATION_ASK: "on"`.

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
