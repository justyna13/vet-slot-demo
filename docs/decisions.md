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
