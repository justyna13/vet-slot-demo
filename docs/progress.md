# Project progress

## Stage 0 — Foundation

- Status: acceptance criteria passed.
- Done: Next.js and TypeScript scaffold, Polish-first i18n, Tailwind/shadcn setup, theme provider, environment validation, structured logging, local services, test runners, and CI workflow.
- Verification: lint, formatting, typecheck, unit tests, i18n check, production build, Playwright smoke test, PostgreSQL, and Mailpit pass.

## Stage 1 — Database

- Status: acceptance criteria passed.
- Done: Prisma domain schema, PostgreSQL migration with exclusion and CHECK constraints plus an append-only audit log, idempotent demo seed, database error mapping, PostgreSQL integration tests, Mermaid ERD, and CI integration job.
- Verification: on a clean local PostgreSQL test database, the migration applied; the seed ran twice (200 appointments, 5 doctors, 5 rooms, 8 visit types, 3 clients, and 6 pets); all 4 integration tests passed, including overlap rejection for all 3 exclusion constraints, acceptance of adjacent appointments, and rejection of audit-log UPDATE and DELETE. Lint, formatting, typecheck, and unit tests pass.
- Next: Stage 2 — authentication and authorization.
- Known issues: Prisma 7 does not support `--skip-seed` for `prisma migrate reset`; the flag was removed from the integration-test setup. `migrate reset` does not run the seed automatically, so the test setup runs it explicitly twice.

## Stage 2 — Authentication and authorization

- Status: done except the manual Google OAuth check (needs real credentials).
- Done: Better Auth (email + password with verification and reset, Google, TOTP two-factor with backup codes, database rate limiting with stricter auth rules), merged auth tables and migration, automatic `client_profiles` for self-registered users, Polish auth e-mails, `server/auth` session + guards (two-factor per session, staff session limits, re-authentication), `server/http` `apiHandler` (origin check, auth, roles, Zod, persistent rate limit, error mapping), admin-only role change and staff two-factor reset endpoints with audit, audit of every new session, auth pages with translated errors, forced two-factor enrollment flow, proxy redirects for `/account`, `/staff`, `/admin`, CSP with nonces and security headers, demo mode.
- Verification: lint, format, typecheck, unit tests (21), i18n check and production build pass. Integration tests (24, in `tests/integration/auth.test.ts`) pass on a freshly migrated and seeded database: role matrix for the admin endpoints (anonymous, client, reception, admin without 2FA, admin), staff without two-factor denied, role escalation rejected, 429 on sign-in, staff-created account blocked before activation and activated by password reset. Manually checked in the browser: CSP does not block hydration, demo sign-in works, protected routes redirect to `/login`.
- Next: Stage 3 — domain services.
- Known issues: Google sign-in and linking (including activation of a staff-created account) is configured from the source-code analysis in ADR-004 but not tested, either automatically or manually; it will be checked after Google credentials are configured. `/account`, `/staff`, `/admin` pages arrive in stages 5-7, so post-login redirects currently land on a 404. Rules "unverified client cannot self-book" and "duplicate e-mail on staff client creation" belong to the booking and `createByStaff` services (stage 3) and are tested there. `prisma migrate reset` (used by `pnpm test:int`) asks for explicit consent when run by an AI agent.

## Stage 3 — Domain services

- Status: acceptance criteria passed.
- Done: clinic time utilities and interval arithmetic (ADR-009); availability service with a pure algorithm and a transaction-aware loader (ADR-010); booking with room fallback through savepoints, an advisory-locked active-visit limit, status state machine with optimistic locking, cancel and in-place reschedule with the client window, urgent visits with a conflict list (ADR-011); staff-created client accounts and pet creation (ADR-012); reminder outbox (booking, day-before, reschedule, cancellation, vaccination) and the cron-callable sender with retries (ADR-013). Every write runs in one transaction with an `appointment_events` row, reminders and an audit entry.
- Verification: `pnpm test:coverage` (unit + integration on a reset, seeded test database): 241 tests pass (also with `TZ=UTC`), domain coverage 97.9% lines (threshold 85%). Covered: 20 parallel bookings of one slot give exactly one success (some losers stopped by the exclusion constraint itself, checked once), last free room between two doctors, one pet with two doctors, the active-visit limit under parallel requests; golden availability day; DST days; all state transitions; client window; reschedule and booking atomicity (forced failure of the last write rolls everything back); staff-created client: duplicate e-mail (any case, also in a race) and activation by password reset followed by self-service booking; reminders idempotent across overlapping cron runs, and a hanging SMTP call times out (20 s default) instead of blocking the queue. Lint, formatting, typecheck, unit tests, i18n check and production build pass.
- Changed along the way: `mapPostgresError` maps the pet exclusion constraint to `PET_BUSY` (one Stage 1 test expectation adjusted); `pnpm test:coverage` now runs unit and integration tests together and replaces `pnpm test:int` in the CI integration job; seed reminder times follow 7.7 (18:00 / 09:00 clinic time).
- Next: Stage 4 — REST API. Carry over: per-staff rate limit on `POST /staff/clients` (7.9 step 6) via `apiHandler`; cron endpoint calling `sendDueReminders`; vaccination endpoint calling `enqueueVaccinationReminder`; resolving the `Actor` (with `clientId`) from the session.
- Known issues: Google sign-in and account linking (including activation of a staff-created account through Google) has no automated test yet; section 13 asks for integration tests with a mocked provider, in addition to the manual check that is pending credentials. Integration test fixtures (users) are not deleted after a run because audit rows reference them; the test database is reset by `pnpm test:int` / `pnpm test:coverage`.

## Stage 4 — REST API

- Status: acceptance criteria passed.
- Done: endpoint definitions that build both the Route Handler and the OpenAPI 3.1 document (`GET /api/docs`); generated route files with a test that they match the registry (ADR-014). Public, client, staff, admin and internal endpoints from section 8:
  - client profile, pets, availability and visits;
  - staff calendar, clients, pets, visits, urgent visits and vaccinations;
  - admin CRUD for the clinic configuration, settings, users with role changes, two-factor reset and bans, statistics and the audit log (ADR-015);
  - cron and demo reset with bearer secrets, and demo-mode limits for demo staff (ADR-016);
  - data export and account anonymisation (ADR-017).

  Role-aware DTOs: response schemas strip fields a role must not see.

- Verification: `pnpm test:coverage` (unit + integration on a reset, seeded test database): 289 tests pass, coverage 96.8% lines (threshold 85%). The authorization matrix covers every endpoint for anonymous, client A, client B, reception and admin from a hand-written table. Checked that it fails on a wrong expectation. Client B gets `404` on client A's real resources. Further checks:
  - every admin mutation writes an audit entry;
  - statistics match hand-computed numbers;
  - the export contains only the caller's data;
  - after anonymisation no original name, phone or e-mail remains in any text or JSON column.

  Lint, formatting, typecheck, i18n check and production build pass.

- Changed along the way:
  - Prisma unique, foreign-key and missing-row errors map to `409 ALREADY_EXISTS`, `409 IN_USE` and `404`.
  - A migration adds the ban columns to `user`.
  - The seed moved to `server/demo/seed.ts`, and `prisma/seed.ts` only runs it.
  - `apiHandler` got a `guard` hook for bearer secrets.
- Next: Stage 5 — client UI. Carry over:
  - README: no re-authentication for the data export, the retention rule for anonymised history, how the demo reset works and that it empties the audit log.
  - Stage 8 decides how the cron is scheduled (`POST` endpoint; Vercel Cron sends `GET`).
- Known issues:
  - Google sign-in and account linking still have no automated test with a mocked provider (from Stage 2).
  - The real demo reset was checked by hand against the test database; the integration test mocks it so that it does not wipe data other test files use in parallel.

## Stage 5 — Client UI

- Status: done; Playwright flows 2-5, 9, 12 and 14 were not written (by the user's decision, see Known issues). The axe and Lighthouse criteria pass.
- Done:
  - UI foundation (ADR-018): pages read data in Server Components through the services; every write is a fetch to `/api/v1` (`lib/api-client.ts`) followed by `router.refresh()`; slots are live data with TanStack Query; forms use react-hook-form with the shared Zod schemas and translated messages. Site shell with skip link, header, mobile menu, account navigation, theme toggle, 404 and error pages.
  - Landing page with prices and rules read from the clinic settings, opening hours, FAQ; privacy page.
  - Account area: dashboard (e-mail and profile alerts, next visits, pets); pets list, add/edit dialog, delete with a conflict message; pet page with upcoming visits, vaccinations and visit history; profile form, one-click data export and account deletion.
  - Visits: upcoming and history views (new `scope` filter on `GET /appointments/mine`), visit page with the online change deadline, cancel dialog with an optional reason, reschedule dialog.
  - Booking wizard `/book`: pet, service, time (optional doctor) and summary, confirmation screen. Week strip that marks days without free times, times grouped by part of day in clinic time, first free day chosen automatically. Unverified e-mail, incomplete profile, visit limit and missing pets are shown before the wizard; `SLOT_TAKEN` keeps every other choice.
- Verification:
  - Lint, formatting, typecheck, unit tests (190), i18n check, production build, integration tests (111) and Playwright (7: shell, guard, 404, mobile menu, Flow 1 register) pass.
  - axe (WCAG 2.1 A/AA) on 16 views — public pages, every account page, pet dialog and two wizard steps — in light and dark theme, desktop and 390 px mobile: 64 scans, no violations.
  - Lighthouse 12 on a production build (local): accessibility 100 on the landing page and `/book`, mobile and desktop; performance 90-93 mobile, 100 desktop; best practices 96-100; SEO 100.
  - Checked by hand with screenshots, with the browser in another time zone (`America/New_York`): every flow of the step, the reschedule and cancel round trip, booking by mouse and by keyboard only, the visit-limit screen.
- Changed along the way:
  - Demo sign-in returns the destination instead of redirecting from the Server Action (a redirect rendered a 404 without the locale rewrite).
  - The proxy now also runs for `next/link` prefetches: it rewrites paths to the locale, and skipping it (as the Next CSP guide suggests) made the prefetch of `/` a 404 in production.
  - Appointment transactions retry on a write conflict or deadlock (P2034); the concurrency test failed intermittently with a 500 instead of `SLOT_TAKEN`.
  - Shared form schemas moved to `lib/schemas/`; darker destructive colour for AA contrast; Zod runs without JIT in the browser (its eval probe was reported by the CSP); favicon; `next-env.d.ts` is no longer tracked.
  - The demo seed keeps each client at no more than 3 active visits so demo clients can book (the limit is 5); extra future visits are seeded as cancelled.
- Next: Stage 6 — reception UI. Carry over the README items from Stage 4 (data export without re-authentication, retention of anonymised history, demo reset).
- Known issues:
  - Plan flows 2 (add pet), 3 (book), 4 (see it in the account), 5 (cancel inside/outside the window), 9 (concurrent booking), 12 (booking limit) and 14 (data export) have no Playwright tests: the user decided on 2026-12-06 to stop adding e2e tests for now. The flows were checked by hand, and the rules behind them are covered by integration tests.
  - The "less than 24 h to the visit" state of the visit page was not seen on screen: the seed has no visit that close.
  - A local production run over plain HTTP logs `ERR_SSL_PROTOCOL_ERROR` for prefetches of protected pages: the CSP's `upgrade-insecure-requests` upgrades the login redirect to HTTPS. Not an issue behind HTTPS.

## Stage 6 — Reception UI

- Status: done; Playwright flows 6, 7 and 13 were not written (by the user's decision, see Known issues).
- Done:
  - Reception area: every page calls `requireStaffActor()` (no session → login, client → account, staff without 2FA → two-factor page); staff navigation in the header (no client-menu flash) and a Calendar / Clients sub-navigation. All areas use the same content width.
  - Calendar `/staff`: one day with a column per doctor or room, week strip, date field, "show cancelled", status colours, red stripe for urgent visits, hatched time off, "now" line; live data refetched every minute (ADR-018). Short visits render on one line. A side panel and `/staff/appointments/[id]` show the visit with status actions (completed, no-show), move (slot picker), cancel with a required reason and the staff note; client and pet link to their cards.
  - Drag and drop (`@dnd-kit/core`, mouse and long press on touch): the drop snaps to the slot grid, changes the time and the doctor or room column, and a confirm dialog shows the old and new time before the `PATCH`. No optimistic update; an error stays in the dialog and refetches the calendar. Keyboard users move visits with "Move" in the panel.
  - Clients: search by name, e-mail or phone (GET form, paginated, shareable URL); client card with contact details, consents, "account not activated" badge, pets and visits; pet view with edit, vaccinations and "add vaccination" (queues the due-date reminder).
  - Staff booking `/staff/clients/[id]/book` with the booking wizard (no minimum notice or visit limit). Urgent visit `/staff/clients/[id]/urgent`: any time; `409 CONFLICTS_PRESENT` lists the blocking visits with "move to the next free time", manual move and cancel, tracked from live calendar data; the visit is created only when nothing blocks it.
  - Intake form `/staff/clients/new`: two required confirmations (the read-back one is cleared when the e-mail changes, and the address is shown large to read aloud); a registered e-mail opens the existing client instead of a duplicate; the new client card shows the next steps (add a pet, book a visit).
- Verification:
  - Lint, formatting, typecheck, unit tests (195), i18n check, production build, integration tests (111) and Playwright (7) pass.
  - The user reviewed the screens herself; no screenshot scripts were used in this stage.
- Changed along the way:
  - The demo seed caps only the demo client at 3 active visits and moves her extra future visits to other clients instead of cancelling them.
  - `GET /staff/calendar` and the staff visit details return the fields the UI needs (visit type id, room and client names); the booking rules include the slot step and visit types their buffer.
  - The intake schema moved to `lib/schemas/client.ts`; new error reasons for past times, ineligible doctors and doctor time off.
- Next: Stage 7 — admin UI.
- Known issues:
  - Plan flows 6 (move by drag and drop), 7 (urgent visit with conflicts) and 13 (intake with a duplicate e-mail) have no Playwright tests, by the user's decision of 2026-12-06. The rules behind them are covered by integration tests.
  - Drag and drop has no keyboard mode; the panel's "Move" is the keyboard path.
  - No axe scan was run for the reception pages (tablet width, light and dark): the user decided on 2026-12-06 to skip it; verification was the standard checks and her own review of the screens.

## Stage 7 — Admin UI

- Status: done in a reduced scope chosen by the user on 2026-12-06: no statistics dashboard and no Playwright flow 8 (see Known issues).
- Done:
  - Admin area: `requireAdminActor()` on every page (reception goes to the calendar, clients to their account, 2FA rules as for staff); section navigation, a start page with section tiles, and an admin link in the header. Reads go through the `server/admin` services, writes through `/api/v1/admin/*` (ADR-018, ADR-019).
  - Doctors, rooms and visit types: tables with add/edit dialogs and delete confirmation; a row with visits answers `IN_USE` with a hint to deactivate it instead. Visit type prices are typed in złoty; the code is fixed after creation because it keys the translated name. Field limits live in `lib/schemas/admin.ts`, shared by the services and the forms.
  - Schedule: weekly working hours per doctor (several intervals a day, overlap message); doctors' time off and room blocks typed in clinic time, whole days by default, current and upcoming by default with a "show past" toggle. After saving, the dialog lists the confirmed visits the range overlaps, with links to move them.
  - Settings: clinic name and booking rules (slot step, cancellation window, horizon, minimum notice, visit limit). The time zone field was removed at the user's request; it stays fixed at deployment.
  - Users: search, role and ban filters, pagination; role change, ban with a reason and an optional last day, unban. No actions on one's own account, demo accounts or anonymised ones. A sign-in older than 15 minutes shows a link to sign in again.
  - Audit log viewer: newest first, Polish action names, collapsible details ("field: before → after"), filters by action group and clinic dates; clicking a person or a record narrows the list.
- Verification:
  - Lint, formatting, typecheck, i18n check, unit tests (197), integration tests (112) and production build pass.
  - The auto mode classifier blocked `pnpm test:int` (it resets `vet_slot_test`), so the integration suite ran against the already migrated test database without a reset. The Playwright suite was not run in this stage (its setup resets `vet_slot_e2e`).
  - The user reviewed the screens herself; no screenshot scripts or new e2e tests.
- Changed along the way:
  - Demo limits narrowed (ADR-019): demo admins may change settings, deactivate or delete configuration and ban other accounts; role changes and two-factor resets stay blocked, and demo accounts stay immutable.
  - `ConfirmDialog` accepts an error with a link; `DeleteButton`, `FormDialog`, `AdminTable`, `Pagination` and other admin building blocks live in `components/admin`.
  - Server Components must not import plain functions or values from `"use client"` modules (a runtime error the build does not catch); the admin section list and the weekday helper moved to plain modules.
- Next: Stage 8 — notifications. Carry over the README items from Stage 4.
- Known issues:
  - Not built by the user's decision: the statistics dashboard (FR-D5; `GET /admin/stats` and its unit tests exist) and Playwright flow 8 (admin creates a visit type and it appears in booking). The AC "stats match seeded data" is therefore deferred.
  - No UI for resetting another staff member's two-factor (the endpoint exists) or for specialization CRUD; specializations are chosen from the seeded list.
  - A visit type added in the admin shows its code until a name is added to `messages/*.json` (names are i18n keys by design).
  - "Changing working hours affects availability immediately" holds because availability is computed per request; it was not covered by a new automated test.

## Stage 8 — Notifications

- Status: done.
- Done:
  - One e-mail layout (`server/email/layout.ts`): HTML with inline styles and a plain-text twin, every value escaped, texts from `emails.*`. Visit e-mails (confirmation, day-before reminder, reschedule, cancellation) and the vaccination reminder carry only the clinic name, date and time (plan 7.7) and link to the visit list or to booking. A staff-created client whose e-mail is not verified gets an "activate your account" note with the forgot-password link instead of the account link (FR-N1). Password reset and e-mail verification use the same layout.
  - Delivery (ADR-020): endpoints that queue an immediate e-mail send due outbox rows with Next.js `after()` once the response is out; the cron endpoint remains the guarantee and retries up to 3 times. `.github/workflows/reminders-cron.yml` calls it every 15 minutes in production (needs `APP_URL` and `CRON_SECRET`; skipped without `APP_URL`). The endpoint also accepts `GET` for Vercel Cron on a paid plan. `pnpm cron:dev` calls it every minute locally; `pnpm db:studio` shows the queue.
  - README section "E-mail notifications"; ADR-020 records D-2 (scheduler chosen by the user: GitHub Actions; e-mail provider chosen at deployment, the code is SMTP-only).
- Verification:
  - Lint, formatting, typecheck, i18n check, unit tests (199) and integration tests (112) pass; production build passes.
  - Idempotency ("cron twice sends once", overlapping runs) is covered by the existing integration tests in `tests/integration/reminders.test.ts`. Reminder times across DST: the spring change is covered by unit tests; the user decided an autumn case is not needed.
  - The e-mails in Mailpit and the immediate delivery after booking were left for the user to check by hand (no screenshot scripts). The `after()` path is off in tests, so no automated test exercises it.
  - As in Stage 7, integration tests ran against the migrated test database without a reset (the classifier blocks the reset), and Playwright was not run.
- Next: Stage 9 — hardening and quality. Carry over the README items from Stage 4.
- Known issues:
  - The e-mail provider for production is not chosen yet (stage 10).
  - GitHub may start scheduled runs late and disables them after 60 days without repository activity; the README says so.
  - E-mails are rendered in the default locale (`NEXT_PUBLIC_DEFAULT_LOCALE`); there is no per-user language yet.

## Stage 9 — Hardening and quality

- Status: done; the manual accessibility pass was skipped by the user's decision (see NFR-4). CI on GitHub is green (quality, integration and e2e jobs), confirmed by the user on 2026-12-06.
- Done:
  - Security and dependencies: the high `effect` advisory is fixed with a pnpm override; CI runs `pnpm audit --audit-level=high`; Dependabot updates npm weekly and GitHub Actions monthly. `docs/security.md` maps plan section 12 to the code, with one accepted exception (the staff client search keeps `?q=` in the URL). `docs/privacy.md` lists the personal data, consents, rights and retention.
  - Errors and logs (ADR-021): `x-request-id` on every API response and in server error logs; an unreachable or timed-out database answers `503 UNAVAILABLE` with `Retry-After` and a friendly message; driver timeouts (10 s connect, 30 s query); a log serializer that keeps only codes for Prisma errors, whose messages quote query values, also for Better Auth's internal logs; `app/global-error.tsx` for errors in the root layout.
  - Performance (NFR-7): `pnpm perf:check` and `docs/performance.md`.
  - CI: the Prisma client is generated on install (`postinstall`). It is not committed, so a fresh checkout type-checked against missing types and failed with implicit `any` errors. Playwright keeps traces and now also screenshots of failed tests; CI uploads them as an artifact. The e2e job timed out on its first CI run: Playwright starts the web server before `globalSetup` creates `vet_slot_e2e`, and the readiness check hit the home page, which reads the database and answered 500. It now checks `/icon.svg`. Locally the database was left over from earlier runs, so it never showed.
- Verification:
  - Lint, formatting, typecheck, i18n check, unit tests (216), integration tests (112) and production build pass locally; the quality job was also re-run in a clean checkout as CI does it.
  - As in stages 7-8, integration tests ran against the migrated test database without a reset, and the Playwright suite was not run (its setup resets `vet_slot_e2e`, which the classifier blocks).
- NFR checklist:
  - [x] NFR-1 Integrity: exclusion constraints on doctor, room and pet overlap, transactions with retry on write conflicts; `tests/integration/concurrency.test.ts` books the same slot in parallel.
  - [x] NFR-2 Time: UTC in the database, `Europe/Warsaw` in the UI and e-mails (Luxon); unit tests cover the spring and autumn changes for slots, calendar layout and schedule ranges. Reminder times are tested for the spring change only, by the user's decision (Stage 8).
  - [x] NFR-3 Security: `docs/security.md` (section 12 mapped to the code, CSP and headers, audit in CI, Dependabot).
  - [~] NFR-4 Accessibility: justified, not fully ticked. Stage 5: axe (WCAG 2.1 A/AA) on 16 client and public views, light and dark, desktop and mobile, 64 scans with no violations; Lighthouse accessibility 100; booking by keyboard only checked by hand. The manual keyboard and screen-reader pass of this stage was skipped by the user's decision (2026-12-06), and the reception and admin areas had no axe scan (Stage 6-7 decisions). Known gap: calendar drag and drop has no keyboard mode; "Move" in the visit panel is the keyboard path.
  - [x] NFR-5 Responsive: mobile-first layouts (axe and Lighthouse at 390 px in Stage 5); the reception calendar was reviewed by the user at tablet width.
  - [x] NFR-6 UX: loading skeletons, empty states, and error states with retry in every area (public, account, reception, admin); database cold starts and outages give a friendly 503 message instead of a hang (ADR-021).
  - [x] NFR-7 Performance: availability for one day about 12 ms median on seeded data (target < 300 ms), constant query count (no N+1), existing indexes used (`docs/performance.md`). Known limit there: the overlap queries scan earlier history.
  - [x] NFR-8 Observability: JSON logs (pino) with request id, personal data removed (redaction and the error serializer), error boundaries per area, 404 pages and `global-error`.
  - [x] NFR-9 i18n: texts in `messages/*.json`; `pnpm i18n:check` keeps the locales in sync and checks key references; dates, numbers and prices use next-intl formatters. There is no lint rule against literal strings, so this relies on review.
  - [x] NFR-10 Quality: ESLint, Prettier, TypeScript strict, conventional commits; CI runs lint, format, typecheck, unit, integration with coverage, i18n, audit, build and Playwright; all jobs green on GitHub.
  - [x] NFR-11 Documentation: ERD (`docs/erd.md`), ADRs (`docs/decisions.md`), OpenAPI (`/api/docs`), security and privacy notes; the full README with architecture, screenshots and known limits followed in Stage 10.
  - [x] NFR-12 Theming: light and dark theme, system preference by default, toggle in the header.
- Next: Stage 10 — deployment and documentation (Neon, Vercel, e-mail provider, cron secrets, README). Carry over the README items from Stage 4.
- Known issues:
  - `query_timeout` stops waiting for a slow query but does not cancel it in the database (ADR-021).

## Stage 10 — Deployment and documentation

- Status: done, without the demo video script and the fresh-clone check (left out by the user on 2026-12-06, see Known issues).
- Done:
  - Deployment (ADR-020, `docs/deployment.md`): Vercel Hobby in `fra1`, Neon PostgreSQL from the Vercel Marketplace (Frankfurt), Brevo SMTP for e-mail. Choices made by the user: Neon through the Marketplace instead of a separate account (`prisma.config.ts` falls back to the integration's `DATABASE_URL_UNPOOLED`), migrations in the production build only (`vercel-build`, `vercel.json`), a manual "Demo reset" workflow (also used for the first seed), no Google sign-in on the demo for now. Production variables are set for the Production environment only.
  - Public instance: <https://vet-slot-demo.vercel.app>, demo mode on, seeded; the reminder cron runs every 15 minutes from GitHub Actions.
  - E-mails to reserved domains (`.local`, `.test`, `example.com`, …) are skipped in production, so the demo accounts do not bounce or use the provider's quota.
  - README rewritten: problem, features, screenshots (`docs/screenshots/`, taken from production), architecture diagram, how double booking is prevented, auth and security (including staff-created accounts), anonymisation instead of deletion, i18n, local setup, tests and CI, deployment, known limits, what's next, how AI tools were used, CI badge.
- Verification:
  - The user deployed by following `docs/deployment.md` and checked the site: demo sign-in, signing out on the main domain. The full smoke-test checklist of `docs/deployment.md` is hers to run; its result is not recorded here.
  - Locally: lint, formatting, typecheck, unit tests (227), integration tests (112) and the production build pass. CI was green after Stage 9; the Stage 10 pushes are checked by the user.
- Fixed along the way:
  - `pnpm install` failed on a clone without `.env`: `prisma generate` (postinstall) required `DIRECT_URL`. The URL is now needed only by migrate and seed.
  - Vercel's pnpm 11 detection: `packages: ["."]` in `pnpm-workspace.yaml`, `ENABLE_EXPERIMENTAL_COREPACK=1`.
  - Signing out on a deployment's own URL answered `403 Invalid origin`: the demo must be opened on the main domain (documented).
  - The demo sign-in buttons did not fit the login card; they are stacked.
  - The booking wizard picked a random later day instead of the first free one when the days loaded out of order (`firstFreeDayAfter`, unit-tested).
  - Pages shifted sideways between short and scrolling pages (`scrollbar-gutter: stable`); the day strip on phones shows only the number of free times.
- Known issues:
  - Not done by the user's decision: `docs/demo-script.md` (plan task) and the AC "a fresh clone can run the app with the documented commands only". The install step itself was checked in a clean worktree (it was the step that failed); migrate, seed and dev were not re-run from scratch.
  - Brevo without an own domain may replace the sender address; mails can land in spam.
  - Free-tier limits: Neon scales to zero (first request after a pause is slower), Brevo sends at most 300 e-mails a day, GitHub may delay or disable scheduled runs.

## Project definition of done (plan section 17)

- [~] Functional requirements implemented or explicitly deferred:
  - Implemented: FR-A1–A8, FR-C1–C9, FR-R2–R7, FR-D1–D4, D6, FR-N1–N3, FR-P1–P2.
  - FR-A2 Google sign-in: implemented, but not configured on the demo instance (user's decision). It has no automated test with a mocked provider (Stage 2 known issue) and was not verified with real credentials.
  - FR-R1 calendar: built as a day view with a week strip and columns per doctor or room (Stage 6 decision), not a full week grid.
  - FR-D5 statistics dashboard: deferred by the user (Stage 7); `GET /admin/stats` and its unit tests exist.
  - FR-A4 "log out of all devices": missing until this review, then added (ADR-022). Its review also closed a demo gap: Better Auth endpoints that change sessions, passwords or two-factor are refused for the shared demo accounts.
- [~] Acceptance criteria of stages 0-10: satisfied, except where the user decided otherwise and the stage section says so (Playwright flows of stages 5-7, the statistics AC of stage 7, the manual accessibility pass of stage 9, the demo script and fresh-clone check of stage 10).
- [x] Concurrency, authorization and DST tests pass in CI.
- [x] No hard-coded UI strings; `pnpm i18n:check` passes.
- [x] Deployed demo with seeded data; README and docs complete.
