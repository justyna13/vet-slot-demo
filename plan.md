# VetSlot — Implementation Plan (plan.md)

> Audience: an autonomous coding agent. Work stage by stage, in order. Do not skip acceptance criteria.
> Language policy: code, comments, commit messages, README and this plan are in **English**. The user-facing UI is **Polish** (`pl`), implemented through i18n message files so more languages can be added later.

---

## 0. Working rules for the agent

1. Read this whole file before writing code. Implement one stage at a time; finish its acceptance criteria before starting the next.
2. After each stage: run lint, typecheck, unit/integration tests, and (from stage 5 on) the relevant Playwright tests. Fix failures before moving on. Commit with a Conventional Commit message (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
3. Never hard-code user-facing strings in components. Every string goes into `messages/pl.json` (see section 10).
4. All business rules live in `server/` (framework-independent). Route Handlers and Server Actions are thin adapters: authenticate -> authorize -> validate (Zod) -> call service -> map result/error to HTTP.
5. Authorization is checked inside every Route Handler, Server Action and data-access function. Proxy (formerly middleware) is only an optimistic early redirect, never a security boundary.
6. Library APIs change quickly (Better Auth, Next.js, Prisma, next-intl). Before using an API, check the **current official documentation** for the installed version and follow it instead of memory. Pin exact versions in the lockfile.
7. Do not invent requirements. If something is ambiguous, pick the simplest option consistent with this plan, record it in `docs/decisions.md` (ADR style, 5-10 lines), and continue.
8. Keep the scope: everything in section 4 is in scope; everything in section 19 is out of scope.
9. Never commit secrets. Provide `.env.example`. Use a strong `BETTER_AUTH_SECRET` (>= 32 chars) in all non-test environments.
10. Every stage ends with a short entry in `docs/progress.md` (what was done, what is next, known issues).

---

## 1. Product overview

**VetSlot** is a booking system for a single veterinary clinic (one branch). Pet owners (clients) register themselves, add their pets and book visits. Reception staff manage the calendar and can also create a client account on behalf of a person who comes to the clinic without one. Admins manage clinic configuration and see statistics.

Core idea (the thing that must be done really well): **a time slot is bookable only if a suitably specialised doctor AND a suitable room are both free for the whole visit duration plus buffer.** Double booking must be impossible, even under concurrent requests, guaranteed by the database.

Simplifications (deliberate):
- Every visit belongs to a registered client with a real account. There are no separate guest profiles. A person without an account is handled by reception creating a normal account for them (section 7.9).
- Client bookings are confirmed immediately when the slot is free (no approval workflow).
- Exporting one's own data needs no extra re-authentication (section 7.8).

Purpose: portfolio project demonstrating production-grade full-stack work (data modelling, transactions, concurrency, auth/roles, auditing, testing, CI/CD, deployment, i18n, accessibility). No AI/LLM calls inside the product.

---

## 2. Tech stack (fixed)

| Area | Choice |
|---|---|
| Framework | Next.js (App Router) + TypeScript (`strict: true`), Node runtime for server code |
| Database | PostgreSQL (Neon free tier in production, Docker Postgres locally), extension `btree_gist` |
| ORM / migrations | Prisma; raw SQL migrations for ranges and exclusion constraints |
| Auth | Better Auth (email+password, Google sign-in, two-factor/TOTP, role handling) with the Prisma adapter |
| Validation | Zod (shared between API and forms) |
| UI | Tailwind CSS + shadcn/ui, lucide icons, Recharts for charts |
| Data fetching (client) | TanStack Query |
| Forms | react-hook-form + Zod resolver |
| Dates/time | Luxon (or date-fns-tz); all storage in UTC; clinic time zone `Europe/Warsaw` |
| Calendar UI | `react-big-calendar` with resources (or a custom week grid with `dnd-kit`). **Do not use FullCalendar premium/resource plugins** (licence). Verify the licence of any calendar library before adopting. |
| i18n | `next-intl` with locale routing, JSON messages, default `pl`, `localePrefix: 'as-needed'` |
| Email | `EmailSender` interface; SMTP to Mailpit locally; a transactional email provider with a free tier in production (verify current free limits at implementation time) |
| Unit/integration tests | Vitest (+ real Postgres via Docker/Testcontainers or CI service container) |
| E2E tests | Playwright |
| CI | GitHub Actions (lint, typecheck, unit, integration with Postgres service, build, Playwright) |
| Hosting | Vercel (app) + Neon (database), EU region for both |
| API docs | OpenAPI 3 document generated from Zod schemas (e.g. `zod-to-openapi`) + Swagger UI page at `/api/docs` |

Rules:
- Use a pooled connection string for the serverless runtime and a direct connection string for migrations (follow the Neon + Prisma docs).
- Do not add Redis, queues, microservices, GraphQL or WebSockets.

---

## 3. Roles and permissions

Roles stored on the Better Auth user: `client` (default for every new account), `reception`, `admin`.
Only an admin can assign `reception` or `admin`. Google sign-up, email sign-up and accounts created by reception always get `client`. Self-registration is open to everyone.

| Capability | client | reception | admin |
|---|---|---|---|
| Manage own profile, pets | yes | - | - |
| Search availability, book/cancel/reschedule own visits (rules in 7.5) | yes | - | - |
| See own visit history, vaccinations of own pets | yes | - | - |
| Export / delete own data | yes | - | - |
| Calendar of all visits, create/move/cancel visits for clients, urgent visits | - | yes | yes |
| Create a client account on behalf of a visitor, add/edit that client's pets | - | yes | yes |
| View clients and their pets, add vaccination records, staff notes | - | yes | yes |
| Manage doctors, rooms, visit types, working hours, time off | - | read | yes |
| Manage users and roles | - | - | yes |
| Statistics, audit log | - | - | yes |

Staff (`reception`, `admin`) **must** have two-factor authentication enabled (see 9.3). Reception can create only accounts with role `client`.

---

## 4. Functional requirements

**Accounts and auth**
- FR-A1: Open self-registration and login with email + password.
- FR-A2: Log in with Google.
- FR-A3: Email verification for password accounts (required before the client's first self-service booking); password reset by email.
- FR-A4: Log out; "log out of all devices".
- FR-A5: Staff accounts require TOTP two-factor (enrollment is forced on first login).
- FR-A6: Role assignment by admin only.
- FR-A7: Demo mode (see 9.5).
- FR-A8: A client account created by staff has no password; the client activates it later through "forgot password" or Google sign-in with the same e-mail (see 7.9).

**Client**
- FR-C1: Profile with phone number and consents (privacy policy acceptance, optional marketing consent).
- FR-C2: CRUD for own pets (name, species, breed, sex, birth date, notes). Soft delete.
- FR-C3: Booking wizard (4 steps): pet -> visit type -> date and time (optionally choose doctor) -> confirmation. A booking is `confirmed` immediately when the slot is free.
- FR-C4: List of upcoming and past visits with statuses.
- FR-C5: Cancel a visit up to the cancellation window (default 24 h before start). After that only reception can cancel.
- FR-C6: Reschedule = atomic change in one transaction (same rules as cancel; the new slot must be available).
- FR-C7: Pet history page: visits and vaccinations, with next due dates.
- FR-C8: Export own data (JSON) with a single click for a logged-in client (no extra re-authentication) and request account deletion (anonymisation, see 7.8).
- FR-C9: Limit of active future visits per client (default 5, configurable in clinic settings); exceeding it returns `409 BOOKING_LIMIT_REACHED`.

**Reception**
- FR-R1: Weekly calendar, switchable view by doctor or by room, with visit status colours.
- FR-R2: Create a visit for an existing client and one of the client's pets (search clients by name, email, phone, pet name). The status is `confirmed`. Staff are not subject to the active-visit limit and do not need the client's e-mail to be verified.
- FR-R3: Move a visit (drag and drop or form) with the same availability rules; conflicts shown clearly.
- FR-R4: Change status via allowed transitions only (7.4).
- FR-R5: Urgent visit flow (7.6): shows conflicting visits that must be moved first.
- FR-R6: Staff note on a visit; add vaccination record (with next due date).
- FR-R7: Create a client account on behalf of a visitor who has none (intake form: first name, last name, e-mail, phone, privacy consent recorded, e-mail read back and confirmed), optionally with the first pet and the first visit in one flow (see 7.9). If the e-mail already belongs to an account, show that client instead of creating a duplicate.

**Admin**
- FR-D1: CRUD for doctors (active flag, specializations), rooms (type, active), visit types (duration, buffer, room type, required specialization, price, active).
- FR-D2: Working hours per doctor and weekday; time-off periods for doctors; blocks for rooms.
- FR-D3: Clinic settings (name, slot step, cancellation window, booking horizon, minimum notice, max active visits per client).
- FR-D4: User management (list, change role, ban/unban).
- FR-D5: Statistics dashboard: occupancy per doctor and room, visits per day/week, top visit types, no-show rate, cancellations.
- FR-D6: Audit log viewer with filters (actor, entity, action, date range).

**Notifications**
- FR-N1: Email on booking confirmation, cancellation and reschedule. For accounts created by staff that are not yet activated, the confirmation includes a short explanation and a link to the "forgot password" page for activating the account.
- FR-N2: Email reminder the day before a visit (respecting clinic time zone).
- FR-N3: Email reminder when a pet's next vaccination is due (7 days before due date).

**Public**
- FR-P1: Landing page with clinic info, services with prices, "Book a visit" button (all text from i18n files).
- FR-P2: Privacy policy page and short "how your data is processed" page.

---

## 5. Non-functional requirements

- NFR-1 Integrity: double booking of a doctor, a room or a pet is impossible (database constraints + transactions).
- NFR-2 Time: store UTC, render in `Europe/Warsaw`; correct across DST changes (tests for both transitions).
- NFR-3 Security: see section 12.
- NFR-4 Accessibility: WCAG 2.1 AA target; full keyboard navigation of the booking wizard; visible focus; labelled form controls; `aria-live` for async errors; colour contrast checked; automated axe checks in Playwright.
- NFR-5 Responsive: mobile-first layouts; reception calendar usable on tablet.
- NFR-6 UX: loading skeletons, empty states, error states with retry; handle cold start of the serverless database gracefully (timeouts + friendly message).
- NFR-7 Performance: availability query for one day < 300 ms on seeded data (local); no N+1 queries; proper indexes.
- NFR-8 Observability: structured logging (JSON) with request id; no personal data in logs; error boundary pages.
- NFR-9 i18n: no hard-coded strings; dates/numbers/currency via next-intl formatters.
- NFR-10 Quality: ESLint, Prettier, TypeScript strict, conventional commits, CI required to pass.
- NFR-11 Documentation: README, ERD, ADRs, OpenAPI, security notes.
- NFR-12 Theming: light and dark theme with system preference.

---

## 6. Data model

All ids: `cuid`/`uuid` strings (be consistent). All timestamps: `timestamptz`. Table/column names: `snake_case` via Prisma `@map`.

### 6.1 Better Auth tables
Generate with the Better Auth CLI for the enabled plugins (core: `user`, `session`, `account`, `verification`; the two-factor plugin adds its table and `twoFactorEnabled` on user). Add `role` (default `client`). Do not hand-edit generated structure unnecessarily; extend via supported options.

### 6.2 Domain tables

- `client_profiles`: `id`, `user_id` (**NOT NULL, unique** FK to user; the e-mail address is always `user.email`, no copy here), `first_name`, `last_name`, `phone`, `privacy_accepted_at`, `marketing_consent` (bool), `created_by_staff_id` (nullable FK to user; set when reception created the account), `consent_recorded_by_id` (nullable FK to user; the staff member who recorded the paper/tablet consent), `anonymized_at` (nullable), `created_at`, `updated_at`. For self-registered clients the profile is created automatically on first sign-in/registration (with a profile-completion step before the first booking). For staff-created clients it is created together with the user in one transaction.
- `pets`: `id`, `client_id` FK, `name`, `species` (enum: `dog`,`cat`,`rabbit`,`rodent`,`bird`,`reptile`,`other`), `breed`, `sex` (`male`,`female`,`unknown`), `birth_date` (nullable), `notes`, `deleted_at`, timestamps.
- `clinic_settings` (exactly one row): `id`, `name`, `timezone` (default `Europe/Warsaw`), `slot_step_min` (default 15), `cancellation_window_h` (default 24), `booking_horizon_days` (default 60), `min_notice_min` (default 120), `max_active_appointments` (default 5).
- `specializations`: `id`, `code` (unique), e.g. `general`, `surgery`, `dentistry`, `radiology`.
- `doctors`: `id`, `display_name`, `active`, timestamps. (Doctors do not log in.)
- `doctor_specializations`: `doctor_id`, `specialization_id` (composite PK).
- `rooms`: `id`, `name`, `type` (enum `consultation`,`procedure`,`xray`), `active`.
- `visit_types`: `id`, `code` (unique), `duration_min`, `buffer_min`, `room_type` (enum as above), `required_specialization_id` (nullable FK), `price_cents`, `active`. Display names come from i18n keys derived from `code` (e.g. `visitTypes.vaccination.name`).
- `working_hours`: `id`, `doctor_id`, `weekday` (1-7, ISO), `start_time` (`time`, clinic-local), `end_time` (`time`). Multiple intervals per weekday allowed (lunch break). CHECK `end_time > start_time`.
- `doctor_time_off`: `id`, `doctor_id`, `starts_at`, `ends_at`, `reason`. CHECK `ends_at > starts_at`.
- `room_blocks`: `id`, `room_id`, `starts_at`, `ends_at`, `reason`. CHECK as above.
- `appointments`:
  - `id`, `client_id`, `pet_id`, `visit_type_id`, `doctor_id`, `room_id`
  - `starts_at`, `ends_at` (start + duration), `occupied_until` (ends_at + buffer; computed in application code)
  - `status` enum: `confirmed`, `completed`, `cancelled`, `no_show`
  - `is_urgent` bool, `reason` (client text, max 500), `staff_note` (max 2000)
  - `created_by` (user id), `cancelled_by` (nullable), `cancelled_at`, `cancellation_reason`
  - `version` int (optimistic locking), timestamps
  - CHECKs: `ends_at > starts_at`, `occupied_until >= ends_at`.
- `appointment_events`: `id`, `appointment_id`, `actor_id`, `type` (`created`,`rescheduled`,`status_changed`,`cancelled`,`note_updated`), `before` (jsonb), `after` (jsonb), `created_at`.
- `vaccinations`: `id`, `pet_id`, `vaccine_name`, `administered_on` (date), `next_due_on` (date, nullable), `appointment_id` (nullable), `created_by`.
- `reminders` (outbox): `id`, `kind` (`appointment_day_before`,`vaccination_due`,`booking_confirmation`,`cancellation`,`reschedule`), `appointment_id` (nullable), `vaccination_id` (nullable), `to_email`, `send_at`, `sent_at`, `status` (`pending`,`sent`,`failed`,`skipped`), `attempts`, `last_error`. Unique constraint to prevent duplicates (e.g. `kind` + target id).
- `audit_log`: `id`, `actor_id` (nullable), `action` (e.g. `pet.read`, `user.role_changed`, `client.created_by_staff`, `client.data_exported`), `entity`, `entity_id`, `ip`, `user_agent`, `metadata` (jsonb), `created_at`. Append-only (enforce via a trigger that raises on UPDATE/DELETE).
- `rate_limits` (only if rate limit storage is database-backed): `key`, `count`, `window_start`.

### 6.3 Constraints (raw SQL migration)

Enable `CREATE EXTENSION IF NOT EXISTS btree_gist;`

Blocking statuses are `confirmed` and `completed`. (`cancelled` and `no_show` free the slot.)

```sql
ALTER TABLE appointments ADD CONSTRAINT appointments_no_doctor_overlap
  EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, occupied_until) WITH &&)
  WHERE (status IN ('confirmed','completed'));

ALTER TABLE appointments ADD CONSTRAINT appointments_no_room_overlap
  EXCLUDE USING gist (room_id WITH =, tstzrange(starts_at, occupied_until) WITH &&)
  WHERE (status IN ('confirmed','completed'));

ALTER TABLE appointments ADD CONSTRAINT appointments_no_pet_overlap
  EXCLUDE USING gist (pet_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status IN ('confirmed','completed'));
```

Note: `tstzrange(a, b)` is immutable and valid in an index expression. Do NOT use a generated column with `timestamptz + interval` (not immutable). That is why `occupied_until` is a plain column set by the application.

Indexes: `appointments(starts_at)`, `appointments(client_id, starts_at)`, `appointments(doctor_id, starts_at)`, `appointments(room_id, starts_at)`, `appointment_events(appointment_id)`, `reminders(status, send_at)`, `audit_log(entity, entity_id)`, `audit_log(created_at)`, `pets(client_id)`, `working_hours(doctor_id, weekday)`.

Prisma note: model the constraint columns normally; add the constraints in a hand-written migration (`prisma migrate dev --create-only`, then edit the SQL). Document in `docs/decisions.md`. A DB error with SQLSTATE `23P01` (exclusion_violation) must be translated to `409 SLOT_TAKEN`.

### 6.4 Seed data (realistic, deterministic)
- 1 clinic settings row, 5 doctors with different specializations, 5 rooms (2 consultation, 2 procedure, 1 x-ray), 8 visit types (general check-up 30 min, vaccination 15 min, dental 60 min, surgery 90 min + buffer, x-ray 20 min, etc.), working hours Mon-Fri 08:00-18:00 and Sat 09:00-14:00 with lunch breaks varying per doctor, a few time-off entries.
- Demo users: 1 admin, 1 reception, 3 clients with 1-3 pets each (one of them created by staff and not yet activated), ~200 appointments spread across the past 8 weeks and the next 4 weeks with a realistic status mix (completed, cancelled, no_show, confirmed), vaccination records with some due soon.
- Seed must be idempotent and runnable with one command (`pnpm db:seed`).

---

## 7. Domain logic (in `server/`)

### 7.1 Time handling
- Clinic time zone from `clinic_settings.timezone`.
- Working hours are local wall-clock times. Convert to UTC instants **per specific date** using a zone-aware library, so that DST days (23 h and 25 h) behave correctly.
- API accepts/returns ISO 8601 UTC instants; the UI formats in clinic time zone.

### 7.2 Availability algorithm (`server/availability`)
Input: `visitTypeId`, `date` (clinic-local `YYYY-MM-DD`), optional `doctorId`, optional `petId`, optional `excludeAppointmentId` (for reschedule).
1. Load visit type (active only), clinic settings.
2. Candidate doctors: active, having `required_specialization_id` if set, optionally filtered by `doctorId`.
3. For each doctor: build working intervals for that date (UTC), subtract `doctor_time_off`, subtract occupied ranges of blocking appointments (`starts_at` .. `occupied_until`).
4. Candidate rooms: active rooms with `room_type`; for each subtract `room_blocks` and occupied ranges of blocking appointments.
5. Generate start times on the `slot_step_min` grid. A start `s` is valid for a doctor if `[s, s + duration + buffer)` lies fully inside one free interval of the doctor AND at least one candidate room is free for the same range. The pet must also not have an overlapping visit (when `petId` provided).
6. Drop starts earlier than `now + min_notice_min` (clients only; staff may book closer to now) and beyond `booking_horizon_days`.
7. Output: list of `{ startsAt, endsAt, doctors: [{id, displayName}] }`. The room is NOT chosen here; it is chosen at booking time.
Implementation notes: pure functions for interval arithmetic (subtract, intersect, merge) with exhaustive unit tests; the DB layer only loads data.

### 7.3 Booking transaction (`server/appointments`)
1. Validate input (Zod), authorize (a client may book only for own pets; staff may book for any client's pet). For **clients booking for themselves**: require a verified email, a completed profile, and fewer than `max_active_appointments` future `confirmed` visits (else `409 BOOKING_LIMIT_REACHED`). Staff bookings skip these three checks.
2. Open a transaction. Re-load visit type and re-check availability for the requested start/doctor.
3. Choose a room: iterate over candidate free rooms (deterministic order) and try to insert; on `23P01` for the room constraint try the next room; if all fail -> `409 SLOT_TAKEN`. On `23P01` for the doctor constraint -> `409 SLOT_TAKEN`; for the pet constraint -> `409 PET_BUSY`. Note: in PostgreSQL a failed statement aborts the transaction; use a savepoint per room attempt (or a separate short transaction per attempt).
4. Insert the appointment with status `confirmed`, an `appointment_events` row, `reminders` rows and an `audit_log` row — all in the same transaction.
5. Return the appointment DTO.
`READ COMMITTED` is enough because the database constraints are the source of truth. Do not rely on application-level "check then insert" alone. The active-visit limit check is advisory (a rare race may exceed it by one); document this or protect it with a per-client advisory lock (`pg_advisory_xact_lock`) inside the transaction.

### 7.4 Status state machine
Statuses: `confirmed`, `completed`, `cancelled`, `no_show`. Allowed transitions (anything else -> `409 INVALID_TRANSITION`):
- `confirmed` -> `completed` (reception/admin, only on/after start time)
- `confirmed` -> `no_show` (reception/admin, only after start time)
- `confirmed` -> `cancelled` (client within the rules of 7.5, or staff)
- `completed`, `cancelled`, `no_show` are terminal.
Every transition writes an `appointment_events` row. Use optimistic locking via `version` (mismatch -> `409 VERSION_CONFLICT`).

### 7.5 Cancel / reschedule rules
- Client: may cancel/reschedule own visit if `starts_at - now >= cancellation_window_h` and status is `confirmed`. Otherwise `409 CANCELLATION_WINDOW_PASSED`.
- Reception/admin: may cancel/reschedule any `confirmed` visit at any time; a reason is required for cancellations by staff.
- Reschedule happens within one transaction: validate the new slot, update times/doctor/room (see decision D-1), write events, update reminders.

### 7.6 Urgent visits
- Reception chooses an urgent visit type/doctor/time. The service computes the list of existing blocking visits that conflict (doctor or room) and returns them as `409 CONFLICTS_PRESENT` with details if any.
- Reception moves/cancels conflicting visits first (the UI may offer a "move to next free slot" helper calling the normal reschedule endpoint per visit), then creates the urgent visit (`is_urgent = true`). The DB constraints are never bypassed.

### 7.7 Reminders
- On booking: enqueue `booking_confirmation`, and `appointment_day_before` with `send_at` = (local date of visit - 1 day) at 18:00 clinic time (if in the past, skip).
- Vaccination records with `next_due_on`: enqueue `vaccination_due` at `next_due_on - 7 days` 09:00 clinic time.
- Cancel/reschedule: mark pending reminders `skipped`, enqueue new ones.
- Reminders are sent to `user.email` also when it is not yet verified (staff-created accounts); this is accepted because they contain only visit date, time and clinic name (no medical details).
- Cron endpoint `POST /api/v1/internal/cron/reminders` (bearer token = `CRON_SECRET`, constant-time comparison) sends due reminders in batches, increments `attempts`, retries up to 3 times, records errors. Idempotent.
- Trigger from an external scheduler (check current Vercel cron limits for the free plan; fallback: GitHub Actions scheduled workflow or a free external cron service calling the endpoint).

### 7.8 GDPR-related operations
- **Data export:** `GET /me/data-export` returns a JSON file with profile, pets, appointments and vaccinations of the logged-in client. **No extra re-authentication is required** (deliberate simplification for the demo): the endpoint is available only to the authenticated owner of the data, uses the normal session, is rate limited (e.g. a few requests per hour), and writes an audit entry `client.data_exported`. Document in README that a production system would add re-authentication for this action.
- **Account deletion:** **anonymise instead of deleting rows** so foreign keys stay valid: replace names in `client_profiles` with placeholders, clear phone, set `anonymized_at`; anonymise the auth `user` (placeholder name, unique placeholder email such as `deleted+<id>@invalid`), delete the user's sessions and linked accounts, disable the user (banned). Skip/clear pending reminders and blank `to_email`. Keep appointments and vaccination history linked to the anonymised profile where retention is required; document the retention rule in README without inventing specific retention periods. After anonymisation no original name, phone or e-mail may remain in the profile, user, reminders or logs (covered by an integration test).

### 7.9 Client account created by reception (no password, no invitation)
Used when a person comes to the clinic without an account and fills in an intake form (paper or tablet).
1. Reception opens "New client" and enters first name, last name, e-mail, phone. Required checkboxes: "the client gave consent to data processing (privacy policy)" and "e-mail was read back to the client and confirmed".
2. The service (`server/clients/createByStaff`) runs one transaction: if the e-mail already exists -> `409 EMAIL_ALREADY_REGISTERED` with the existing client's id (the UI offers to open that client); otherwise create the Better Auth `user` (role `client`, `emailVerified = false`, **no credential account, i.e. no password**), the `client_profiles` row (`created_by_staff_id`, `consent_recorded_by_id`, `privacy_accepted_at = now`), and an audit entry `client.created_by_staff`. Use the Better Auth server-side API or a minimal internal write consistent with its schema; do not give reception the library's full admin plugin permissions. Verify in the current docs how to create a user without a password.
3. The same flow may continue in one screen: add the first pet (`POST /staff/clients/:id/pets`), then book the first visit with the normal staff booking service (7.3). The client gets the normal confirmation e-mail, which for a not-yet-activated account also explains how to activate it (link to the "forgot password" page).
4. **Activation by the client:** the client uses "forgot password" (the reset link is sent to the e-mail address, which proves ownership; completing it sets the password and marks the e-mail as verified) or signs in with Google using the same e-mail (account linking; Google-verified e-mail marks the user verified). Verify the exact behaviour of reset-password for a user without a credential account and of account linking in the installed Better Auth version, and cover both with integration tests. If the library does not create a credential account on reset, implement a minimal "set password" token flow as a fallback and note it in `docs/decisions.md`.
5. Until activation the account cannot sign in (no password, no linked social account). Reception can keep managing the client's visits and pets. Self-service booking by the client works after activation (verified e-mail).
6. Security notes: a typo in the e-mail means reminders could reach a stranger (mitigated by the read-back confirmation and by limiting reminder content, see 7.7); the stranger cannot take over the account without controlling that mailbox, and the real owner is not affected by it. Creating accounts is rate limited per staff user and always audited.

---

## 8. API specification (`/api/v1`, JSON)

Conventions:
- Success: proper status code (`200`, `201`, `204`).
- Error body: `{ "error": { "code": "SLOT_TAKEN", "message": "...", "details": {...} } }`. `message` is for developers; the UI maps `code` to i18n text.
- Codes: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN` (also for unverified email on self-service booking), `404 NOT_FOUND`, `409 SLOT_TAKEN | PET_BUSY | INVALID_TRANSITION | VERSION_CONFLICT | CONFLICTS_PRESENT | CANCELLATION_WINDOW_PASSED | BOOKING_LIMIT_REACHED | EMAIL_ALREADY_REGISTERED`, `429 RATE_LIMITED`, `500 INTERNAL`.
- Pagination: `?page=&pageSize=` with `{ items, total }`.
- All handlers go through one `apiHandler({ auth, roles, schema, rateLimit })` wrapper.

Endpoints:

Public
- `GET /clinic` — name, opening info, timezone.
- `GET /visit-types` — active visit types (code, duration, price).

Auth — served by Better Auth under `/api/auth/*` (do not re-implement).

Client (role `client`)
- `GET /me`, `PATCH /me` (profile, consents)
- `GET /pets`, `POST /pets`, `GET /pets/:id`, `PATCH /pets/:id`, `DELETE /pets/:id` (soft delete)
- `GET /pets/:id/history`
- `GET /availability?visitTypeId=&date=&doctorId=&petId=`
- `POST /appointments`
- `GET /appointments/mine?status=&from=&to=`
- `GET /appointments/:id` (own only)
- `POST /appointments/:id/cancel`
- `POST /appointments/:id/reschedule`
- `GET /me/data-export` (session only, rate limited, audited), `DELETE /me`

Staff (roles `reception`, `admin`; two-factor verified)
- `GET /staff/calendar?from=&to=&groupBy=doctor|room`
- `GET /staff/availability?visitTypeId=&date=&doctorId=&petId=`
- `POST /staff/clients` (create a client account on behalf of a visitor, 7.9; role is always `client`; `409 EMAIL_ALREADY_REGISTERED` if the e-mail exists)
- `GET /staff/clients?search=`, `GET /staff/clients/:id` (profile, pets, visits; logs an audit entry)
- `POST /staff/clients/:id/pets`, `PATCH /staff/pets/:id` (create/edit a pet for a client)
- `GET /staff/pets/:id` (logs `pet.read` audit entry)
- `POST /staff/appointments` (existing client + pet)
- `PATCH /staff/appointments/:id` (status, note, doctor/room/time with `version`)
- `POST /staff/appointments/:id/cancel`
- `POST /staff/appointments/urgent`
- `POST /staff/vaccinations`

Admin (role `admin`)
- CRUD: `/admin/doctors`, `/admin/rooms`, `/admin/visit-types`, `/admin/specializations`, `/admin/working-hours`, `/admin/time-off`, `/admin/room-blocks`
- `GET/PATCH /admin/settings`
- `GET /admin/users`, `PATCH /admin/users/:id/role`, `POST /admin/users/:id/ban`
- `GET /admin/stats?from=&to=`
- `GET /admin/audit-log?...`

Internal
- `POST /internal/cron/reminders` (bearer `CRON_SECRET`)
- `POST /internal/demo/reset` (only when `DEMO_MODE=true`, bearer secret) — resets demo data.

Docs: generate OpenAPI from the same Zod schemas; serve at `/api/docs`.

---

## 9. Authentication and authorization

### 9.1 Better Auth configuration
- Prisma adapter, PostgreSQL.
- Open sign-up. Email+password with email verification and password reset; password policy as supported by the library (min length 10).
- Social provider: **Google only**. Callback URLs must be configured per environment (local, production). Document that preview deployments are not registered as callbacks; OAuth is tested locally and in production.
- Account linking: link a Google account to an existing user (including a staff-created, not yet activated one) only when the provider reports the e-mail as verified; follow current library behaviour and add tests.
- Two-factor (TOTP) plugin enabled; backup codes enabled.
- Keep unused plugins disabled (no API keys, SSO, OIDC provider, magic link, other social providers) to reduce the attack surface.
- Cookies: `httpOnly`, `secure` in production, `sameSite=lax`; set trusted origins explicitly; follow the Next.js integration guide (including the cookie helper plugin for Server Actions).
- Session: reasonable expiry (client: 7 days; staff: shorter, e.g. 8 h absolute, idle timeout 30 min implemented by session update age + server-side check), re-authentication for sensitive staff actions (role change). Data export by the client does **not** require re-authentication.
- Rate limiting: enable in all non-dev environments; use persistent storage (database) because serverless instances do not share memory; configure the client-IP header source correctly; stricter limits for sign-in, sign-up, password reset, 2FA verification. Remember that server-side direct calls to the auth API may bypass the HTTP rate limiter — add own limits where needed (including staff account creation and data export).
- Optional (README "what's next"): CAPTCHA on sign-up.
- Production secret >= 32 random chars; rotation procedure documented.
- Keep `better-auth` up to date: enable Dependabot, run `npm audit` in CI, review security advisories before release.

### 9.2 Authorization layer (Data Access Layer)
- `server/auth/session.ts`: `getSession()` (verifies the session server-side, never trusts cookie presence).
- `server/auth/guards.ts`: `requireUser()`, `requireRole(...roles)`, `requireStaff()` (checks role AND two-factor verified for the session), `requireOwnership(resource)`.
- All data functions take an `actor` and apply authorization (e.g. a client can only query own pets/appointments). Return DTOs with only necessary fields (no internal ids/notes the role must not see — e.g. clients never receive `staff_note`).
- Proxy (middleware) only redirects unauthenticated users from `/account`, `/staff`, `/admin` as an optimistic check.
- Server Actions: authenticate and authorize inside each action.

### 9.3 Staff two-factor
- After login, if the role is `reception`/`admin` and two-factor is not enabled -> redirect to the forced enrollment page; staff routes and APIs deny access until it is enabled and verified for the current session.
- Admin can reset another staff member's two-factor (audited).

### 9.4 Authorization tests (must exist)
- Matrix test: for every endpoint x role (anonymous, client A, client B, reception, admin) assert allowed/denied.
- IDOR tests: client A cannot read/modify client B's pets or visits, and cannot export client B's data (the export endpoint always uses the session user, never an id from the request).
- Staff without two-factor cannot access staff endpoints.
- Role escalation attempts via profile update are rejected; reception cannot create an account with a role other than `client`.
- A client with an unverified email cannot self-book; reception can book for that client.
- An account created by staff cannot sign in before activation; activation by password reset and by Google linking works and marks the e-mail verified.
- Creating a client with an already registered e-mail returns `409 EMAIL_ALREADY_REGISTERED` and creates nothing.

### 9.5 Demo mode
- `DEMO_MODE=true` shows "Enter as reception" / "Enter as admin" / "Enter as client" buttons on the login page, using dedicated demo users that bypass two-factor only in demo mode (this lets a recruiter see staff panels without a Google account or an authenticator app). Demo staff accounts cannot change roles or delete data in a way that breaks the demo; data is reset by the internal reset endpoint. Never enable in a real deployment. Document clearly in README.

---

## 10. Internationalization

- `next-intl`; app routes under `app/[locale]/...`; locales: `['pl']`, default `pl`; `localePrefix: 'as-needed'` (Polish URLs have no `/pl` prefix).
- Files: `messages/pl.json` (namespaced: `common`, `nav`, `landing`, `auth`, `booking`, `account`, `staff`, `admin`, `errors`, `visitTypes`, `emails`, `validation`). Also create `messages/en.json` with the same key structure (English values) to prove the setup works; the language switcher is hidden behind a config flag (only `pl` enabled).
- `i18n/routing.ts`, `i18n/request.ts`, navigation helpers from next-intl.
- API errors return codes; the UI maps `errors.<CODE>`. Zod validation messages map to `validation.*` keys.
- Emails are also translated (`emails` namespace) and rendered by locale.
- Dates/times/currency via next-intl formatters with time zone `Europe/Warsaw` and currency `PLN`.
- Add a CI check script that fails if a key used in code is missing in `pl.json` or if `en.json` has a different key set.

---

## 11. Frontend (pages and UX)

Routes (Polish UI text from messages):
- `/` landing (hero, services with prices, how it works, FAQ, CTA).
- `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/two-factor`.
- `/account` dashboard; `/account/pets`, `/account/pets/[id]`, `/account/appointments`, `/account/appointments/[id]`, `/account/profile` (consents, one-click data export, delete account).
- `/book` booking wizard (accessible stepper; summary).
- `/staff` (calendar), `/staff/appointments/[id]`, `/staff/clients`, `/staff/clients/new` (intake form), `/staff/clients/[id]`.
- `/admin` dashboard, `/admin/doctors`, `/admin/rooms`, `/admin/visit-types`, `/admin/schedule` (working hours/time off), `/admin/users`, `/admin/settings`, `/admin/audit-log`.
- `/privacy`, `/api/docs`.

UX requirements:
- Booking wizard: time slots as a grid grouped by part of day; show unavailable days; if the chosen slot gets taken (409) show a message and refresh slots without losing the other selections. A clear message when the active-visit limit is reached or the email is not verified.
- Reception calendar: week view with columns by doctor or room; drag and drop to move (confirm dialog showing the result); click a visit for a side panel with status actions, notes, client/pet info; colour by status; today marker.
- Intake form (`/staff/clients/new`): short, keyboard-friendly, with the two required checkboxes (consent recorded, e-mail read back), duplicate-e-mail handling, and a "continue: add pet and book a visit" step. Show a badge "account not activated" on staff-created clients until the e-mail is verified.
- Profile page: "Download my data" button downloads the JSON immediately (no password prompt); account deletion keeps a confirmation dialog (it is irreversible).
- Admin stats: Recharts bar/line charts + KPI cards.
- Consistent design system via shadcn/ui; light/dark theme; focus states; reduced-motion respect.
- Optimistic updates only where safe; always reconcile with the server.
- Client components only where interactivity is needed; fetch on the server where possible.
- Login page: "Continue with Google" button plus email/password form; registration page with link to the privacy policy and consent checkbox.

---

## 12. Security and privacy checklist

- Validate all input with Zod on the server; treat FormData, query params and headers as untrusted.
- Authorization in every handler/action/DAL function (section 9.2).
- CSRF: Server Actions rely on framework origin checks; Route Handlers with cookie auth must verify `Origin`/`Sec-Fetch-Site` for state-changing requests (implement in `apiHandler`) and use `sameSite=lax` cookies.
- Rate limiting for auth endpoints, booking/cancel endpoints, staff client creation and data export (per user and per IP) with persistent storage; active-visit limit per client.
- Security headers via `next.config`: CSP (strict, with nonces if feasible), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS (production), frame protection.
- No secrets or personal data in logs; no sensitive data in URLs.
- Parameterized queries only (Prisma/`$queryRaw` tagged templates). No string-concatenated SQL.
- Output encoding by React; never use `dangerouslySetInnerHTML` with user content.
- Audit log: authentication events (via Better Auth hooks), role changes, staff reads of pet/client records, client creation by staff, exports, cancellations, deletions.
- Personal-data inventory in `docs/privacy.md`: what is stored, purpose, legal basis, retention, who can access, how consent collected on paper/tablet is recorded for staff-created accounts. Note: the clinic is the data controller, this software is the processor; animal medical data is not itself special-category data under GDPR, but it is linked to the owner's personal data and must be protected as personal data. State clearly that this is a demo and not legal advice.
- Backups/retention: document (Neon point-in-time restore limits on the free plan).
- Dependency hygiene: Dependabot, `npm audit` in CI, lockfile committed.

---

## 13. Testing strategy

- Unit tests (Vitest): interval arithmetic, availability algorithm (DST days, lunch breaks, time-off, buffers, min notice, horizon), state machine, cancellation rules, active-visit limit, reminder scheduling, i18n key checks.
- Integration tests (Vitest + real Postgres): migrations apply from scratch; exclusion constraints reject overlaps (doctor, room, pet); the booking service maps `23P01` to `SLOT_TAKEN`; room fallback works; reschedule atomicity; audit rows written in the same transaction; authorization matrix against Route Handlers; data export returns only the session user's data and writes an audit row; anonymisation keeps foreign keys valid and leaves no original personal data; staff-created client flow (creation, duplicate e-mail, no sign-in before activation, activation via password reset and via Google linking).
- Concurrency test: fire N (e.g. 20) parallel booking requests for the same slot -> exactly 1 success, others `409`. Include one with two different pets but the same doctor, and one with different doctors competing for the last free room.
- E2E (Playwright): (1) register with password and verify email (read the email from Mailpit's API), (2) add pet, (3) book visit (confirmed immediately), (4) see it in the account, (5) cancel inside/outside the window, (6) reception sees and moves a visit, (7) staff 2FA enforcement (use a TOTP helper), (8) admin creates a visit type and it appears in booking, (9) concurrent booking from two browser contexts, (10) basic axe accessibility scan on main pages, (11) mobile viewport smoke test, (12) booking limit reached message, (13) reception creates a client, a pet and a visit; the client activates the account via "forgot password" (link read from Mailpit), logs in and sees the visit, (14) client downloads own data in one click. Use the Page Object pattern, a deterministic seed, and role-based locators or stable `data-testid`. The Google OAuth flow cannot be automated reliably against real Google: verify it manually and cover the account-linking/session logic with integration tests or a mocked provider; document this.
- CI: run all of the above on every PR; upload Playwright traces on failure.
- Coverage target for `server/` domain code: >= 85% lines (not for UI).

---

## 14. Repository structure

```
.
├─ app/
│  ├─ [locale]/(public)/...         landing, privacy, auth pages
│  ├─ [locale]/(account)/...        client area
│  ├─ [locale]/(staff)/...          reception area
│  ├─ [locale]/(admin)/...          admin area
│  └─ api/
│     ├─ auth/[...all]/route.ts     Better Auth handler
│     └─ v1/...                     route handlers (thin)
├─ server/
│  ├─ auth/                         auth config, session, guards, DAL helpers
│  ├─ availability/                 pure interval logic + loader
│  ├─ appointments/                 booking, reschedule, cancel, state machine
│  ├─ clients/ pets/ vaccinations/  (clients/ includes createByStaff, export, anonymize)
│  ├─ admin/                        configuration services, stats
│  ├─ reminders/                    outbox, scheduler, email templates
│  ├─ audit/
│  ├─ db/                           prisma client, transaction helpers, error mapping
│  ├─ http/                         apiHandler wrapper, error classes, rate limit
│  └─ email/                        EmailSender interface + SMTP/provider impls
├─ components/                      ui/ (shadcn), booking/, calendar/, admin/, common/
├─ lib/                             shared utils, zod schemas, constants, openapi
├─ i18n/                            routing.ts, request.ts
├─ messages/                        pl.json, en.json
├─ prisma/                          schema.prisma, migrations/, seed.ts
├─ tests/                           unit/, integration/, e2e/
├─ docs/                            decisions.md, progress.md, privacy.md, erd.md, api.md
├─ docker-compose.yml               postgres, mailpit
├─ .github/workflows/ci.yml
├─ .env.example
└─ README.md
```

Rule: files in `server/` must not import from `app/` or `components/` and must not depend on Next.js request objects (pass plain arguments/actor objects).

---

## 15. Environment variables (`.env.example`)

```
DATABASE_URL=            # pooled connection (runtime)
DIRECT_URL=              # direct connection (migrations)
BETTER_AUTH_SECRET=      # >= 32 random chars
BETTER_AUTH_URL=         # public base URL
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
EMAIL_FROM=
SMTP_URL=                # Mailpit locally
EMAIL_PROVIDER_API_KEY=  # production provider
CRON_SECRET=
DEMO_MODE=false
DEMO_RESET_SECRET=
NEXT_PUBLIC_DEFAULT_LOCALE=pl
```
Validate env at startup with Zod (fail fast with clear messages).

---

## 16. Stages (execute in order)

Each stage lists tasks and **acceptance criteria (AC)**. Do not proceed until all AC pass.

### Stage 0 — Foundation
Tasks:
- Create the Next.js (App Router, TypeScript strict) project; ESLint, Prettier, path aliases, Vitest, Playwright skeleton.
- `docker-compose.yml` with Postgres and Mailpit; scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `test:int`, `test:e2e`, `db:migrate`, `db:seed`, `db:reset`.
- Tailwind + shadcn/ui; base layout, theme provider (light/dark).
- next-intl configured with `pl` (+ `en` structure), messages files, locale routing (`as-needed`), a sample translated page.
- Env validation module; `.env.example`; structured logger.
- GitHub Actions CI (lint, typecheck, unit tests, build).
- `docs/decisions.md`, `docs/progress.md`.
AC: `pnpm dev` shows a translated home page; CI green; no hard-coded strings; `docker compose up` starts the DB and Mailpit.

### Stage 1 — Database
Tasks:
- Prisma schema for all domain tables and enums (section 6); Better Auth tables are merged in stage 2.
- Raw SQL migration: `btree_gist`, exclusion constraints, CHECKs, indexes, audit-log immutability trigger.
- Seed script (section 6.4), idempotent.
- DB error mapping helper (`23P01` -> domain error).
- Integration test setup (real Postgres, migrations applied from scratch per run).
AC: migrations apply on an empty DB; seed runs twice without error; integration tests prove each exclusion constraint rejects overlapping inserts and allows adjacent ones; ERD generated into `docs/erd.md` (Mermaid).

### Stage 2 — Authentication and authorization
Tasks:
- Better Auth setup per section 9 (open email/password sign-up + verification + reset, Google, two-factor, role field default `client`).
- Merge generated auth tables into the Prisma schema; migrate. Create `client_profiles` automatically for new self-registered client users.
- Email sending via `EmailSender` (Mailpit locgally).
- `server/auth` session + guards; `apiHandler` wrapper (auth, roles, Zod, rate limit, error mapping, origin check).
- Auth pages (login with Google button + password form, register, forgot/reset password, verify email, two-factor enroll/verify) fully i18n'd and accessible.
- Forced two-factor enrollment for staff; admin-only role assignment; proxy optimistic redirects.
- Persistent rate limiting configured; security headers.
- Spike for 7.9: confirm how to create a user without a password, how reset-password behaves for such a user, and how Google linking behaves; record the result in `docs/decisions.md`.
- Demo mode switch (section 9.5).
AC: all auth flows work locally (Google verified manually with real credentials); authorization matrix tests (9.4) pass; staff without 2FA are blocked; a client cannot escalate their role; rate limit returns 429 in tests; the 7.9 spike is documented.

### Stage 3 — Domain services
Tasks:
- Time utilities and interval arithmetic with exhaustive unit tests.
- Availability service (7.2) + tests incl. DST and edge cases.
- Booking (auto-confirmed), cancel, reschedule, status transitions, active-visit limit, urgent flow (7.3-7.6) with audit and events.
- `createByStaff` client service (7.9) and pet creation for a client, with audit.
- Reminder outbox creation (7.7) and sender service (cron-callable).
- Concurrency integration tests (section 13).
AC: unit + integration tests pass; 20 parallel bookings of one slot yield exactly one success; availability for a seeded day returns the expected slots (golden test); all state transitions covered; limit enforced; staff-created client tests pass (including duplicate e-mail and activation); coverage target met.

### Stage 4 — REST API
Tasks:
- Implement all endpoints in section 8 as thin handlers using services and the wrapper.
- DTO mappers (role-aware field filtering).
- OpenAPI generation from Zod + `/api/docs`.
- Data export (session only, rate limited, audited) and account anonymisation (7.8). These two are the last tasks of this stage and may be deferred to stage 9 if time is short.
- Cron endpoint with bearer auth; demo reset endpoint.
AC: every endpoint documented in OpenAPI; integration tests for the happy path and error codes; authorization matrix extended to all endpoints; no endpoint returns fields forbidden for the role; export returns only the caller's data.

### Stage 5 — Client UI
Tasks:
- Landing page, services list (from API), privacy page.
- Account area: profile (with one-click data export and account deletion dialog), pets CRUD, appointments list/detail, cancel/reschedule dialogs, pet history with vaccinations.
- Booking wizard with availability grid, error handling for `SLOT_TAKEN` and `BOOKING_LIMIT_REACHED`, confirmation screen.
- Loading/empty/error states; responsive; keyboard accessible.
AC: Playwright flows 1-5, 9, 12 and 14 pass; axe scan has no serious/critical violations on key pages; Lighthouse accessibility >= 95 on landing and booking pages (local run).

### Stage 6 — Reception UI
Tasks:
- Week calendar (by doctor / by room) with drag and drop moving, status colours, side panel.
- Create a visit for an existing client (client search, pet selection), urgent flow UI with conflict list.
- Intake form for creating a client account on behalf of a visitor (7.9) with optional first pet and first visit in one flow; "account not activated" badge.
- Status actions, staff notes, vaccination records; client and pet views.
AC: Playwright flows 6, 7 and 13 pass; moving to an occupied slot shows a clear error and leaves data unchanged; calendar usable at tablet width; duplicate e-mail in the intake form opens the existing client.

### Stage 7 — Admin UI
Tasks:
- CRUD screens for doctors, rooms, visit types, working hours, time off, room blocks, settings.
- User management (roles, ban), audit log viewer with filters.
- Statistics dashboard (occupancy, visits per period, top visit types, no-show and cancellation rates).
AC: Playwright flow 8 passes; changing working hours affects availability immediately; stats match seeded data (tested against known numbers); every admin mutation writes an audit entry.

### Stage 8 — Notifications
Tasks:
- Email templates (i18n, plain-text + HTML): confirmation/cancel/reschedule (with the activation hint for staff-created, not yet activated accounts), day-before reminder, vaccination reminder.
- Cron scheduling setup and documentation; retry and failure handling.
AC: in a local run, Mailpit shows the expected emails; reminders are idempotent (running cron twice sends once); reminder time computation tested across DST.

### Stage 9 — Hardening and quality
Tasks:
- Review the security checklist (section 12); CSP and headers; dependency audit; Dependabot config.
- Performance pass (indexes, query plans for availability and calendar queries; verify NFR-7).
- Accessibility pass (manual keyboard + screen reader smoke test notes).
- Error boundaries, 404/500 pages, logging review.
- Complete test suites; stabilise Playwright; traces/screenshots on failure in CI.
AC: all CI checks green; no high/critical `npm audit` findings (or documented exceptions); NFR checklist in `docs/progress.md` fully ticked or justified.

### Stage 10 — Deployment and documentation
Tasks:
- Neon project (EU region) + Vercel project (EU region if available); configure env vars, the Google OAuth callback URL for the production domain, cron trigger; run migrations and seed (demo mode on for the portfolio instance).
- Smoke-test production: login, booking, reception (including client creation), admin, reminders.
- README: problem statement, features, screenshots/GIF, architecture diagram, ERD, how concurrency is handled, auth and security design (including the staff-created account flow), why personal data is anonymised instead of deleted, i18n setup, how to run locally, how to run tests, deployment notes, known limitations (clients without an e-mail address cannot be registered; data export has no re-authentication), "what's next" (invitation link with activation instead of the "forgot password" path, re-authentication for export, clients without e-mail, CAPTCHA, more OAuth providers, payments), and a short section describing how AI tools were used during development and how results were verified.
- Demo video script (list of steps) in `docs/demo-script.md`.
AC: public URL works; demo accounts work; README complete; CI badge visible; a fresh clone can run the app with the documented commands only.

---

## 17. Definition of done (whole project)
- All functional requirements in section 4 implemented or explicitly deferred in `docs/progress.md` with a reason.
- All acceptance criteria of stages 0-10 satisfied.
- Concurrency, authorization and DST tests pass in CI.
- No hard-coded UI strings; the i18n key consistency check passes.
- Deployed demo with seeded data; README and docs complete.

---

## 18. Decisions already made (do not revisit)
- Single Next.js application (no separate backend service); backend logic isolated in `server/`.
- PostgreSQL + exclusion constraints as the concurrency guarantee.
- Better Auth for all authentication: email+password and Google only (no other providers, no custom session system, no mixing with custom JWT).
- Open self-registration for clients; no guest booking.
- Walk-in visitors without an account: reception creates a normal `client` account for them (variant B, section 7.9): no password, no invitation e-mail, activation by the client later through "forgot password" or Google with the same e-mail. `client_profiles.user_id` is always NOT NULL; there are no profiles without an account and no manual account-merging.
- Client bookings are `confirmed` immediately when the slot is free; no `pending` status.
- Active future visits per client are limited (default 5, configurable); staff are exempt.
- Personal data is anonymised, not physically deleted, on account deletion (7.8).
- Data export (JSON) needs no extra re-authentication; it is session-only, rate limited and audited.
- Doctors are resources, not users. One clinic branch only.
- UI language: Polish only, i18n-ready, `localePrefix: 'as-needed'`.
- No AI features in the product.

## 19. Out of scope
Online payments, multiple branches, SMS/push notifications, doctor login/panel, clients without an e-mail address, invitation links with token-based activation (the "forgot password" path is used instead), re-authentication before data export, merging of duplicate accounts, external calendar sync, file uploads (x-ray images), invoicing, additional OAuth providers, CAPTCHA, multi-language content beyond the i18n scaffold, native mobile app.

## 20. Open decisions (agent: choose the simplest option and log in `docs/decisions.md`)
- D-1: Reschedule implementation: in-place update vs cancel+create. Default recommendation: in-place update with an event row, so history stays linked.
- D-2: Email provider for production and cron trigger mechanism (depends on current free-tier limits).
