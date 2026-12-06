/**
 * Local stand-in for the production scheduler: calls the reminder cron
 * endpoint of the running dev server once a minute, so day-before and
 * vaccination reminders reach Mailpit when they are due.
 * Run next to `pnpm dev`: `pnpm cron:dev` (stop with Ctrl+C).
 */
import "dotenv/config";

const base = process.env.CRON_URL ?? "http://localhost:3000";
const secret = process.env.CRON_SECRET;
const intervalMs = 60_000;

if (!secret) {
  console.error("CRON_SECRET is not set in .env.");
  process.exit(1);
}

async function tick() {
  const time = new Date().toLocaleTimeString("pl-PL");
  try {
    const response = await fetch(`${base}/api/v1/internal/cron/reminders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    });
    const body = await response.text();
    console.log(`[${time}] ${response.status} ${body}`);
  } catch (error) {
    console.log(
      `[${time}] ${base} unreachable (${error instanceof Error ? error.message : error}); is pnpm dev running?`,
    );
  }
}

console.log(`Calling the reminder cron at ${base} every minute.`);
void tick();
setInterval(tick, intervalMs);
