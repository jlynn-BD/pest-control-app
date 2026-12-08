# Deploying PestApp Field

This repo deploys as three pieces, all provisioned in one shot by `render.yaml`:

- **pestapp-db** — managed Postgres (paid Basic-256mb plan; the free tier expires after 30 days and suspends the database)
- **pestapp-backend** — the Express/Prisma API (paid Starter plan; still no persistent disk attached — see note below)
- **pestapp-web** — the Expo app exported as a static site (always free on Render)

## One-time setup (manual — only you can do these)

1. **Create a GitHub repo and push this code.**
   ```bash
   git remote add origin <your-new-repo-url>
   git branch -M main
   git push -u origin main
   ```
2. **Create a free Render account** at https://render.com (sign in with GitHub is easiest — it also handles the repo-access step below).
3. In the Render dashboard: **New → Blueprint**, connect the GitHub repo, and select it. Render reads `render.yaml` at the repo root and provisions all three services automatically — no manual field entry needed.
4. Wait for all three services to finish their first deploy (a few minutes). Render will show you the live URLs for `pestapp-backend` and `pestapp-web`. The backend's start command seeds demo data automatically on every boot (Shell/one-off jobs need a paid plan, and the seed script is idempotent, so this runs it instead of requiring a manual step) — no action needed here.
5. Send your boss the `pestapp-web` URL, and follow **Accounts & sign-in security** below to create real accounts. (The seed script still creates three sample accounts, `admin@`, `office@` and `tech@pestapp.dev`, all with the password `password123`. That password is published in this repo, so use them only to get started. Once a real admin with a second step exists, the server locks any of them nobody has set up, on every restart - deleting one does not bring it back usable.)

## Accounts & sign-in security

Everyone signs in with their **own** account: email + password + a second step (a 6-digit code). There is no self-signup and no shared login.

**Adding people (admin only):** Settings → Team → "+ Add a person". The app shows a one-time temporary password; give it to the person privately. At their first sign-in they choose their own password and set up their second step. Admins can also reset a password, reset someone's second step (lost phone), unlock an account, or turn off access (they're signed out everywhere immediately; their past work stays).

**First-time setup right after this was deployed:** sign in as `admin@pestapp.dev` / `password123`, set up two-step sign-in, create real accounts (including a second admin), then turn off the three `@pestapp.dev` demo accounts under Team. (After that first real admin exists, the next restart also locks any demo account that was never signed in to, so it cannot be used even if it is recreated.)

**Second step:** the person picks an authenticator app (works today, no cost, works offline) or text-message codes. Text messages need a Twilio account: add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER` (or `TWILIO_MESSAGING_SERVICE_SID`) to the `pestapp-backend` environment in the Render dashboard. Until then the app only offers the authenticator option. US carriers require a number registered for A2P 10DLC (or a verified toll-free number) before texts are delivered reliably; Twilio walks you through this and it can take days, so start early. Each person also gets 10 one-time recovery codes at setup.

**Sessions ("remembered" logins):** a sign-in stays alive while it keeps being used (15-minute access tokens, renewed by a refresh token that rotates every time, 7 days idle limit) but never longer than 30 days in total, after which a full sign-in with the second step is required again. A session that didn't complete the second step can never renew. Turning someone off, resetting their password or second step, changing a password, or "sign out of all devices" ends their sessions at once. A refresh token that's replayed after use ends the whole session.

**Other protections:** 5 wrong passwords/codes lock the account for 15 minutes; limits on sign-in attempts per address; sign-in activity is recorded (`AuthEvent` table); the API only answers the deployed web app's origin; stored authenticator secrets are encrypted.

**Audit trail (activity log):** every change is recorded as *who did what, to which record, and when*: inspections created/started/completed, findings added/edited/deleted, photos uploaded, site-map edits (marker moves, walls, labels, shapes), checklist answers, signatures, customer/property/appointment changes, reports generated and downloaded, estimates, checklist-template edits, and account actions (people added, turned off, passwords/two-step reset). Edits keep the **previous and new values**; deletes keep a copy of what was deleted. Work done offline is logged when it syncs, with the device's own time kept alongside the server's. Admins and office staff read it under Settings → Activity log (filter by person, area, or search; admins also see sign-ins), and an inspection page has a "View history" link. Entries can't be edited or deleted: there is no route for it and a database trigger refuses it. Passwords, codes and tokens are never written to it. Nothing is purged automatically.

**Easier sign-in (no password to remember):** the sign-in screen asks for an email and a **Continue**, then sends a 6-digit code **to that account's email address**; typing it signs the person in. Nobody has to set anything up first. A password is still available ("Use my password instead") for anyone who can't use it, and for accounts with a temporary password to replace. Each code works once, for 10 minutes; at most 5 can be requested per account per 10 minutes; 5 wrong codes lock the account for 15 minutes. If email isn't configured, a verified phone with Twilio (below) is used instead, and if neither is set up the app just shows the password form.

**To switch emailed codes on, add one email provider to the `pestapp-backend` environment in the Render dashboard** (then redeploy/restart). Nothing is sent until you do:

- **Resend (recommended - sends over HTTPS):** create an account at resend.com, verify the domain you want to send from (they show the DNS records to add), create an API key, then set `RESEND_API_KEY` and `EMAIL_FROM` (for example `Blue Duck PestApp <signin@yourdomain.com>`). Without a verified domain Resend only delivers to your own address, so the domain step is needed.
- **Or any SMTP mailbox** (Google Workspace / Gmail with an app password, Outlook, SendGrid...): set `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASS` and `EMAIL_FROM`. Note: Render may block outbound SMTP ports on free instances - if codes never arrive, use Resend.

**Customer report emails.** When an inspection is completed and both the technician and the customer have signed, the customer is emailed their signed PDF report automatically (to the email on the customer record, or their primary contact's). It uses the same email setup as sign-in codes, so the sending domain must be verified, otherwise Resend refuses to deliver to customers. Optional: set `EMAIL_REPLY_TO` (for example the office address) so a customer's reply reaches a person instead of the no-reply sender. The report screen shows when and where it was sent, with an **Email to customer** button to resend or to send after adding a missing address.

Use a mailbox the whole crew can't read; the code is the key to the account. (Optional, later: text-message codes work the same way once Twilio is set up and a person has verified their phone in Settings -> Easier sign-in; a verified phone is used only when email isn't configured.)

**Face ID / fingerprint sign-in (passkeys):** in the web app (Safari / Chrome, or installed to the home screen) a person can tap **Turn on Face ID** in Settings -> Easier sign-in (or on the one-time offer after signing in). From then on **Sign in with Face ID** on the sign-in screen needs no email, password or text. It uses WebAuthn passkeys: only the public key is stored (table `Passkey`), the private key never leaves the person's device, and it only works from the app's own web address (derived from `CORS_ORIGINS`, default `https://pestapp-web.onrender.com`). No extra service is needed. An admin "reset password" or "reset two-step" also removes that person's Face ID devices, and turning an account off blocks it. On Android it is the phone's fingerprint or face unlock (Chrome, Samsung Internet or the installed web app; the phone needs a screen lock set, and Android 9 or newer); on iPhone/iPad it is Face ID / Touch ID. This is web-only: the native (Expo) app doesn't offer it.

**Emergency switch:** setting `MFA_ENFORCED=false` on the backend turns the requirement off for accounts that haven't set up a second step. Don't leave it that way.

**Who sees what:** admins and office staff see everything. A technician's own to-do list (the inspections list, appointments) holds only the jobs assigned to them, and only they can change those. Any technician can *open and read* any inspection - search an address and see what a crewmate already found there, with its photos, signatures and report - but cannot change it; and nobody can change an inspection once it is completed. Estimates and follow-ups stay with their owner. All enforced on the server (`backend/src/lib/technicianScope.ts` for who, `backend/src/lib/inspectionLock.ts` for completed), including for the offline sync. Customers and properties stay a shared company directory on purpose, because technicians add and look up clients in the field. An inspection can only be handed to another technician by an admin or office user.

**Internal copy of every report.** The same moment the customer is emailed, a second email goes to **the technician who did the inspection** (the email they sign in with - use their Blue Duck address when you add them in Team) and to **hello@trustblueduck.com**. It carries the signed PDF (the exact file the customer received) and an accountability summary: property, customer, the technician, when it was started / measured / completed, who signed and when, how many findings, and whether the customer's copy went out. The customer never sees that summary. It is sent even if the customer has no email on file (and says so), and a technician whose login is a demo address (example.com, pestapp.dev) is skipped. Optional: set `REPORT_COPY_TO` on the backend to use different office address(es) (comma separated) instead of hello@trustblueduck.com; the technician is always added. `COMPANY_TIMEZONE` (default `America/Indiana/Indianapolis`) sets the time zone shown. Jobs completed before this existed are marked as already handled, so only new jobs are copied. Each copy is recorded in the activity log (`report.copied`) and the report screen shows when it was sent.

**Address lookup (Google).** When a technician starts a new inspection and types an address that isn't on file, the app suggests real addresses as they type; tapping one fills in the street, city, state and ZIP exactly as Google writes them ("123 Waterman Dr"), and saves Google's place id on the property. That way the same address is found next year however it is typed, and picking an address you already have reuses the existing record instead of creating a duplicate. It is **off until you set it up** (the app then just lets people type the address in, as before):

1. Google Cloud Console -> create or pick a project and **turn on billing** (Google requires it, even if usage stays inside the free allowance).
2. APIs & Services -> Library -> enable **Places API (New)**.
3. APIs & Services -> Credentials -> **Create credentials -> API key**. Under *API restrictions* choose *Restrict key* -> **Places API (New)** only. Also set a budget alert and a daily quota cap (APIs & Services -> Places API (New) -> Quotas) so a mistake can't run up a bill.
4. Render -> `pestapp-backend` -> Environment -> add **`GOOGLE_PLACES_API_KEY`** = the key -> Save. The key lives only on the server; the app never sees it.

Optional: `PLACES_REGION_CODES` (default `us`; comma separated two-letter codes, e.g. `us,ph`). To limit cost the app only asks Google once an address has a house number and 5+ characters, waits for a short pause in typing, and the server allows at most 90 lookups a minute per person. Needs a connection; offline, typing the address in still works. Code: `backend/src/modules/places/routes.ts`, `mobile/src/screens/inspections/NewInspectionScreen.tsx`.

**Inspection order:** every inspection starts the same way - pick the property, then **measure and map it** (tap *Create site map*, draw the walls or add a plan photo, then tap *Continue to inspection* at the bottom of the site map). Until that is confirmed the checklist, findings and signatures are closed (`mobile/src/lib/useMeasuredLock.ts`), because findings and their photos are placed on that diagram. (The separate "Photos of the property" card was removed from the inspection page at Matt's request; photos on findings and checklist steps remain, and any property photos taken earlier still print in the report.) After it, the app goes straight into the checklist, and every area can be done in any order.

**How issues are recorded.** In the checklist, each item is *No visible issues* or *Issues*. There is no "check all" button. For *Issues* the inspector writes what the issue is and taps **Add to site map**; the app asks for a photo, then they tap the map where it is, and the app asks "Is this where it should go?". The issue is saved as a finding (severity Medium - edit it from the issue's *Edit* link), with the photo attached and an X at that spot on the map. The same item can have several issues, each added the same way. An item marked *Issues* with nothing recorded blocks **Next area** and the final signatures. Photos are only taken this way (and for "not accessible" areas); there is no "photos before you start" step and no separate "+ Add finding" or "+ Marker" button. Code: `mobile/src/components/ChecklistPanel.tsx`, `mobile/src/screens/inspections/SiteMapScreen.tsx` (placing), `mobile/src/lib/pendingIssue.ts`. It is stored on the inspection as `measuredAt` (and syncs); inspections that existed before this step was added were marked measured by the migration, so nothing in progress is locked out. The lock is in the app, not enforced by the server.

**Security alert emails** (`backend/src/lib/securityAlerts.ts`, sent with the same email setup as sign-in codes): admins are emailed when someone is added, deleted, re-enabled or given a different role, when a password or second step is reset, when an account is locked after failed sign-ins, and when a sign-in session looks copied. Each person is emailed when their own account is signed in to from a device it has not been used on before, or its password / fingerprint unlock changes. The same alert is not repeated within 10 minutes. Set `SECURITY_ALERTS=false` to turn it off.

## Backups and recovery

Everything the app stores - customers, inspections, signatures, **and every photo and PDF** - lives in the one Postgres database (`pestapp-db`), so backing up that database backs up everything.

**1. Render's own backups (already on - the database is on a paid plan).** Render continuously backs up paid databases and can restore to any moment in the last few days (3 on a Hobby workspace, 7 on Professional - check the Recovery tab). To use it: Render -> `pestapp-db` -> **Recovery** -> pick a time. Restoring creates a *new* database; point `DATABASE_URL` at it, so nothing is overwritten. The same tab has **Create export** for a one-click downloadable copy.

**2. Your own copy, off Render (recommended weekly, and before any risky change).**

1. Render -> `pestapp-db` -> **Connections** -> copy the **External Database URL**. Treat it like a password.
2. In the project folder run `npm run backup -w backend` and paste the URL when asked (the typing is hidden and it is not saved anywhere).
3. It writes `~/pestapp-backups/pestapp-<date>.jsonl.gz` (readable only by you), reads it back to prove it is complete, and prints a SHA256. Copy the file somewhere private and **not** on this computer only (an encrypted drive or a private cloud folder). It contains customer data and photos.

It only reads the database and never changes it.

**Keep a copy off this computer automatically.** Run it once with a private cloud folder (iCloud Drive or Google Drive; never a shared folder):

```bash
npm run backup -w backend -- --copy-to "$HOME/Library/Mobile Documents/com~apple~CloudDocs/PestApp Backups"
```

The folder is remembered, so every later `npm run backup -w backend` also copies the new file there and checks the copy is identical. If the folder is missing the backup still succeeds and says so. macOS may ask once to let Terminal use iCloud Drive: allow it.

**Restoring from your copy** (into a new, empty database - it refuses anything else):

1. Create a new empty Postgres database on Render and copy its External URL.
2. `DATABASE_URL='<new url>' npm run prisma:migrate:deploy -w backend` (creates the empty tables).
3. `npm run restore -w backend -- ~/pestapp-backups/<file>.jsonl.gz` and paste the new URL when asked. It loads everything in one all-or-nothing step and counts the rows afterwards.
4. Point the backend's `DATABASE_URL` at the new database.

`npm run restore -w backend -- <file> --check` only verifies a backup file, with no database needed - handy for checking an old backup is still good.

**Test a restore at least once** before you need one. A backup that has never been restored is a hope, not a backup.

## File storage (Cloudflare R2)

Photos, signatures, site-plan images and report PDFs are kept in a private Cloudflare R2 bucket once these are set on `pestapp-backend` (Render -> Environment):

| Variable | Value |
|---|---|
| `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` (the **Default** S3 endpoint, no bucket name on the end) |
| `R2_BUCKET` | `pestapp-files` |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | from an R2 API token with **Object Read & Write** on this bucket only |
| `MAX_FILE_BYTES` (optional) | largest single file, default `1073741824` (1 GB). Uploads are also never allowed past 15 MB, because they are held in the server's 512 MB of memory; allowing more would need uploads streamed straight to R2. |
| `R2_MAX_TOTAL_BYTES` (optional) | total the bucket may hold, default `10737418240` (10 GB). R2 has no hard quota, so the app enforces this one. |

Without the four `R2_*` variables everything stays in the database (the `StoredFile` table), as before.

**How it behaves.** New files go only to R2 (a failed R2 write is an error, never a database write). Reads try R2 first, then the database, for files not migrated yet. A file over the size limit is refused (HTTP 413); a write that would pass the total limit is refused (HTTP 507, "storage is full, contact the office"). Admins get one email at 80% full and one when full (they re-arm below 70%). Files are only served through the signed-in API: admins and office can open any file; technicians can open any inspection's files (the team rule, read only) and property site plans; anything else is refused. The bucket must stay private: in Cloudflare, keep **Public Development URL** disabled and no **Custom Domain** on it.

**Logs.** Every file operation is one JSON line in Render's Logs; search `storage.` - events `storage.start` (at boot: which storage is in use, whether R2 is reachable, how full it is), `storage.save`, `storage.read`, `storage.read_fallback`, `storage.read_denied`, `storage.delete`, `storage.reject_size`, `storage.reject_quota`, `storage.quota_warning`, `storage.migrate`, `storage.purge`, `storage.verify`. Each carries the file key, size, result, timing, the person and a request id (also returned to the app as the `X-Request-Id` header). File contents and keys/secrets are never logged. Rejections and storage warnings are also in the in-app Activity log.

**Moving existing files out of the database** (Render -> `pestapp-backend` -> **Shell**, after the R2 variables are set and deployed):

1. `npm run storage:migrate -w backend -- --dry-run` - lists what would be copied; changes nothing.
2. `npm run storage:migrate -w backend` - copies every file to R2 one at a time and checks each copy (size and checksum). Deletes nothing. Safe to run again (copied files are skipped).
3. `npm run storage:verify -w backend` - at this point it should only report that files are still in the database.
4. `npm run storage:migrate -w backend -- --purge` - removes from the database only files whose R2 copy is verified, then confirms the table is empty.
5. `npm run storage:verify -w backend` - must say "All good". `npm run storage:recount -w backend` resets the usage total from the bucket if verify says it is off.

**Roll back.** Before step 4, removing the four `R2_*` variables puts everything back on the database (files saved to R2 in the meantime would then not open until the variables are back). After step 4 the files live only in R2, so keep the variables.

**Backups.** `npm run backup -w backend` covers the database; once files are in R2 they are no longer inside it. R2 is durable storage, but it does not keep deleted files, so don't delete objects in the Cloudflare dashboard by hand.

## Known limitations on the free tier

- **File uploads don't persist.** No disk is attached on the free backend plan, so photos, site-map images, and generated PDFs live on ephemeral local disk and disappear whenever the service restarts (including the automatic spin-down after 15 minutes idle). Findings/checklist/treatment data in Postgres is unaffected — only the actual files. Fix: upgrade `pestapp-backend` to a paid instance type and attach a Render Disk (ask and I'll wire it into `render.yaml`).
- **The Postgres database expires after 30 days** on the free plan. Fine for a review period; upgrade before that if you want to keep it.
- **Offline/camera/GPS features don't work in a browser.** The web build (what `pestapp-web` serves) can't use the on-device SQLite store or a real camera the way the native app does — this is a browser limitation, not a bug. Anything that requires actually starting/editing an inspection in the field needs the native app via Expo Go, not the web link. The web link is great for reviewing customers, properties, completed inspections, reports, checklists, site maps, and estimates.

## Redeploying after code changes

Render auto-redeploys `pestapp-backend` and `pestapp-web` on every push to `main` (this is the default for Blueprint-provisioned services). `pestapp-backend`'s start command runs `prisma migrate deploy` before booting, so schema changes apply automatically — no manual migration step needed on future deploys.
