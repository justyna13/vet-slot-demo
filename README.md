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
