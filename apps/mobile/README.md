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
pnpm doctor           # expo-doctor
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
    add-expense.tsx ...   form sheets on the root stack
  screens/      screen components (written once for iOS and Android)
  features/     logic: api (client, errors, endpoints), auth, query, money, config, navigation
  components/   UI kit; *.ios.tsx / *.android.tsx only where the native control differs
  theme/        colours (iOS system colours, Material 3 on Android), type scale, navigation styling
```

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
