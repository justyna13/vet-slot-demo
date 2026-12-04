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
