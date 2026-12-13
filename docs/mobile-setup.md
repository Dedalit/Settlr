# Settlr mobile: account setup (owner steps)

These are the steps for Milestone 0 of [`mobile-plan.md`](./mobile-plan.md) that you do yourself in web consoles. Every step was checked against the official docs on 10 Dec 2026. The links are under each section; if a screen looks different, follow the linked page.

`<domain>` means the domain you buy in section 7, for example `settlr.app`.

## Rules for secrets

- **Never** paste a secret into chat, an issue, a commit, `wrangler.jsonc` or `.env`. `.env` is tracked by git, and Wrangler also reads it during local development.
- A secret goes to exactly one of three places:
  - into EAS (the expo.dev Credentials page or `eas credentials`),
  - into the Worker with `pnpm dlx wrangler secret put <NAME>`,
  - straight into the provider's dashboard (for example, the SMTP password goes into Supabase).
- These are secret: the Expo access token, the Firebase service-account JSON, the Supabase `sb_secret_…` key, the Anthropic API key, the Resend API key, and any Apple `.p8` key, certificate or Play service-account JSON.
- These are safe to send back: IDs, slugs, names, URLs, setting values and `google-services.json`.
- After uploading a downloaded key file, delete it from Downloads and empty the bin.

## Suggested order

1. **Start the slow clocks first.** Create the Google Play account (section 4): identity checks can take days, a D-U-N-S number up to 30 days, and personal accounts need a 14-day closed test.
2. **Buy the domain next** (section 7). Custom SMTP, the privacy policy and the deletion page all need it.
3. Do the rest in this order: Expo (1), Firebase (3), Apple (2), Supabase (5), Worker secrets (6), publisher details (8).

---

## 1. Expo / EAS

1. Sign up at <https://expo.dev/signup>. Turn on two-factor authentication in your account settings.
2. Create an organisation: click your username in the top menu, choose **Create Organization**, name it (for example `dedalit`) and click **Create**. An organisation makes later transfers easier and lets you create robot users.
3. In the organisation, go to **Projects**, then **Create a project**:
   - Name: `Settlr`
   - Slug: `settlr`
4. Open the project and copy its **ID** (a UUID). It is not a secret. The developer links the code to it with `eas init --id <ID>`.
5. Go to organisation **Settings → Access tokens** (`https://expo.dev/accounts/<org>/settings/access-tokens`) and turn on **Enhanced Security for Push Notifications**. From then on, Expo rejects any push request without a valid token, including tests from the [push tool](https://expo.dev/notifications) unless you paste a token there.
6. On the same page, add a **robot user**:
   - Name: `settlr-worker`
   - Role: **Viewer**. Expo doesn't say which role is the lowest that can send pushes. If the developer's first test push fails with "Insufficient permissions", open **Edit robot** and raise the role to **Developer**. The token keeps working.
7. Create a token for that robot, named `cloudflare-worker`, and copy it (Expo shows it once). Store it straight away with section 6:
   ```sh
   pnpm dlx wrangler secret put EXPO_ACCESS_TOKEN
   ```
   You can revoke it at any time on the same page.
8. **Free plan limits** (the plan resets on the 1st of each month and never bills you):
   - 15 Android and 15 iOS builds a month. When they're used up, builds stop until the 1st.
   - Builds wait in a low-priority queue (90+ minutes at peak), time out after 45 minutes, and only one macOS build runs at a time.
   - 60 CI/CD workflow minutes a month.
   - Over-the-air updates reach up to 1,000 monthly users.
   - Maestro test jobs on Expo Workflows and cloud Android emulators/iOS simulators are **not** on Free. The Starter plan ($19/month, including $45 of build credit) adds them. The developer will ask before you upgrade.

**Send back:** organisation slug, project slug, project ID, "push security on", "EXPO_ACCESS_TOKEN set", and the robot's role.

Docs:
- [Account types and organisations](https://docs.expo.dev/accounts/account-types/)
- [Access tokens and robot users](https://docs.expo.dev/accounts/programmatic-access/)
- [Enhanced push security](https://docs.expo.dev/push-notifications/sending-notifications/#additional-security)
- [Plans](https://docs.expo.dev/billing/plans/), [pricing](https://expo.dev/pricing) and the [billing FAQ](https://docs.expo.dev/billing/faq/)

---

## 2. Apple (App Store Connect and Developer account)

You need to be the Account Holder or an Admin of the paid team.

1. **Agreements.** In [App Store Connect](https://appstoreconnect.apple.com), open **Business**. If an agreement is waiting, accept it, because Apple blocks new app records until it is accepted. Settlr is free, so you don't need the Paid Apps agreement.
2. **App Group for the widget.** In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list), go to **Identifiers**, click **+** and choose **App Groups**:
   - Description: `Settlr shared data`
   - Identifier: `group.com.dedalit.settlr`

   **Done on 2026-12-13**, also attached to the App IDs `com.dedalit.settlr` and `com.dedalit.settlr.ExpoWidgetsTarget`, which Xcode registered.

   Click **Continue**, then **Register**. EAS could create the group itself, but only with a browser-style Apple login, so registering it by hand is more reliable.
3. **Let EAS create the App ID, certificates and the push (APNs) key. Don't create them by hand.** When the developer runs the first iOS build, EAS CLI asks for an Apple login in the terminal:
   - Type your Apple ID, password and 2FA code into that terminal yourself, never into chat.
   - Answer **yes** to: create the distribution certificate, create the provisioning profile, **Set up Push Notifications**, and **Generate a new Apple Push Notifications service key**.
   - EAS also registers the widget extension's App ID and attaches the App Group.
   - The APNs key doesn't expire. If it's ever revoked, pushes stop until a new one is uploaded.
4. **App record.** Once step 3 has created the bundle ID, go to App Store Connect → **Apps → + → New App**:
   - Platform: iOS (this covers iPad)
   - Name: `Settlr`
   - Primary language: your choice
   - Bundle ID: pick `com.dedalit.settlr` from the list
   - SKU: `settlr`
   - User access: Full Access

   If the name is taken, try a variant such as "Settlr: Split Expenses", and tell the developer the exact name.
5. Copy the app's **Apple ID** number from **App Information → General Information**. This is the `ascAppId`. Copy your **Team ID** from **Membership details** in the [developer account](https://developer.apple.com/account).
6. **TestFlight internal testers** (up to 100; no App Review needed for internal builds):
   1. Each tester has to be a user of your App Store Connect team. Go to **Users and Access → +**, enter their name and email, choose a role and give access to Settlr. If someone doesn't appear in the tester list later, change their role.
   2. Open the app, go to **TestFlight**, click **+** next to **Internal Testing**, name the group `Team` and tick **Enable automatic distribution**. Click **Create**, then **Invite Testers**.
   3. Testers install the TestFlight app and accept the email. Each build can be tested for 90 days.
7. If a build shows **Missing Compliance** (export encryption), tell the developer. The app only uses standard HTTPS, and they declare that in the app config.

**Send back:** Team ID, `ascAppId`, the final app name, "App Group registered", and the number of testers invited. Don't send their emails.

Docs:
- [Add a new app](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app)
- [Register an app group](https://developer.apple.com/help/account/identifiers/register-an-app-group)
- [Sign agreements](https://developer.apple.com/help/app-store-connect/manage-agreements/sign-and-update-agreements)
- [APNs keys](https://developer.apple.com/help/account/capabilities/communicate-with-apns-using-authentication-tokens)
- [Add internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers) and the [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview)
- EAS: [managed credentials](https://docs.expo.dev/app-signing/managed-credentials/), [iOS capabilities and App Groups](https://docs.expo.dev/build-reference/ios-capabilities/), [push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/) and [submitting to the App Store](https://docs.expo.dev/submit/ios/)

---

## 3. Firebase (Android push)

1. In the [Firebase console](https://console.firebase.google.com), create a project named `Settlr`. The project ID can't be changed later. **Turn Google Analytics off**: it isn't needed and keeps the Play Data safety form shorter.
2. On the project overview, click the **Android** icon (Add app):
   - Package name: `com.dedalit.settlr` (case-sensitive, and it can't be changed)
   - Nickname: `Settlr Android`
   - Leave SHA-1 empty.

   Click **Register app**.
3. Click **Download google-services.json**. It holds non-secret identifiers, so it's **safe to commit**: send it to the developer or put it at `apps/mobile/google-services.json`. Skip the Gradle steps Firebase shows, because Expo handles them.
4. Create the push key. In **Project settings** (gear icon), go to **Service accounts**, click **Generate new private key**, then **Generate key**. The JSON file that downloads is a **secret**.
5. Upload the key to EAS **(never commit it)**. Either:
   - on expo.dev: open the `settlr` project, go to **Credentials → Android**, click **Add application identifier** and enter `com.dedalit.settlr`. Under **Service credentials → FCM V1 service account key**, click **Add a service account key → Upload new key**, then **Save**; or
   - in a terminal: run `eas credentials`, choose **Android → production → Google Service Account → Manage your Google Service Account Key for Push Notifications (FCM V1) → Set up … → Upload a new service account key**.
6. Delete the downloaded key file. `.gitignore` already blocks `*firebase-adminsdk*.json`, in case a copy ends up in the repo.
7. Don't add restrictions to the API key in Google Cloud for now. If they're ever needed, the developer will give the exact settings.

**Send back:** `google-services.json`, the Firebase project ID, and "FCM V1 key uploaded to EAS".

Docs:
- [Add Firebase to Android](https://firebase.google.com/docs/android/setup)
- [Add an app](https://support.google.com/firebase/answer/9326094)
- [google-services.json](https://firebase.google.com/docs/android/google-services-plugin-and-file)
- [Expo: FCM V1 credentials](https://docs.expo.dev/push-notifications/fcm-credentials/)

---

## 4. Google Play (new account)

**Choose the account type:**

| | Personal | Organisation |
|---|---|---|
| Who | You as an individual | A legal entity (a company) |
| Needs | Identity check (a government ID may be asked for), plus proof that you can use a real **Android 10+ phone** through the Play Console app | A **D-U-N-S number** (free from Dun & Bradstreet; up to 30 days) and an organisation website and phone number |
| Shown on Play | Legal name, country and developer email | Organisation name, D-U-N-S, address, email and phone |
| Before production | A **closed test with at least 12 testers opted in for 14 days in a row** (rule for accounts created after 13 Nov 2023) | No tester rule |

Recommendation: **personal**, unless you already have a company with a D-U-N-S number. Create it now so the 14-day test can start as soon as the first build exists.

1. Sign up at <https://play.google.com/console/signup> with the Google account that should own the app; a dedicated one is better. Accept the Developer Distribution Agreement and pay the **US$25** one-time fee (credit or debit card; prepaid cards are refused).
2. Fill in your profile:
   - developer name (public; you can change it later),
   - legal name and address (taken from your Google payments profile),
   - contact email and phone,
   - **developer email**, which is public: use `support@<domain>` from section 7,
   - **trader status** (shown in the EEA and UK).
3. Complete **identity verification** (**Manage account → Account details**). Keep the email and phone working for the life of the account.
4. Personal accounts only: on **Home**, open **Verify that you have access to an Android mobile device**. Scan the QR code with the Play Console app on a non-rooted Android 10+ phone and tap **Verify**. A borrowed phone is fine.
5. **Android developer verification** (required since 30 Sep 2026): the identity check above covers it. When you create the app, Play registers `com.dedalit.settlr` to your account. If Play says that package name is taken, tell the developer straight away. Also clear any "Android developer verification" task shown on Home.
6. **Create the app:** **Home → Create app**:
   - Name: `Settlr`
   - Type: App
   - Price: Free

   Accept the declarations.
7. **Testers** (personal accounts): line up at least 12 people with Google accounts who will stay opted in for 14 days in a row. Their emails go into Play Console (**Test and release → Testing → Closed testing → Testers**), not into chat or git. The closed test starts once the developer has a build and the **App content** tasks are complete.
8. **App content → Privacy policy:** `https://<domain>/privacy` (the developer publishes the page).
9. **App content → Data safety.** Fill this in when the first build exists. The developer confirms the final list, and Play reviews it against how the app behaves.
   - General answers:
     - Collects or shares user data: **Yes**.
     - Encrypted in transit: **Yes**.
     - Account creation: **email and password**.
     - Users can request data deletion: **Yes**.
   - Every data type in the table is **Collected**, **not Shared**, and **required**. Supabase, Cloudflare, Expo, Anthropic and the Apple/Google push services act as service providers, and data passed to service providers doesn't count as sharing.

   | Data type (Play's names) | What it is in Settlr | Purpose |
   |---|---|---|
   | Personal info → Name | Display name | App functionality, Account management |
   | Personal info → Email address | Sign-in, finding friends | App functionality, Account management |
   | Personal info → User IDs | Account ID | App functionality, Account management |
   | Financial info → Other financial info | Expenses, balances and settlements you enter (Play's examples include debts) | App functionality |
   | App activity → Other user-generated content | Expense descriptions, group names | App functionality |
   | Photos and videos → Photos | Receipt photos. Tick **processed ephemerally**: they're sent to the Worker and Anthropic to be read, then not stored | App functionality |
   | Device or other IDs | Push notification token | App functionality |
   | App info and performance → Crash logs, Diagnostics | **Only if** crash reporting ships (the developer will say) | App functionality, Analytics |

10. **Data deletion URL:** enter `https://<domain>/delete-account`; the developer builds this page in Milestone 1. Google's rules for the page:
    - it loads without errors,
    - the way to request deletion is easy to find,
    - it names Settlr or the developer name exactly as on the store listing,
    - it works without reinstalling the app.

    Shared history with other people is anonymised rather than deleted, and the page will say so.
11. Later, not now: EAS Submit needs a separate Google service-account key for Play uploads. The developer will send those steps with the first Android build.

**Send back:**
- account type and developer name,
- the developer account ID (the number in the Play Console URL),
- whether the app was created and the package name accepted,
- whether device verification is done,
- how many testers are lined up (a count, not emails),
- your D-U-N-S status, if you chose an organisation account.

Docs:
- [Get started with Play Console](https://support.google.com/googleplay/android-developer/answer/6112435) (fee and account types)
- [Required account information and D-U-N-S](https://support.google.com/googleplay/android-developer/answer/13628312)
- [Testing requirements for new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465)
- [Device verification](https://support.google.com/googleplay/android-developer/answer/14316361)
- Android developer verification: the [Play Console guide](https://developer.android.com/developer-verification/guides/google-play-console) and [registering package names](https://support.google.com/googleplay/android-developer/answer/16984799)
- [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469)
- [Account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Expo: submit to Google Play](https://docs.expo.dev/submit/android/)

---

## 5. Supabase

Do 5a after section 7, because it needs the domain.

### 5a. Custom SMTP

Supabase's built-in sender only sends to members of your Supabase team and allows **2 emails per hour** on every plan. Suggested provider: **Resend**. Supabase lists it, and its free tier covers 3,000 emails a month and 100 a day (Pro is $20/month for 50,000).

1. Sign up at [resend.com](https://resend.com). Go to **Domains → Add Domain** and enter `mail.<domain>` (Resend recommends a subdomain). Pick the region nearest your users.
2. Click **Sign in to Cloudflare** so Resend adds its DNS records automatically, then wait for **Verified**. In the domain's settings, make sure **click and open tracking are off**: tracking rewrites links and breaks Supabase's email links.
3. Go to **API Keys → Create API key**:
   - Name: `supabase-smtp`
   - Permission: **Sending access**
   - Domain: `mail.<domain>`

   Copy it. It's a secret and goes only into the next step.
4. In Supabase, open [Authentication → Emails → SMTP Settings](https://supabase.com/dashboard/project/_/auth/smtp) and turn on custom SMTP:
   - Sender email: `no-reply@mail.<domain>`
   - Sender name: `Settlr`
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: the Resend API key

   Click **Save**.
5. Check [Authentication → Rate Limits](https://supabase.com/dashboard/project/_/auth/rate-limits). After you turn on custom SMTP in the dashboard, the email limit becomes 30 per hour. Leave it; Resend's free tier caps you at 100 a day anyway.
6. Test it: sign up on the website with a new address, then use "Forgot password".

### 5b. Email templates (6-digit code for the app; the website keeps its link)

In [Authentication → Emails → Templates](https://supabase.com/dashboard/project/_/auth/templates), edit **Confirm sign up** and **Reset password**:

1. **Leave the existing link line exactly as it is.** The website needs it.
2. Paste this below the link:
   ```html
   <p>Using the Settlr app? Enter this code instead:</p>
   <p style="font-size:24px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
   <p>The link and the code expire in 1 hour. If you didn't ask for this, you can ignore this email.</p>
   ```
3. Make this one edit and leave the templates alone afterwards; spam filters distrust templates that change often.
4. In [Sign In / Providers → Email](https://supabase.com/dashboard/project/_/auth/providers?provider=Email), check these settings:
   - **Confirm email** is on.
   - **Email OTP expiration** is `3600` or lower. This setting also controls how long the links stay valid; if you lower it, update "1 hour" in the text.
   - **Email OTP length** is `6`, if that setting is shown.

### 5c. Sessions and tokens

1. In [Authentication → Sessions](https://supabase.com/dashboard/project/_/auth/sessions):
   - Access token (JWT) expiry: `3600` seconds (the default; don't go below 300).
   - **Detect and revoke potentially compromised refresh tokens** (refresh-token rotation): **on**, with a reuse interval of `10` seconds.
   - Leave **time-box**, **inactivity timeout** and **single session per user** off. They're Pro-only, and single session would sign the website out whenever the phone signs in.
2. Open [Project Settings → JWT Keys](https://supabase.com/dashboard/project/_/settings/jwt) and only **read** the current signing key's type: "ECC (P-256)" or the legacy shared secret. Don't change it; the developer plans the switch.

### 5d. Leaked-password protection

1. Check your plan under **Organization → Billing**. This protection is **Pro and above** only.
2. If you're on Pro, turn on **Prevent use of leaked passwords** in [Sign In / Providers → Email](https://supabase.com/dashboard/project/_/auth/providers?provider=Email).
3. Tell the developer the same day. A user whose password appears in a known leak will get a "weak password" error at sign-in, and the website and app must explain it.
4. Don't change the minimum length or required characters without the developer, for the same reason.

**Send back:**
- SMTP provider and sender address, and whether the test email arrived,
- the final HTML of both templates (it contains no secrets),
- your OTP expiry and length,
- JWT expiry, refresh-token rotation on/off and the reuse interval,
- the signing key type,
- your Supabase plan, and whether leaked-password protection is on.

Docs:
- [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
- [Email OTP](https://supabase.com/docs/guides/auth/auth-email-passwordless#with-otp)
- [Rate limits](https://supabase.com/docs/guides/auth/rate-limits) and [changing them](https://supabase.com/docs/guides/auth/rate-limits/change)
- [Sessions](https://supabase.com/docs/guides/auth/sessions)
- [JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys)
- [Password security](https://supabase.com/docs/guides/auth/password-security)
- [Production checklist](https://supabase.com/docs/guides/security/production-checklist)
- Resend: [Supabase SMTP](https://resend.com/docs/send-with-supabase-smtp), [add a domain](https://resend.com/docs/add-a-domain), [Cloudflare DNS](https://resend.com/docs/dashboard/domains/cloudflare), [API keys](https://resend.com/docs/create-an-api-key) and [pricing](https://resend.com/pricing)

---

## 6. Secrets for the Worker

Each secret lives only in Cloudflare's encrypted secret store for the `settlr` Worker. None of them go into git, `wrangler.jsonc` `vars`, or the tracked `.env`. If the developer ever needs one locally, they'll use the git-ignored `.dev.vars`.

| Name | What it's for | Where to create or revoke it |
|---|---|---|
| `SUPABASE_SECRET_KEY` | Server-only jobs with no signed-in user, such as the scheduled push sender. It bypasses Row Level Security, so it's the most sensitive of the three. | Supabase → [Project Settings → API Keys](https://supabase.com/dashboard/project/_/settings/api-keys/) → **Secret keys → New secret key**, named `cloudflare_worker` (a new `sb_secret_…` key you can revoke). Leave the legacy keys alone. |
| `ANTHROPIC_API_KEY` | Receipt scanning with Claude. | Claude Console; see the steps below. |
| `EXPO_ACCESS_TOKEN` | Sending pushes now that enhanced push security is on. | expo.dev; see section 1. |

**Anthropic key with a spend limit** ([Claude Console](https://platform.claude.com)):

1. Go to **Settings → [Workspaces](https://platform.claude.com/settings/workspaces) → Create workspace** and name it `settlr`.
2. Go to [Spend limits](https://platform.claude.com/spending/spend-limits). Under **Workspace limits**, pick `settlr`, click **Set limit** and enter a monthly amount (for example US$20). Check the organisation's monthly limit on the same page. When the limit is reached, scanning stops until the next month or until you raise it.
3. Create a [service account](https://platform.claude.com/keys/service-accounts) named `settlr-worker` and add it to the `settlr` workspace. A service-account key suits unattended servers.
4. On [API keys](https://platform.claude.com/keys/api-keys), click **Create key**:
   - Linked account: `settlr-worker`
   - Workspace: `settlr`
   - Name: `cloudflare-worker`

   Copy the key.

**Store the three secrets.** Run these in the repo folder (where `wrangler.jsonc` is). Paste each value at the "Enter a secret value" prompt:

```sh
pnpm dlx wrangler login
pnpm dlx wrangler secret put SUPABASE_SECRET_KEY
pnpm dlx wrangler secret put ANTHROPIC_API_KEY
pnpm dlx wrangler secret put EXPO_ACCESS_TOKEN
pnpm dlx wrangler secret list
```

- `secret put` immediately deploys a new version of the current code, which is harmless.
- Secrets stay in place through later deploys.
- `secret list` shows names only.
- You can also do this in the dashboard: **Workers & Pages → settlr → Settings → Variables and Secrets → Add → type Secret → Deploy**.

**Send back:** the output of `wrangler secret list` (names only), the Anthropic workspace name, and the monthly limit you set.

Docs:
- [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
- Anthropic: [spend limits](https://platform.claude.com/docs/en/api/rate-limits#spend-limits), [workspaces and their limits](https://platform.claude.com/docs/en/manage-claude/workspaces) and [API key types](https://platform.claude.com/docs/en/manage-claude/api-keys)

---

## 7. Custom domain (before the first TestFlight build)

The app has its API address built in, so the domain has to exist before the first TestFlight build. Until then, development uses `settlr.dedalit.workers.dev`.

1. **Buy the domain.** In Cloudflare, go to **Domains → Register domains**, search, click **Purchase**, then choose the term and fill in the contact details. Then:
   - Verify the registrant email Cloudflare sends you. Without it, ICANN puts the domain on hold.
   - Turn on DNSSEC (optional, recommended).

   If you buy the domain somewhere else, use **Domains → Onboard a domain** and switch the nameservers at your registrar.
2. **Attach it to the Worker.** Go to **Workers & Pages → settlr → Settings → Domains & Routes → Add → Custom Domain**, enter `<domain>` and click **Add Custom Domain**. Cloudflare creates the DNS record and certificate. This fails if the hostname already has a CNAME record. Leave `workers.dev` on until the developer says otherwise.
3. Open `https://<domain>` and check that the site loads and you can sign in.
4. **Update Supabase.** In [Authentication → URL Configuration](https://supabase.com/dashboard/project/_/auth/url-configuration), add `https://<domain>/**` to **Redirect URLs** and keep the `workers.dev` entry. Once step 3 works, set **Site URL** to `https://<domain>`. Otherwise email links keep pointing at the old address.
5. **Contact addresses.** Go to **Compute → Email Service → Email Routing → Onboard Domain**.
   1. Add your personal inbox as a destination address and verify it.
   2. Create routing rules for `support` and `privacy` that **Send to an email** (your inbox).
   3. Test each address by sending from a different account.
6. Tell the developer, so they can add the domain to `wrangler.jsonc` (keeping it attached on every deploy) and to the app.

**Send back:**
- the domain and the exact hostname(s) attached,
- whether `workers.dev` is still on,
- whether the Supabase URLs are updated,
- whether `support@` and `privacy@` are working.

Docs:
- [Register a domain](https://developers.cloudflare.com/registrar/get-started/register-domain/)
- [Onboard an existing domain](https://developers.cloudflare.com/fundamentals/manage-domains/add-site/)
- [Workers custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [Email Routing](https://developers.cloudflare.com/email-routing/get-started/enable-email-routing/)

---

## 8. Publisher details for the privacy policy

Both stores require a privacy policy URL. The developer writes the page from these details:

1. **Publisher name:** the legal name of the person or company publishing Settlr. It should match the Apple seller name and the Play legal or developer name.
2. **Contact email:** public, for privacy questions and deletion requests, for example `privacy@<domain>` (section 7). It must keep working.
3. **Country:** where you or your company are based. It decides which law the policy refers to (for example, the GDPR in the EU).
4. **Effective date:** the day the policy goes live. Usually that's the day the developer publishes the page, before the first external test.
5. Optional but usual in the EU:
   - a postal address (the GDPR expects the data controller's contact details),
   - whether you declare yourself a **trader** under the EU Digital Services Act on both stores. If you do, your address and phone number are shown on the store pages.

**Send back:** all of the above.

Docs:
- [App Store Connect: app privacy](https://developer.apple.com/help/app-store-connect/reference/app-information/app-privacy)
- [EU DSA trader requirements (Apple)](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements)
- [Play: required account information and trader status](https://support.google.com/googleplay/android-developer/answer/13628312)

---

## Checklist: what to send back

No secret values go in this list. For the secrets, only confirm that they're set.

| # | Item | Section |
|---|---|---|
| 1 | Expo organisation slug, project slug `settlr`, project ID | 1 |
| 2 | Enhanced push security on; robot role; `EXPO_ACCESS_TOKEN` set | 1 |
| 3 | Apple Team ID, `ascAppId`, final app name | 2 |
| 4 | App Group `group.com.dedalit.settlr` registered; number of internal testers invited | 2 |
| 5 | `google-services.json` (file) and Firebase project ID | 3 |
| 6 | FCM V1 key uploaded to EAS; local copy deleted | 3 |
| 7 | Play account type, developer name, developer account ID, D-U-N-S status (organisations) | 4 |
| 8 | Play app created, package `com.dedalit.settlr` accepted, device verification done | 4 |
| 9 | Number of closed-test testers lined up (at least 12 for a personal account) | 4 |
| 10 | SMTP provider, sender address, test email received | 5a |
| 11 | Final HTML of the "Confirm sign up" and "Reset password" templates; OTP expiry and length | 5b |
| 12 | JWT expiry, refresh-token rotation and reuse interval, signing key type | 5c |
| 13 | Supabase plan; leaked-password protection on or off | 5d |
| 14 | `wrangler secret list` output (names only); Anthropic workspace and monthly limit | 6 |
| 15 | Domain, attached hostname(s), `workers.dev` status, Supabase URLs updated, `support@` and `privacy@` working | 7 |
| 16 | Publisher name, contact email, country, effective date (plus address and trader status if they apply) | 8 |
