# VetSlot

[![CI](https://github.com/justyna13/vet-slot-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/justyna13/vet-slot-demo/actions/workflows/ci.yml)

**Live demo: <https://vet-slot-demo.vercel.app>**. On the login page, use "Wejdź jako klient / recepcja / administrator" to enter as a client, receptionist or administrator. The data is sample data and can be reset at any time.

VetSlot is a booking system for one veterinary clinic:

- **Pet owners** register, add their pets and book visits online.
- **Reception** runs the day in a calendar and creates accounts for people who walk in without one.
- **An administrator** manages doctors, rooms, services, working hours and booking rules.

The interface is Polish; the code and documentation are English.

It is a portfolio project. It aims at production-grade full-stack work in these areas:

- data modelling;
- transactions under concurrency;
- authentication and roles;
- auditing;
- testing and CI/CD;
- deployment;
- i18n and accessibility.

![Booking: choosing a day and time](docs/screenshots/booking.png)

## The problem

A visit can only be booked if a suitably specialised doctor and a suitable room are both free for the whole visit, buffer included. In a clinic, the same slot can be requested at once from the website and at the front desk. Checking availability in application code is not enough, because two requests can both see the slot as free. In VetSlot, **double booking is impossible because the database refuses it**, and the app turns that refusal into a clear message.

## Features

- **Clients:**
  - sign up with e-mail verification;
  - keep pets with their visit and vaccination history;
  - book in a four-step wizard that shows only times when a doctor and a room are free;
  - cancel or reschedule up to a configurable number of hours before the visit;
  - get e-mail confirmations and reminders;
  - export their data (JSON) and delete their account.
- **Reception:**
  - day calendar with a column per doctor or per room;
  - drag and drop to move a visit, with confirmation;
  - visit details with status changes and staff notes;
  - client search and a client card;
  - intake form for walk-in clients, which creates a real account;
  - booking on behalf of a client;
  - urgent visits that list the conflicting visits and help move them.
- **Admin:**
  - doctors with specializations, rooms, and visit types (price, duration, buffer);
  - weekly working hours, doctors' time off, room blocks;
  - booking rules: slot step, cancellation window, horizon, minimum notice, visit limit;
  - users: role changes and bans;
  - audit log viewer.
- **Everywhere:**
  - light and dark theme;
  - mobile-first layouts;
  - keyboard access;
  - a REST API with OpenAPI docs at [`/api/docs`](https://vet-slot-demo.vercel.app/api/docs) (Swagger UI: [`/api/docs/ui`](https://vet-slot-demo.vercel.app/api/docs/ui)).

| Reception calendar                                                           | Admin: working hours                                               | Mobile booking                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| ![Reception day calendar by doctor](docs/screenshots/reception-calendar.png) | ![Admin working hours editor](docs/screenshots/admin-schedule.png) | ![Booking wizard on a phone](docs/screenshots/booking-mobile.png) |

## Tech stack

| Area      | Choice                                                                               |
| --------- | ------------------------------------------------------------------------------------ |
| Framework | Next.js 16 (App Router, `proxy`), React 19, TypeScript (strict)                      |
| Database  | PostgreSQL 17 (`btree_gist` exclusion constraints), Prisma 7 with the `pg` adapter   |
| Auth      | Better Auth: e-mail + password, TOTP two-factor for staff, Google sign-in (optional) |
| UI        | Tailwind CSS, shadcn/ui, lucide, `@dnd-kit/core` for the calendar, TanStack Query    |
| Forms     | react-hook-form with the same Zod schemas the API uses                               |
| Time      | Luxon; UTC in the database, `Europe/Warsaw` in the UI and e-mails                    |
| i18n      | next-intl (`pl` default, `en` scaffold)                                              |
| E-mail    | SMTP via nodemailer: Mailpit locally, Brevo in production                            |
| Tests     | Vitest (unit, and integration against real PostgreSQL), Playwright with axe          |
| Hosting   | Vercel (Frankfurt) + Neon PostgreSQL (Frankfurt); GitHub Actions for CI and the cron |

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>(Server + Client Components)"]
    subgraph Vercel["Vercel (Next.js, fra1)"]
        Proxy["proxy.ts<br/>locale, CSP nonce,<br/>optimistic redirects"]
        Pages["Pages<br/>(Server Components)"]
        API["/api/v1 Route Handlers<br/>apiHandler: origin → auth →<br/>rate limit → Zod → service"]
        Auth["/api/auth<br/>Better Auth"]
        Services["server/<br/>domain services<br/>(framework-free)"]
    end
    DB[("PostgreSQL (Neon)<br/>exclusion constraints,<br/>outbox, audit log")]
    SMTP["Brevo SMTP"]
    GH["GitHub Actions<br/>CI · reminder cron · demo reset"]

    Browser --> Proxy --> Pages
    Browser -- "writes (fetch)" --> API
    Browser --> Auth
    Pages -- "reads" --> Services
    API --> Services
    Auth --> DB
    Services --> DB
    Services -- "after() / cron" --> SMTP
    GH -- "POST /internal/cron/reminders" --> API
```

- **Domain services:** business rules live in `server/` and take a plain actor, not a request.
- **Thin route handlers:** `apiHandler` checks the origin, authenticates, authorizes, applies rate limits, validates with Zod, calls the service and maps errors to one JSON contract (`{ error: { code, message, details } }`).
- **Reads and writes (ADR-018):**
  - pages read in Server Components through the services;
  - every write goes from the browser to `/api/v1`, followed by `router.refresh()`;
  - live data (free slots, the reception calendar) uses TanStack Query.
- **Authorization** is checked in every handler and page guard. The proxy only redirects early and is not a security boundary.
- **Reference:** the data model is in the [ERD](docs/erd.md); decisions are recorded as ADRs in [`docs/decisions.md`](docs/decisions.md).

## How double booking is prevented

- **Exclusion constraints in the database.**
  - Each visit stores `starts_at`, `ends_at` and `occupied_until` (end plus the cleaning buffer).
  - Three PostgreSQL exclusion constraints (`EXCLUDE USING gist`) reject overlapping confirmed or completed visits for the same doctor, the same room and the same pet.
  - They hold for any client of the database, not only for this app.
- **Room fallback in one transaction.** Booking tries each suitable room inside a `SAVEPOINT`:
  - a room conflict rolls back to the savepoint and tries the next room;
  - a doctor conflict answers `409 SLOT_TAKEN`;
  - a pet conflict answers `409 PET_BUSY`.
    The wizard keeps every other choice and asks only for a new time.
- **Visit limit per client.** A transaction-scoped advisory lock protects it, so parallel bookings by one client cannot exceed it.
- **Concurrent changes to one visit.** Optimistic locking with a `version` column answers `409 VERSION_CONFLICT`. Write conflicts and deadlocks are retried.
- **Tested.** `tests/integration/concurrency.test.ts` fires parallel bookings for the same slot against a real database and expects exactly one to succeed.

Availability itself is computed per request (ADR-009, ADR-010):

1. start from the working hours;
2. remove time off, room blocks and existing visits;
3. apply the slot grid, the minimum notice and the booking horizon.

Unit tests cover DST days. One day takes about 12 ms on seeded data ([`docs/performance.md`](docs/performance.md)).

## Authentication and security

- **Roles:** `client`, `reception`, `admin`.
  - Sign-up always creates a client; only an admin assigns staff roles.
  - Changing a role requires a sign-in from the last 15 minutes.
- **Staff two-factor:** staff must use an authenticator app (TOTP).
  - The second factor is tracked per session, so a password-only or Google session of a staff member cannot open staff pages or APIs (`403 TWO_FACTOR_REQUIRED`).
  - Staff sessions expire after 8 hours, or after 30 minutes idle.
- **Accounts created by reception** (ADR-004, ADR-012):
  - the receptionist reads the e-mail address back to the client and confirms it;
  - the account has no password until the client uses the "forgot password" link, which the e-mails to such clients point to;
  - the reset proves ownership of the mailbox, so it also verifies the e-mail;
  - if the person signs in with Google instead, any password and sessions created before are removed, which guards against pre-account takeover.
- **Web security:** Content Security Policy with per-request nonces and security headers; same-origin checks for every write; rate limits stored in the database, per user and per IP; bans.
- **Audit log:** append-only (a database trigger refuses UPDATE and DELETE) for configuration, role, ban and account events.
- **Logs:** JSON logs with a request id on every API response. Personal data is kept out: query values in Prisma errors are stripped before logging (ADR-021).
- **Security checklist:** [`docs/security.md`](docs/security.md) maps the plan's checklist to the code. Dependencies are audited in CI and updated by Dependabot.

## Personal data: anonymised, not deleted

A client can export their data and delete their account from the account page (ADR-017).

- **Export.** It needs no re-authentication; it is limited to 5 per hour and audited.
- **Deletion anonymises in one transaction:**
  - the name, phone, e-mail, consents and sign-in methods are removed or replaced;
  - upcoming visits are cancelled;
  - pending e-mails are dropped.
- **Clinical history stays.** Past visits, pets and vaccinations stay attached to an anonymous profile. The clinic needs that history (vaccinations given, procedures done), and keeping it without the person's identity still honours the deletion request.
- **Audit log.** It keeps actor ids and IP addresses as security records, never the name, phone or e-mail. An integration test searches every text column of the database for the original values after deletion.

The data inventory, consents and retention are in [`docs/privacy.md`](docs/privacy.md).

## Internationalization

- **Texts:** all of them are in `messages/pl.json`; `messages/en.json` mirrors the keys as a scaffold for a second language.
- **Routing:** next-intl serves `pl` without a prefix (`localePrefix: "as-needed"`).
- **Formatting:** dates, times, numbers and prices go through next-intl formatters in the clinic's time zone.
- **E-mails:** they use the same message files.
- **Checks:**
  - `pnpm i18n:check` fails when the locales differ or the code references a missing key;
  - a unit test checks that every API error code has a message in both locales.

## Running locally

Requirements: Node.js 22.12+, pnpm 11, Docker.

```sh
cp .env.example .env               # then set BETTER_AUTH_SECRET (32+ characters), e.g. openssl rand -base64 48
pnpm install                       # also generates the Prisma client
docker compose up -d               # PostgreSQL on :5433, Mailpit on :1025 (UI: http://localhost:8025)
pnpm exec prisma migrate deploy    # create the schema
pnpm db:seed                       # doctors, rooms, services, sample clients and visits
pnpm dev                           # http://localhost:3000
```

- **Demo sign-in:** set `DEMO_MODE=true` in `.env` to get the demo buttons on the login page. Never enable it in a real deployment.
- **Reminders:** run `pnpm cron:dev` next to `pnpm dev` to send due reminders every minute. The e-mails appear in Mailpit.
- **Database browser:** `pnpm db:studio` opens Prisma Studio.

Useful scripts:

| Command                           | What it does                                                    |
| --------------------------------- | --------------------------------------------------------------- |
| `pnpm lint` / `pnpm format:check` | ESLint, Prettier                                                |
| `pnpm typecheck`                  | route types + `tsc --noEmit`                                    |
| `pnpm test`                       | unit tests (Vitest)                                             |
| `pnpm test:int`                   | integration tests: resets and seeds `<db>_test`, then runs them |
| `pnpm test:coverage`              | integration tests with coverage (as in CI)                      |
| `pnpm test:e2e`                   | Playwright: own server on :3100 and own database `<db>_e2e`     |
| `pnpm i18n:check`                 | locale key consistency                                          |
| `pnpm perf:check`                 | availability and calendar timings, query plans                  |
| `pnpm build`                      | production build                                                |

The test databases are created next to the one in `DIRECT_URL` and reset on every run; the development database is never touched. Before the first e2e run, install the browser with `pnpm exec playwright install chromium`.

## Tests and CI

- **Unit tests:** availability (with DST days), interval arithmetic, appointment rules, the calendar layout, e-mail templates, error mapping and the API client.
- **Integration tests (real PostgreSQL):**
  - the API endpoints, including an authorization matrix of every endpoint × every role;
  - concurrency;
  - reminders and their idempotency;
  - anonymisation and auth flows.
- **Playwright:**
  - the shell, guards, the 404 page, the mobile menu and registration;
  - every test fails on serious axe (WCAG 2.1 AA) violations, CSP violations and page errors;
  - a one-off axe pass covered 16 client and public views in light and dark theme, with no violations.
- **GitHub Actions:** three jobs on every push:
  - quality: audit, lint, format, typecheck, unit tests, i18n, build;
  - integration with coverage, on a PostgreSQL service;
  - e2e, with PostgreSQL and Mailpit.

## Deployment

Production runs on Vercel (Hobby, `fra1`) with Neon PostgreSQL from the Vercel Marketplace and Brevo SMTP. The step-by-step guide is [`docs/deployment.md`](docs/deployment.md). In short:

- **Deploys:** pushing to `main` deploys. The production build runs `prisma migrate deploy` first; preview builds never touch the database.
- **E-mail delivery (ADR-020):**
  - mails are sent right after a booking or change with Next.js `after()`;
  - a GitHub Actions workflow calls the reminder endpoint every 15 minutes as the guarantee;
  - Vercel Cron on the Hobby plan runs only once a day, which is why GitHub Actions is used;
  - GitHub may start scheduled runs late and disables them after 60 days without repository activity.
- **Demo reset:** the "Demo reset" workflow empties every table and writes the seed again; it also empties the audit log. It runs by hand only. Demo accounts cannot be changed, banned or promoted.
- **Cold starts:** the database may sleep after a quiet period. Connections time out after 10 s, and an unreachable database answers `503 UNAVAILABLE` with a friendly message instead of hanging.

## Known limitations

- **No e-mail, no account:** clients without an e-mail address cannot be registered. Every visit belongs to an account with a real address.
- **Data export:** it has no re-authentication. This is deliberate; it is rate-limited and audited.
- **Activation:** accounts created by reception are activated through the "forgot password" link, not a dedicated invitation link.
- **Not built, by decision:**
  - the admin statistics dashboard (its API exists);
  - Playwright flows beyond the basic ones (the rules behind them are covered by integration tests);
  - a manual screen-reader pass;
  - axe scans of the reception and admin areas.
- **Google sign-in:** implemented, but not configured on the demo instance.
- **E-mail language:** e-mails are sent in the default locale; there is no per-user language yet.
- **Keyboard and the calendar:** drag and drop has no keyboard mode; "Move" in the visit panel is the keyboard path.
- **Query cost:** availability queries scan earlier history. That is fine at demo size; the remedy is described in [`docs/performance.md`](docs/performance.md).

## What's next

- An invitation link with account activation instead of the "forgot password" path.
- Re-authentication before the data export.
- Clients without an e-mail address (phone-only records).
- CAPTCHA on sign-up and password reset.
- More OAuth providers.
- Online payments.
- The statistics dashboard and a per-user e-mail language.

## How AI tools were used

The project was built with an AI coding agent working from a detailed written plan ([`plan.md`](plan.md)) under my direction.

- **Steps and approval:** the agent worked one stage and one step at a time. I approved each step before it was committed and reviewed the screens myself.
- **My decisions:** scope and service choices were mine, e.g. leaving out the statistics dashboard, choosing GitHub Actions for the cron and Brevo for e-mail. They are recorded in [`docs/progress.md`](docs/progress.md) and the ADRs.
- **Current APIs:** library APIs change quickly (Next.js 16, Prisma 7, Better Auth). The agent had to read the documentation shipped with the installed versions, or their source, before using an API, and record non-obvious findings as ADRs.
- **Verification:**
  - every change passed lint, typecheck, unit tests, integration tests against a real database, the i18n check and a production build before it was committed; CI runs the same checks plus Playwright;
  - behaviour that matters (concurrency, authorization for every role, DST, anonymisation) has dedicated tests instead of relying on generated code being right;
  - performance was measured, not assumed.
- **The product itself makes no AI or LLM calls.**

## Documentation

- **Data model:** [`docs/erd.md`](docs/erd.md)
- **Decisions:** [`docs/decisions.md`](docs/decisions.md), ADR-001 to ADR-021
- **Security and privacy:** [`docs/security.md`](docs/security.md), [`docs/privacy.md`](docs/privacy.md)
- **Deployment:** [`docs/deployment.md`](docs/deployment.md)
- **Performance:** [`docs/performance.md`](docs/performance.md)
- **Progress:** [`docs/progress.md`](docs/progress.md), per stage, with the requirement checklist
- **API:** OpenAPI at `/api/docs`, Swagger UI at `/api/docs/ui`
