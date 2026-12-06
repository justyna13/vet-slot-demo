# Architecture decisions

## ADR-001: Use pnpm and the repository root as the application root

- Status: accepted.
- The project uses pnpm with exact dependency versions and a committed lockfile.
- The Next.js App Router lives at the repository root rather than under `src/`.
- This keeps the implementation aligned with the documented repository structure.

## ADR-002: Use Next.js 16 proxy and next-intl locale routing

- Status: accepted.
- Locale routing is centralized in `i18n/routing.ts`.
- Polish is the default locale and uses `localePrefix: 'as-needed'`.
- The Next.js 16 `proxy.ts` convention handles locale routing only.
- An internal locale rewrite is allowed through the proxy once it carries a recognized `x-next-intl-locale` header.
- This prevents the default-locale rewrite from being canonicalized back to the same URL.

## ADR-003: Defer domain database schema to Stage 1

- Status: accepted.
- Stage 0 starts PostgreSQL and Mailpit through Docker Compose.
- Prisma models, migrations, and seed behavior are introduced in Stage 1.
- Database migration, seed, and reset scripts are added with the Prisma setup.

## ADR-004: Activate staff-created client accounts through password reset

- Status: accepted.
- The installed Better Auth 1.7.29 implementation creates a `credential` account when a valid password-reset token is used for a user who does not yet have one. This supports activation without a separate invitation flow, so no fallback "set password" flow is needed.
- Better Auth does not mark the e-mail as verified on reset. `emailAndPassword.onPasswordReset` sets `emailVerified = true`, because receiving the reset link proves ownership of the mailbox. Covered by `tests/integration/auth.test.ts`.
- Until activation such a user has no password and no linked account, so sign-in returns 401 (tested).
- Google linking (checked in the installed source, `oauth2/link-account`): a provider listed in `trustedProviders` is linked even when it does NOT report a verified e-mail, so `google` is not listed. Linking then happens only for a Google-verified e-mail, and Better Auth sets `emailVerified = true` on the local user.
- By default Better Auth also refuses to link to a local user whose e-mail is unverified (`requireLocalEmailVerified`), which would block activation by Google. It is set to `false`. Safeguard against pre-account takeover: when a social account is linked to an unverified user, `claimUnverifiedAccount` deletes any existing password and sessions and writes an audit entry.
- Not verified end-to-end: the Google flow is to be checked manually with real credentials.

## ADR-005: Staff two-factor is tracked per session

- Status: accepted.
- Better Auth 1.7.29 asks for the second factor only on password sign-in (`/sign-in/email`), not on Google sign-in, and `user.twoFactorEnabled` says nothing about the current session.
- `session.two_factor_verified` is set by a `session.create.before` hook only for sessions created by `/two-factor/verify-*`. `requireStaff()` requires `twoFactorEnabled` AND a verified session, so staff must sign in with password + TOTP; a Google session of a staff member is denied staff access (`403 TWO_FACTOR_REQUIRED`).
- Staff session limits (8 h absolute, 30 min idle) are enforced in `server/auth/session.ts`. Better Auth's sliding refresh is disabled in server-side `getSession` so the idle check reads the stored `updated_at`; staff sessions are touched every 5 minutes of activity.
- Role changes need a sign-in younger than 15 minutes (`REAUTHENTICATION_REQUIRED`) and revoke the target user's sessions.

## ADR-006: One persistent rate-limit table for Better Auth and the app

- Status: accepted.
- `rate_limits` follows Better Auth's database storage shape (`id`, unique `key`, `count`, `last_request` in ms). The Stage 1 shape (`key` as primary key, `window_start`) was replaced in the authentication migration because the adapter always writes an `id`.
- App limits (`server/http/rate-limit.ts`) use keys prefixed with `app:` and one atomic `INSERT ... ON CONFLICT` per request (fixed window). Better Auth's limiter is enabled in every environment except `development`.
- Server-side `auth.api.*` calls bypass Better Auth's HTTP limiter; app endpoints must declare `rateLimit` in `apiHandler`.

## ADR-007: Demo mode sign-in

- Status: accepted.
- With `DEMO_MODE=true` the seed gives the demo admin, reception and first client a password derived as HMAC-SHA256(`BETTER_AUTH_SECRET`, user id). The password never leaves the server: the login page posts the role to a Server Action that signs in with it.
- Demo staff bypass two-factor only while `DEMO_MODE=true`; their roles and two-factor cannot be changed through the admin endpoints in demo mode.
- Re-seed after changing `BETTER_AUTH_SECRET`, otherwise demo sign-in fails.

## ADR-008: CSP with nonces from the proxy

- Status: accepted.
- `proxy.ts` sets a per-request nonce and a strict `script-src 'nonce-…' 'strict-dynamic'` policy; all pages are rendered dynamically. `style-src` allows inline styles because React and next-themes write `style` attributes (no script execution risk).
- Static headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, HSTS in production) are set in `next.config.ts`.

## ADR-009: Time handling and interval arithmetic

- Status: accepted.
- Luxon (pinned) handles time zones. The clinic time zone is always passed in from `clinic_settings.timezone`; it is never hardcoded. Helpers live in `server/time/clinic-time.ts` and do not import Prisma or Next.js, so availability and reminders share them.
- Instants are epoch milliseconds in UTC, calendar dates are clinic-local `YYYY-MM-DD` strings (strictly validated), and times of day are minutes after local midnight. Day arithmetic uses calendar days, never multiples of 24 h.
- Intervals (`server/availability/intervals.ts`) are half-open `[start, end)`, like PostgreSQL `tstzrange`, so adjacent visits do not overlap. Normalized lists merge touching intervals: working hours 08:00-12:00 + 12:00-16:00 allow a visit across 12:00.
- DST policy: a non-existent local time (spring-forward gap) resolves to the first instant after the gap (02:30 -> 03:00); an ambiguous local time (fall-back) resolves to its earlier occurrence. Luxon's own default for ambiguous times is the later occurrence, so the conversion is implemented explicitly and covered by tests.
- Prisma `@db.Time` values are Dates on 1970-01-01 UTC and are read with UTC getters, so the server's time zone does not matter (the unit suite passes with `TZ=UTC` and `TZ=America/New_York`).
- Coverage is measured on domain directories only, with an 85% line threshold (see ADR-010).

## ADR-010: Availability rules

- Status: accepted.
- The algorithm is split into a pure part (`server/availability/compute.ts`, unit-tested) and a loader (`load.ts`, which accepts a transaction client so booking can re-check inside its transaction). `checkSlot` validates one requested start for one doctor and returns the free rooms; booking (step 3) uses it.
- Slot grid: every `slot_step_min` from clinic-local midnight of the date (so :00/:15/:30/:45 local; on DST days the grid has 92 or 100 steps). A requested start off the grid is rejected (`OFF_GRID`).
- Occupancy: the doctor and the room are blocked for `[start, start + duration + buffer)`; the pet only for `[start, start + duration)`, matching the exclusion constraints. Room blocks and doctor time off are subtracted; `cancelled` and `no_show` visits do not block.
- Window (plan 7.2 step 6): min notice (`start >= now + min_notice_min`) applies to clients only; staff may book any start that is not in the past. The horizon (local date not later than `today + booking_horizon_days`) applies to everyone.
- Rooms are tried in a deterministic order (name, then id). Doctors in a slot are listed by display name.
- Clients may pass only their own pet and their own appointment as `excludeAppointmentId`; otherwise `404 NOT_FOUND`. An impossible date returns `400 VALIDATION_ERROR`, an unknown or inactive visit type `404 NOT_FOUND`, a doctor without the required specialization an empty list.
- The golden integration test uses a fixed future date with fixture bookings and an injected `now`, because the seed's appointments are relative to the current date.
- Coverage: `pnpm test:coverage` runs unit and integration tests together (it prepares the test database like `pnpm test:int`), so services that need the database count toward the 85% threshold. CI runs it in the integration job.

## ADR-011: Appointment services (booking, changes, urgent visits)

- Status: accepted.
- Services live in `server/appointments/` and take a plain `Actor` (`userId`, `role`, `clientId` for clients) instead of a request or session. Inputs are validated with the Zod schemas in `schemas.ts`, which the API (stage 4) reuses.
- Room fallback (7.3 step 3) uses one interactive Prisma transaction with `SAVEPOINT room_attempt` per room: a room conflict rolls back to the savepoint and tries the next room, a doctor conflict is `409 SLOT_TAKEN`, a pet conflict `409 PET_BUSY`. `exclusionConstraintOf` reads the constraint name from the driver error; `mapPostgresError` now maps the pet constraint to `PET_BUSY`.
- The active-visit limit is protected by `pg_advisory_xact_lock(hashtext('booking-limit:<clientId>'))` inside the booking transaction, so parallel bookings of one client cannot exceed it (tested).
- Self-service preconditions return `403 FORBIDDEN` with `details.reason` `EMAIL_NOT_VERIFIED` or `PROFILE_INCOMPLETE` (first name, last name and phone filled). An off-grid start or a start outside the client's window returns `400 VALIDATION_ERROR` with `details.reason`.
- D-1: reschedule updates the row in place (times, doctor, room, `version`), preferring the current room, and writes a `rescheduled` event with before/after snapshots.
- Optimistic locking: `version` is optional for cancel and reschedule (the version read inside the transaction is then used) and required for staff status changes. A mismatch is `409 VERSION_CONFLICT`.
- Reminders: `reminders` is unique per (kind, appointment), so "skip pending and enqueue new ones" is implemented as skipping pending rows and re-arming (upserting) the row of the kind to pending with a new `send_at`. The day-before reminder is 18:00 clinic time on the previous local day and is skipped when already in the past. Completing or marking a no-show skips pending reminders.
- Urgent visits (7.6) ignore the slot grid, working hours, min notice and horizon, but not doctor time off, room blocks, the pet's other visits or the database constraints. `409 CONFLICTS_PRESENT` lists the blocking visits (`kind: doctor` always, `kind: room` when no suitable room is free) with their `version`, so reception can reschedule them. Urgent visits cannot start before today's local midnight.
- Transactions use `maxWait` 15 s and `timeout` 30 s so that parallel bookings queue for a connection rather than fail.

## ADR-012: Staff-created clients and pets

- Status: accepted.
- `createClientByStaff` (`server/clients/`) writes the user (role `client`, `emailVerified = false`, no `account` row, so no password), the `client_profiles` row (`created_by_staff_id`, `consent_recorded_by_id`, `privacy_accepted_at`) and the audit entry `client.created_by_staff` in one plain Prisma transaction. It does not use Better Auth's admin plugin, so Better Auth's user-create hooks do not run; the service sets the role and creates the profile itself.
- E-mails are trimmed and lowercased before the duplicate check and the insert, like Better Auth does on sign-up and lookup, so the reset-password activation finds the account.
- An existing e-mail returns `409 EMAIL_ALREADY_REGISTERED` with `details.clientId` only when the existing account is a client. A race between two receptionists is decided by the unique index (`P2002`) and mapped to the same error.
- Both checkboxes are required as literal `true` (`privacyConsent`, `emailReadBack`).
- `createPet` (`server/pets/`) is shared by staff (any active client) and clients (own profile only; other profiles are `404`). Anonymised clients are `404`. A birth date in the future is `400`. Every pet creation writes `pet.created` to the audit log.
- The `Actor` type moved to `server/auth/actor.ts`, so services outside `appointments/` use it without importing booking code.
- The per-staff rate limit on account creation (7.9 step 6) belongs to the API route in stage 4 (`apiHandler` `rateLimit`).

## ADR-013: Reminder sender

- Status: accepted.
- `sendDueReminders` (`server/reminders/send.ts`) is the cron-callable sender; the bearer-protected endpoint is added in stage 4. Each due reminder is handled in its own short transaction holding a `FOR UPDATE SKIP LOCKED` row lock during the send, so overlapping runs never pick the same row and a sent row is never picked again (tested with four parallel runs). Delivery is at-least-once: a crash between the SMTP call and the commit resends that one reminder.
- Each send is limited to `sendTimeoutMs` (default 20 s, below the 60 s transaction timeout), so a hung SMTP server counts as a failed attempt instead of keeping the row first in the queue.
- A failure increments `attempts`, stores `last_error` and retries after `attempts x 5 min`; the third failure marks the row `failed`.
- Reminders that are no longer relevant are marked `skipped` instead of sent: visit no longer `confirmed` or already started (confirmation, day-before, reschedule), visit not cancelled (cancellation), no due date (vaccination), empty address (anonymised).
- E-mail content is limited to the clinic name, date and time (7.7). The texts live in `messages/*.json` under `emails.reminders`; HTML templates and the activation hint for staff-created accounts come in stage 8.
- `enqueueVaccinationReminder` queues `vaccination_due` at 09:00 clinic time seven calendar days before `next_due_on`; the vaccination service (stage 4) calls it. The seed now uses the same functions for its reminder times.

## ADR-014: API endpoint definitions and OpenAPI

- Status: accepted.
- Every `/api/v1` endpoint is one `endpoint({...})` definition in `server/api/endpoints/*` (method, path, summary, auth, roles, Zod params/query/body, response schema, extra error codes, rate limit, handler). It builds the Route Handler through `apiHandler`, and `server/api/registry.ts` lists all of them. Route files only re-export `handle`.
- The OpenAPI 3.1 document is generated from the registry with `z.toJSONSchema` and served as JSON at `GET /api/docs`. Error responses per endpoint combine the codes implied by its setup (validation, authentication, roles, two-factor, rate limit) with its own list. A test fails when a route file and the registry differ, so no endpoint can be undocumented.
- Role-aware DTOs: `apiHandler` parses every result with the endpoint's response schema, which strips fields not in it (e.g. `staffNote` for clients). A result that does not match its schema is a `500`, never a `400`.
- Handlers get an `Actor` resolved from the session (`server/auth/resolve-actor.ts`); a client without an active profile is `403`. Public endpoints never resolve it.
- Integration tests call handlers through `tests/integration/api-client.ts` with real Better Auth sessions (staff enroll TOTP, so their sessions are two-factor verified).
- Route files under `app/api/v1` are generated from the registry by `pnpm api:routes` and must not be edited by hand.
- Request bodies are parsed twice: by the endpoint (validation, typed input) and again by the service (which is also called directly). Schemas are therefore idempotent: instants accept an ISO string or a Date, optional texts accept null.
- Client endpoints: a client reaches only their own profile, pets and visits; anything else is `404`, not `403`, so ids of other clients' data are not confirmed. Deleting a pet is a soft delete and is refused with `409 CONFLICTS_PRESENT` while it has upcoming confirmed visits. Staff reads of pets are audited (`pet.read`).
- Staff endpoints: `PATCH /staff/appointments/{id}` changes exactly one kind of thing per request (status, staff note, or time/doctor/room) and always needs `version`; staff may pick a specific free room (`roomId`), clients may not. `POST /staff/clients` is limited to 30 accounts per staff member per hour (7.9 step 6). Client card reads are audited (`client.read`). The calendar returns at most 31 days and includes doctor time off or room blocks per group.

## ADR-015: Admin configuration API

- Status: accepted.
- Plan section 3 gives reception read access to doctors, rooms, visit types and schedules. The `GET /admin/doctors|rooms|visit-types|specializations|working-hours|time-off|room-blocks` endpoints therefore allow both staff roles; every write and `/admin/settings` are admin-only. All of them require a two-factor session.
- Every admin mutation writes its audit entry in the same transaction (`server/admin/shared.ts` `auditedWrite`). Updates record `{ changes: { field: { from, to } } }`.
- Doctors, rooms and visit types that visits point to are never deleted: `DELETE` answers `409 IN_USE` and the admin sets `active: false` instead. A specialization required by a visit type cannot be deleted; doctors lose a deleted specialization.
- Working intervals of one doctor and weekday must not overlap (`409 CONFLICTS_PRESENT` with the clashing intervals); touching intervals are allowed and merge. Times are clinic-local `HH:MM`.
- Time off and room blocks do not move booked visits. Their create and update responses list the confirmed visits they overlap (`affectedAppointments`), so staff can reschedule them from the calendar.
- The clinic time zone is read-only through the API: working hours are wall-clock times in it, so changing it would shift every schedule. The slot step must divide an hour.
- Database errors that Prisma reports by code are mapped centrally: unique violation (`P2002`) to `409 ALREADY_EXISTS`, foreign-key violation (`P2003`) to `409 IN_USE`, missing row (`P2025`) to `404`. Services still check references first and answer `404` for an unknown id.
- Account bans use our own columns `banned`, `ban_reason` and `ban_expires`, named as in the Better Auth admin plugin, which stays disabled (plan 9.1). A ban deletes the user's sessions in the same transaction as the audit entry. A session hook refuses new sessions on every path (password, Google, two-factor verification) with `403 BANNED_USER`, and an expired ban is lifted at the next sign-in. Banning and unbanning (`POST`/`DELETE /admin/users/{id}/ban`) need a sign-in younger than 15 minutes, like a role change. An admin cannot ban themselves or a demo account. Booked visits of a banned client stay.
- `GET /admin/stats` takes clinic-local dates (inclusive, at most 366 days). `cancellationRate` is cancelled / all visits. `noShowRate` is no-shows / (completed + no-shows), so upcoming visits do not lower it. Occupancy is booked / available minutes, where available time is an active doctor's working hours minus time off, and booked time is the part of confirmed, completed and no-show visits inside it. The computation is pure (`server/admin/stats-compute.ts`) and unit-tested with hand-computed numbers.
- `GET /admin/audit-log` is paginated, newest first, and filters by exact action or a prefix ending in a dot (`user.`), entity, entity id, actor and time range. It shows IP and user agent, because only admins see it.
- Inactive visit types, doctors and rooms are not bookable, and that includes moving an existing visit. Rescheduling a visit whose visit type was deactivated returns `404`. If its doctor was deactivated, the visit can only move to another active doctor. Visits already booked keep their data and can still be cancelled or have their status changed.

## ADR-016: Internal endpoints, demo limits and the authorization matrix

- Status: accepted.
- Internal endpoints use `auth: "secret"`: no session, the caller sends `Authorization: Bearer <secret>` taken from an environment variable (`CRON_SECRET` for `POST /internal/cron/reminders`, `DEMO_RESET_SECRET` for `POST /internal/demo/reset`). Both values are SHA-256 hashed and compared with `timingSafeEqual`, so the comparison takes constant time whatever the lengths. An unset secret rejects every call. The check runs before the session, rate limit and validation.
- The cron endpoint is a `POST` as in the plan. Scheduling it (Vercel Cron sends `GET` requests) is decided in stage 8.
- `POST /internal/demo/reset` answers `404` unless `DEMO_MODE=true`. It truncates every table except `_prisma_migrations` and runs the seed again; the seed moved to `server/demo/seed.ts` so both `pnpm db:seed` and the reset use it. The audit log is emptied too: its append-only trigger covers UPDATE and DELETE, not TRUNCATE, and in a demo all rows are sample data. Truncate and seed are separate transactions; a failed seed is logged and leaves the database empty until the next reset. Checked by hand against the test database (visitor data removed, 5 seed users, migrations kept, demo passwords created); the integration test mocks the reset because it would wipe data that parallel test files use.
- Demo staff (plan 9.5; narrowed by ADR-019): in demo mode the seeded demo accounts cannot delete or deactivate doctors, rooms, visit types, specializations, working hours, time off or room blocks, change clinic settings, ban and unban accounts, change roles or reset two-factor (`403 FORBIDDEN`, `details.reason = DEMO_RESTRICTED`). Role changes matter most: otherwise a visitor could make their own account an admin through the demo admin and escape every limit. Separately, no admin can change the role or two-factor of a demo account. Creating and editing stays possible so visitors can try the admin panel; the reset endpoint removes what they add.
- `tests/integration/authorization-matrix.test.ts` holds a hand-written table of the expected result for every endpoint and role (anonymous, client A, client B, reception, admin), independent of the endpoint definitions, and fails when an endpoint is missing from it. Client B is tested against client A's real pet and visits and must get `404`.

## ADR-017: Data export and account anonymisation

- Status: accepted.
- `GET /me/data-export` takes the client from the session only (an id in the request is ignored). It returns the profile with e-mail and consents, all pets (soft-deleted ones included, with `deletedAt`) with their vaccinations, and all visits, as a JSON attachment (`Content-Disposition`, `Cache-Control: no-store`). Staff notes are not included, as for every client read of visits. No re-authentication (plan 7.8); instead 5 exports per user per hour and an audit entry `client.data_exported`.
- `DELETE /me` anonymises in one transaction:
  - Profile: names become `Deleted` / `Client`; phone and marketing consent are cleared; `anonymized_at` is set.
  - User: name `Deleted user`, e-mail `deleted+<id>@invalid`, no avatar, banned. Sessions, linked accounts, two-factor and Better Auth verification tokens are deleted.
  - Reminders: every reminder of the client's visits and vaccinations gets an empty address, sent ones included; pending ones are skipped.
  - Upcoming confirmed visits are cancelled (reason `Account deleted`, with an event; no e-mail can be sent), because nobody can attend them and they would block slots.
  - Past visits, pets and vaccinations stay linked to the anonymised profile as clinical history (retention rule to be described in the README, without specific periods).
  - The audit entry is `client.anonymized`.
- The audit log is append-only and keeps actor ids, IP addresses and user agents of the deleted account. These are security records, not the name, phone or e-mail that plan 7.8 requires to be removed, and no audit entry stores those three. The integration test checks this by searching every text and JSON column of the database for the original values, so a future change that copies them somewhere fails the test.
- Free text written by the client or staff (visit reason, staff note, cancellation reason) is clinical history and is not rewritten.

## ADR-018: Client UI data flow and the e2e environment

- Status: accepted.
- Reads for display go through Server Components that call `server/` services directly, not `/api/v1`: the Data Access Layer of plan 9.2. `lib/page-auth.ts` turns the session into an actor: `requireClientActor(next)` redirects to the login page without a session, sends staff to their area and treats a missing or anonymised profile as signed out. Layouts only read `getCurrentUser()` for the header, because they do not re-render on client navigation; every page calls a `require*` helper itself. Data passed on to Client Components is parsed with the endpoint's response schema first, so no extra database fields reach the browser.
- Every write goes from a Client Component to `/api/v1` through `lib/api-client.ts`, then `router.refresh()` or a TanStack Query invalidation. This keeps one write path with one place for auth, rate limits, CSRF checks and error codes, and the endpoints are already tested and documented in OpenAPI. Next.js's default for writes would be Server Actions; they are not used for new code because they would be a second set of adapters. Live data (the slot grid in `/book` and the reception calendar, which several receptionists change at once and which refetches every minute) uses TanStack Query against `/api/v1`.
- Forms use react-hook-form with the shared Zod schemas (`useZodForm`). Zod issues map to `validation.*`, API errors to `errors.<reason>` (from `details.reason`, e.g. `EMAIL_NOT_VERIFIED`) or `errors.<CODE>`. The codes live in `lib/api-errors.ts` as runtime values; a unit test checks that both locales have a message for each, because `i18n:check` cannot see keys built at runtime.
- The existing demo sign-in Server Action no longer redirects. A redirect from an action renders the target in-process without the proxy's locale rewrite, so `/account` ended on a 404. It returns the destination and the client navigates. `i18n/request.ts` falls back to the proxy's locale header where Next.js does not provide root params (inside Server Actions).
- Playwright starts its own dev server on port 3100 with `DEMO_MODE=true`, `BETTER_AUTH_URL=http://localhost:3100` (the API trusts only that origin for writes) and its own database `<db>_e2e`, reset and seeded by `tests/e2e/global-setup.ts` on every run. It never reuses a running `pnpm dev` or touches development data. `next dev` locks its build folder, so the e2e server builds into `.next/e2e` (`NEXT_DIST_DIR`). Next.js rewrites `next-env.d.ts` for each build folder; as its docs advise, the file is no longer tracked and `pnpm typecheck` regenerates it with `next typegen`.
- Every e2e test fails on uncaught page errors and CSP violations; `expectAccessible()` fails on serious or critical axe violations (WCAG 2.1 AA tags).

## ADR-019: Admin UI and looser demo limits

- Context: Stage 7 (admin UI) is reviewed in demo mode as the demo admin. The ADR-016 limits blocked most admin actions there (settings, deactivating and deleting configuration, bans), so the panel could not be tried.
- Decision: in demo mode the demo accounts may now change clinic settings, deactivate and delete doctors, rooms, visit types, specializations, working hours, time off and room blocks, and ban or unban other accounts. They still cannot change roles or reset two-factor (`403 FORBIDDEN`, `details.reason = DEMO_RESTRICTED`): that is what stops a visitor from making their own account an admin. No admin can change, ban or reset a demo account.
- Consequence: a visitor can leave the demo in an odd state (e.g. every doctor inactive) until the next `POST /internal/demo/reset`. Accepted: the reset restores every row.
- Admin pages follow ADR-018: Server Components read through `server/admin` services after `requireAdminActor()` (the list services take no actor, so the page guard is their authorization); writes go through `/api/v1/admin/*`.
- Reduced Stage 7 scope by the user's decision (2026-12-06): no statistics dashboard and no Playwright flow 8; the audit log viewer is built as its own step.

## ADR-020: Sending e-mails and scheduling the reminder cron (D-2)

- Context: every notification is an outbox row in `reminders` (ADR on stage 3). Only the cron endpoint sent them, so a booking confirmation waited for the next run, and nothing ran locally. Vercel Cron on the Hobby plan runs at most once a day with ±59 min precision (checked 2026-12-06), too coarse for the 18:00 day-before reminder and for retries.
- Decision: endpoints that queue an immediate e-mail (client and staff booking, cancel, reschedule, staff PATCH, urgent visit) declare `afterSuccess: sendRemindersNow`; the endpoint wrapper runs it with Next.js `after()` once the response is sent (`server/http/after-response.ts`). It only speeds up delivery: the row is already committed, `FOR UPDATE SKIP LOCKED` keeps it from being sent twice, and the cron run picks up whatever `after()` misses. It is skipped in tests.
- Production scheduling: a GitHub Actions workflow (`reminders-cron.yml`, every 15 minutes, `workflow_dispatch` for manual runs) calls `POST /internal/cron/reminders` with `CRON_SECRET`. Chosen by the user over a daily Vercel Cron. Limits: runs can start late and are disabled after 60 days of repository inactivity. A paid scheduler can call the new `GET` variant of the same endpoint (Vercel Cron sends the bearer header itself) without code changes.
- Local: `pnpm cron:dev` calls the endpoint every minute.
- E-mail provider: the code sends through SMTP (`SMTP_URL`), so any provider with an SMTP relay works without code changes; the provider is chosen at deployment (stage 10) against its current free limits and whether it needs an own domain. `EMAIL_PROVIDER_API_KEY` stays unused unless that choice needs an HTTP API.
- `server/http` now imports `after` from `next/server`; it stays the HTTP adapter layer, and domain services do not depend on it.

## ADR-021: Request ids, database outages and personal data in logs (NFR-6, NFR-8)

- Request id: every `/api/v1` response carries `x-request-id`. An incoming header is reused only if it is a plain token (`[\w-]{1,64}`); otherwise a new UUID is generated, so the value cannot inject text into logs. Server error logs (status ≥ 500) are written through `createRequestLogger(requestId)`, together with the method and path, so a user's report can be matched to the log line. Pages are not covered: Next.js gives a page error a `digest` for that.
- Database outages: `isDatabaseUnavailable` recognises an unreachable server, connection and statement timeouts and a full server (driver adapter kinds, Prisma `P1001/P1002/P1008/P1017`, SQLSTATE `57014`, `57P01–57P03`, `53300` and the pg timeout messages, searched through nested causes because Better Auth wraps the session lookup error). The API answers `503 UNAVAILABLE` with `Retry-After: 5` and logs a warning, not an error. The client maps a 503/504 without the JSON contract (a platform timeout) to the same code. The shapes were taken from real Prisma 7 errors and are unit-test fixtures.
- Timeouts are set in the driver (`connectionTimeoutMillis` 10 s, which covers a Neon cold start; `query_timeout` 30 s), not as a `statement_timeout` startup parameter, which Neon's transaction-mode PgBouncer may reject. Limit: `query_timeout` stops waiting but does not cancel the statement on the server. The value is generous because the seed and the demo reset share the client.
- Personal data in logs: Prisma error messages and stacks quote the query arguments (e-mails, names), also with `errorFormat: "minimal"`, and pino's `redact` only matches keys. A custom `err` serializer keeps only `type`, `code`, adapter `kind` and SQLSTATE for Prisma errors, also inside `cause`. The redact list now also covers personal keys one level down (`*.email`, …). Reviewed log calls: reminder failures log ids and kinds only; the seed logs counts. Better Auth logged its internal errors to the console with the raw Prisma error (the query quoted the session token); its `logger` option now sends them to pino through the same serializer, at `warn` and above, leaving other objects out.
- `app/global-error.tsx` handles errors in the root layout. It renders its own document with the Polish `common` messages, because the next-intl provider of the layout is not available there.

## ADR-022: Sign out of all devices, and demo accounts locked in Better Auth

- Status: accepted.
- FR-A4: the user menu has "Sign out of all devices". It calls Better Auth's `/revoke-sessions`, which deletes every session of the account (this one included), then clears the cookies and goes to the home page. No re-authentication is asked: the action only takes access away. It was missing until the Stage 10 review of the requirements.
- Demo accounts are shared by every visitor. Better Auth's own endpoints could be called directly, without the UI, so one visitor could sign everybody out of a demo account, change its password or e-mail (breaking the one-click sign-in until the next reset) or enable two-factor for demo staff. A `hooks.before` middleware now refuses `DEMO_LOCKED_AUTH_PATHS` (session revocation, password, e-mail, user update and deletion, account linking, two-factor enable/disable/backup codes) for demo accounts in demo mode with `403 DEMO_RESTRICTED`. The menu item is hidden for them.
- Covered by `tests/integration/sessions.test.ts`: revoking ends two parallel sessions; for the demo client the revocation and password change are refused and its session keeps working.
