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
