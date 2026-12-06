# Deployment (portfolio demo)

The public instance runs on Vercel (Hobby, region `fra1`, Frankfurt), with a Neon PostgreSQL database created through the Vercel Marketplace (Free, region Frankfurt) and Brevo for e-mail (SMTP, free plan, 300 e-mails a day). Reminders are triggered by GitHub Actions (ADR-020). Demo mode is on.

The decisions behind this setup (2026-12-06):

- **Database:** Neon from the Vercel Marketplace, so there is no separate Neon account. Vercel's own Postgres product was retired in December 2024 and moved to Neon.
- **E-mail:** Brevo over SMTP. It needs no code changes, because the app only speaks SMTP.
- **Migrations:** they run in the Vercel build of production deployments only. Preview deployments never touch the database.
- **Demo reset:** manual only, with no schedule.
- **Google sign-in:** not configured. The button is hidden while `GOOGLE_CLIENT_ID` is empty.

## 1. Brevo

1. Create a free account.
2. Under _Senders, domains & dedicated IPs_, add and verify the sender address (a confirmation e-mail is sent to it). That address is `EMAIL_FROM`.
3. Under _SMTP & API → SMTP_, generate an SMTP key. Note the SMTP login, which looks like `…@smtp-brevo.com`.
4. Build `SMTP_URL` from them. URL-encode the `@` of the login as `%40`:

   ```text
   smtp://<login with %40>:<smtp key>@smtp-relay.brevo.com:587
   ```

   Port 587 upgrades the connection with STARTTLS.

Without an authenticated own domain, Brevo may replace the sender with its own address, but mails are still delivered. The demo accounts use `@vetslot.local`. In production the app skips e-mails to reserved domains (`.local`, `.test`, `example.com`, …) and logs that, so seed data does not bounce. Only visitors who register with a real address get e-mails.

## 2. Vercel project

1. _Add New → Project_ and import the GitHub repository. Vercel detects Next.js; leave the build settings alone.
   - `vercel.json` sets the region `fra1` and the build command `pnpm run vercel-build`.
   - That command runs `prisma migrate deploy` before `next build` when `VERCEL_ENV=production`.
2. The first, automatic deployment fails, because the environment variables are not set yet. That is expected; it is redeployed in step 3.4.

## 3. Database and variables

1. In the project, open _Storage → Create Database → Neon_ (Marketplace) and choose:
   - the Free plan;
   - region **Frankfurt (aws-eu-central-1)**, the same region as the functions. The region cannot be changed later.
2. Connect the database to the project for the **Production** environment only. Untick Preview and Development, so preview builds never get the production database. The integration then sets:
   - `DATABASE_URL`: the pooled connection, used by the app;
   - `DATABASE_URL_UNPOOLED`: the direct connection, used by migrations and the seed. `prisma.config.ts` reads it when `DIRECT_URL` is not set.

   It may add more variables (e.g. `POSTGRES_*`); the app ignores them.

3. Under _Settings → Environment Variables_, add the rest, again for **Production** only. Vercel ticks Preview and Development by default; untick them.

   | Variable                       | Value                                                                       |
   | ------------------------------ | --------------------------------------------------------------------------- |
   | `BETTER_AUTH_SECRET`           | `openssl rand -base64 48`                                                   |
   | `BETTER_AUTH_URL`              | the production URL, e.g. `https://vet-slot-demo.vercel.app` (no trailing /) |
   | `EMAIL_FROM`                   | the sender verified in Brevo                                                |
   | `SMTP_URL`                     | see Brevo above                                                             |
   | `CRON_SECRET`                  | `openssl rand -hex 32`                                                      |
   | `DEMO_MODE`                    | `true`                                                                      |
   | `DEMO_RESET_SECRET`            | `openssl rand -hex 32` (different from `CRON_SECRET`)                       |
   | `NEXT_PUBLIC_DEFAULT_LOCALE`   | `pl`                                                                        |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1` (makes Vercel use pnpm 11 from `packageManager`)                        |

   Leave `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `EMAIL_PROVIDER_API_KEY` unset.

4. _Deployments → … → Redeploy_ the latest production deployment. The build log should show `prisma migrate deploy` applying the migrations.
5. If the production URL differs from `BETTER_AUTH_URL`, correct the variable and redeploy. Sign-in, e-mail links and the same-origin check of the API all use it.
6. Always open the demo on the main domain (_Overview → Domains_). A deployment's own URL (`…-<hash>-<account>.vercel.app`) has a different origin: pages load there, but signing out answers `403 Invalid origin` and API writes answer `403 FORBIDDEN`.

Free databases scale to zero after a few minutes without traffic. The first request after a pause waits for the compute to wake up, which the 10 s connect timeout covers (ADR-021). Neon may delete a Free database that has been inactive for 90 days, but the 15-minute reminder cron keeps it in use.

## 4. GitHub

Under _Settings → Secrets and variables → Actions_:

- **Variable** `APP_URL`: the production URL, the same as `BETTER_AUTH_URL`.
- **Secret** `CRON_SECRET`: the same value as in Vercel.
- **Secret** `DEMO_RESET_SECRET`: the same value as in Vercel.

Setting `APP_URL` turns on the reminder cron (`reminders-cron.yml`, every 15 minutes).

## 5. First seed

The migrations create empty tables. Run _Actions → Demo reset → Run workflow_. It calls `POST /api/v1/internal/demo/reset`, which empties every table and writes the seed. Use the same workflow whenever the demo needs restoring.

## 6. Smoke test

On the production URL:

1. **Landing page:** prices and opening hours come from the database.
2. **Client:**
   1. _Log in_ → _Enter as client_.
   2. Book a visit in `/book`; it appears under the visits.
   3. Cancel it.
3. **Reception:**
   1. Log out → _Enter as reception_.
   2. The calendar shows the seeded visits; move one by drag and drop.
   3. Create a client in `/staff/clients/new` and book a visit for them.
4. **Admin:**
   1. _Enter as admin_.
   2. Change a setting; the change appears in the audit log.
   3. Deactivate and reactivate a room.
5. **Registration with a real address:**
   1. Register with your own e-mail; the verification e-mail arrives through Brevo.
   2. Verify, add a pet and book; the confirmation e-mail arrives.
6. **Reminders:**
   1. _Actions → Reminders cron → Run workflow_ succeeds; its log shows `sent/retried/failed/skipped`.
   2. The Vercel logs show no errors.
7. **Afterwards:** run _Demo reset_ to restore the data.

## Updating

- **Releasing a change:** pushing to `main` deploys to production, and new migrations run in that build. Preview deployments of other branches get no variables (step 3), so they fail at build time. Previews are not used for the demo.
- **Rotating `BETTER_AUTH_SECRET`:** set a new value, redeploy, then run _Demo reset_. The demo passwords are derived from the secret.
