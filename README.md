# VetSlot

VetSlot is a veterinary clinic appointment booking demo. The application is built with Next.js, TypeScript, PostgreSQL, and a Polish-first internationalized interface.

## Requirements

- Node.js 22.12 or newer
- pnpm 11
- Docker with Docker Compose

## Local development

1. Copy `.env.example` to `.env` and add a `BETTER_AUTH_SECRET` with at least 32 characters before enabling authentication.
2. Install dependencies:

   ```sh
   pnpm install
   ```

3. Start PostgreSQL and Mailpit:

   ```sh
   docker compose up -d
   ```

   PostgreSQL is available on `localhost:5433`. Mailpit's SMTP service is on `localhost:1025`, and its web interface is at <http://localhost:8025>.

4. Start the development server:

   ```sh
   pnpm dev
   ```

   Open <http://localhost:3000>. Polish is the default language; English messages are included as the i18n scaffold.

## Authentication

- Sign-up is open; every new account gets the `client` role. Only an admin can assign `reception` or `admin` (`PATCH /api/v1/admin/users/:id/role`).
- Staff must enable an authenticator app (TOTP) and sign in with password + code. Staff routes and APIs return `403 TWO_FACTOR_REQUIRED` otherwise, including after Google sign-in.
- Auth e-mails go to Mailpit locally (set `EMAIL_FROM` and `SMTP_URL=smtp://localhost:1025`).
- Google sign-in needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, with `<BETTER_AUTH_URL>/api/auth/callback/google` registered as a redirect URI for each environment (local and production). Preview deployments are not registered.
- Secret rotation: set a new `BETTER_AUTH_SECRET` (at least 32 random characters) and redeploy. All sessions are invalidated, so users sign in again; in demo mode re-run the seed.

### Demo mode

**Never enable in a real deployment.** With `DEMO_MODE=true`, run `pnpm db:seed` and the login page shows "Enter as client / reception / admin" buttons. Demo staff skip two-factor, and their roles cannot be changed. The demo password is derived from `BETTER_AUTH_SECRET` on the server and is never shown.

## Quality checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm i18n:check
pnpm build
```

The Playwright smoke test is available with `pnpm test:e2e` after installing its browser with `pnpm exec playwright install chromium`.

Database migrations, seeding, and reset commands will be added in Stage 1 with the Prisma schema.
