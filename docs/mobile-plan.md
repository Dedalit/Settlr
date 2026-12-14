# Settlr mobile app: plan

Expo SDK 58 (React Native 0.88), `apps/mobile` in this repo as a standalone project with its own lockfile.
iOS / iPadOS 26+ first, Android (API 24+) in v1. App "Settlr", `com.dedalit.settlr`. Paid Apple team.

Decisions (2026-12-09): screens written once; one cross-platform chart library; Android widget after Expo SDK 59; receipts are read but not stored; no pins or in-app theme setting (the app follows the system); Android is built and tested in the cloud (EAS), not on the development Mac; no Google Play account yet; a custom domain is bought before the first TestFlight build (development uses `settlr.dedalit.workers.dev`).

Decisions (2026-12-14): receipts are read entirely on the phone, without a cloud service, so only in the app and not on the website; the photo is never uploaded or kept. The server-side scanning built in milestone 1 was removed before it ever went live. iPhone comes first; Android, Firebase and Google Play follow later.

## Principles
- The Worker API stays the only place with business rules. API changes are additive; the app sends its version and the API can require a minimum version ("Update required" screen).
- Screens are written once in React Native. Native feel comes from native navigation (NativeTabs, native stack headers, form sheets) and a small kit of ~10 platform components (`.ios.tsx` SwiftUI / `.android.tsx` Compose via `@expo/ui`): picker, switch, menu, date picker, list row, segmented control, etc.
- Every database rule is enforced in Postgres, not only in the API (see AGENTS.md "Access rules"). Migrations go to production one at a time, by one owner, after the code that tolerates them is deployed.
- Never test against production. A full local backend (`supabase start` + production schema + seed data) runs the end-to-end tests.

## Milestone 0: accounts (user, with my step-by-step notes)
Expo/EAS account and project · Firebase project (Android app + FCM key, key uploaded to EAS, never committed) · Google Play Console · custom domain for the site/API · custom SMTP for Supabase Auth emails · publisher details for the privacy policy · Android toolchain on this Mac (or cloud builds).

## Milestone 1: backend for apps (web repo; deployed before the app exists)
- Auth: `Authorization: Bearer` accepted on `/api/*`, verified locally with `getClaims()` (ES256 keys); invalid -> 401 JSON. Signed-out `/api/*` -> 401 JSON instead of a redirect. `/api/auth/` prefix match fixed. Web sign-out becomes local-scope and POST-only. Password change happens on the device.
- Reliability: idempotency keys on `POST /api/expenses` and `POST /api/settlements`; error `code`s on API errors; app version header + minimum-version endpoint.
- Account deletion: migration (`users.auth_id` nullable, ON DELETE SET NULL), `delete_my_account()` that anonymises the profile and shared history and deletes the login in one transaction; recent sign-in required; in the app, in the web account modal, and a public deletion page (Google Play).
- Public pages: privacy policy, support, account deletion.
- Web bug fixes: removing a friend can hit the wrong friendship; "Add expense" on a friend page leaves you out; Italian API messages to English.
- Shared response types in `src/lib/api-types.ts` (types only, no imports), used by the handlers and the app.
- `GET /api/balances/summary` for the widget.
- Push: `push_tokens` (unique token, registration via a function that moves ownership, max ~10 per user, deleted at sign-out and deletion); expense notifications for participants (own rule, no "one unread" limit; web activity feed handles the type first); notification columns limited so users can only change `read`; sending from the Worker right after the insert, plus a cron sweeper (custom Worker entry that adds `scheduled`); atomic claiming to avoid duplicates; Expo enhanced push security; lock-screen text without amounts.
- Receipts: nothing on the server. They are read on the phone (decision of 2026-12-14, see milestone 4).
- `.gitignore` for signing keys and credentials. Local backend: schema dump + `supabase/seed.sql`.

## Milestone 2: foundation and one complete slice
- Project setup, CNG (`ios/`, `android/` generated), iOS 26 deployment target, EAS config, crash reporting, EAS Update.
- Navigation: 4 tabs (Home, Groups, Friends, Activity) + a "+" menu (Add expense / Scan receipt / Settle up: header button on iOS, floating button on Android). Sheets on a root stack. Shared detail routes `/groups/[id]`, `/friends/[id]` for push links. iPad: sidebar; layouts react to window width (iPhone and Android windows are resizable too).
- Auth on device: email + password, 6-digit email codes for confirmation and password reset (no universal links needed). supabase-js is the only token refresher; session encrypted (key in SecureStore). Full clean-up on sign-out.
- Data: TanStack Query, ~30 s stale time, refetch on app focus, cached data read-only offline with a banner, no automatic retries of changes.
- Money in whole cents, comma decimal input, EUR formatted with the device locale.
- Slice: sign-in -> Groups -> Group detail -> Add expense, on iPhone, iPad and Android, with Jest and Maestro passing. Early checks: EAS build with widget extension signing, NativeTabs + sheets on Android, Maestro on Xcode 27.
- Then: TestFlight internal testing and the Google Play closed test start (14-day clock for personal Play accounts).

## Milestone 3: remaining screens (parallel agents, each owning its files)
Home (stats, three charts with one cross-platform library + text summaries, recent activity) · Groups (invites, create, leave) · Group detail (members, history, rename, invite, settle up) · Friends (requests, add friend, remove) · Friend detail · Activity (filters incl. settlements, marks read) · Account (name, email, password, sign out, delete account, privacy policy link).

## Milestone 4: extras
- Push: permission asked after a meaningful action, Android channels, taps open the right screen.
- Receipt scanning: system document scanner (VisionKit; ML Kit on Android, later), photo-picker fallback, the text read on the phone itself, prefilled expense form, warning if not in euros. No consent screen, because nothing is sent anywhere.
- Widget: iOS (small, medium; Liquid Glass accented; private amounts); refreshed when the app opens and after changes, "updated X ago". Android widget after Expo SDK 59 brings tap-to-open.

## Status (2026-12-14)
Milestones 1 to 4 are built on the branch `mobile`. On 2026-12-14 the server side of receipt scanning was removed, and the app switches to reading receipts on the phone. Tests: 64 API checks (2026-12-14); 528 app unit tests and 14 Maestro flows on both an iPhone and an iPad simulator (2026-12-13, before that switch). The app was also tried on a real iPhone against the local test backend, with a camera scan and the widget.

The website work (`dev`, PR #20) is live since 2026-12-13. Before this branch goes live: apply `supabase/drafts/` in the order given in `AGENTS.md`, then deploy. The accounts and keys in `docs/mobile-setup.md` are needed for push notifications and Android.

Not checked yet:
- Android: only the JavaScript bundle has been built. The first EAS build will be the first native compile.
- Real push delivery, and that pushes stop after signing out offline.
- Reading real receipts on an iPhone, without a connection too.
- VoiceOver and TalkBack by ear.
- Widget: tinted and clear modes, a device in another language, clearing after account deletion or an expired session.
- Notifications: the Account row after "Don't Allow", and the question at the largest text size and in dark mode.
- Receipts: camera access denied.
- The app icon and the notification icon are still Expo's template.

Known limits:
- Someone can leave a group when their total there is 0 but they still owe one member and are owed by another. The others keep seeing those balances.
- The widget only updates when Settlr is opened or used, not when somebody else adds an expense.

## Milestone 5: hardening and release
Accessibility (VoiceOver/TalkBack labels on amounts, largest text sizes, no colour-only meaning, contrast in dark mode) · Android release-build test (R8) · privacy labels / Data safety, encryption declaration, age rating, iPad screenshots · demo account with seeded data for reviewers · manual device checks (push, widget, scanner) · App Store and Play submission.

## v1 is done when
All web features work in the app on iPhone, iPad and Android; push, receipt scanning and the iOS widget work on real devices; Jest and Maestro pass on iOS and Android; the app is live on TestFlight and in a Play testing track, and submitted for review.
