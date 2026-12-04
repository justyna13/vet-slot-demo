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
