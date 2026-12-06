/**
 * NFR-7 check: times the availability and calendar services on the current
 * database (run it on seeded data), counts the SQL queries per call (N+1
 * check) and prints EXPLAIN ANALYZE for each distinct query. Read-only.
 *
 *   pnpm perf:check
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { DateTime } from "luxon";

import { PrismaClient } from "../generated/prisma/client";

const RUNS = 50;
const WARMUP = 5;

type QueryEvent = { query: string; params: string };

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  log: [{ emit: "event", level: "query" }],
});
let captured: QueryEvent[] = [];
prisma.$on("query", (event) => {
  captured.push({ query: event.query, params: event.params });
});
// The services use the shared client; this makes it the instrumented one.
(globalThis as { prisma?: PrismaClient }).prisma = prisma;

function percentile(sorted: number[], p: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}

async function measure(label: string, run: () => Promise<unknown>) {
  for (let i = 0; i < WARMUP; i += 1) await run();
  captured = [];
  await run();
  await new Promise((resolve) => setImmediate(resolve));
  const queries = [...captured];
  const times: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.log(
    `${label.padEnd(40)} median ${percentile(times, 0.5).toFixed(1).padStart(6)} ms` +
      `  p95 ${percentile(times, 0.95).toFixed(1).padStart(6)} ms` +
      `  max ${times.at(-1)!.toFixed(1).padStart(6)} ms  queries ${queries.length}`,
  );
  return queries;
}

async function explain(label: string, queries: QueryEvent[]) {
  console.log(`\n=== EXPLAIN ANALYZE: ${label} ===`);
  for (const { query, params } of queries) {
    if (!/^\s*SELECT/i.test(query)) continue;
    const values = JSON.parse(params) as unknown[];
    const rows = await prisma.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(
      `EXPLAIN (ANALYZE, BUFFERS) ${query}`,
      ...values,
    );
    console.log(`\n-- ${query.slice(0, 160)}…`);
    for (const row of rows) console.log(row["QUERY PLAN"]);
  }
}

async function main() {
  const { getAvailability } = await import("../server/availability");
  const { getCalendar } = await import("../server/staff/calendar");

  const counts = {
    appointments: await prisma.appointment.count(),
    doctors: await prisma.doctor.count({ where: { active: true } }),
    rooms: await prisma.room.count({ where: { active: true } }),
    pets: await prisma.pet.count(),
  };
  console.log("Data:", counts);

  const settings = await prisma.clinicSettings.findUniqueOrThrow({
    where: { id: "singleton" },
  });
  // The busiest weekday ahead, so the check sees the most appointments.
  const today = DateTime.now().setZone(settings.timezone).startOf("day");
  const days = Array.from({ length: 14 }, (_, i) =>
    today.plus({ days: i + 1 }),
  );
  let busiest = days[0]!;
  let busiestCount = -1;
  for (const day of days) {
    const count = await prisma.appointment.count({
      where: {
        startsAt: { gte: day.toJSDate(), lt: day.plus({ days: 1 }).toJSDate() },
      },
    });
    if (count > busiestCount) [busiest, busiestCount] = [day, count];
  }
  const date = busiest.toISODate()!;
  console.log(`Day: ${date} (${busiestCount} appointments)\n`);

  const visitType = await prisma.visitType.findFirstOrThrow({
    where: { active: true },
    orderBy: { durationMin: "asc" },
  });
  const pet = await prisma.pet.findFirstOrThrow({ where: { deletedAt: null } });

  await measure("availability (staff, all doctors)", () =>
    getAvailability({ visitTypeId: visitType.id, date }, { audience: "staff" }),
  );
  const withPet = await measure("availability (client, with pet)", () =>
    getAvailability(
      { visitTypeId: visitType.id, date, petId: pet.id },
      { audience: "client", clientId: pet.clientId },
    ),
  );
  const range = (length: number) => ({
    from: busiest.toISO()!,
    to: busiest.plus({ days: length }).toISO()!,
  });
  const calendarDay = await measure("calendar (day, by doctor)", () =>
    getCalendar({ ...range(1), groupBy: "doctor" }),
  );
  await measure("calendar (week, by room)", () =>
    getCalendar({ ...range(7), groupBy: "room" }),
  );

  if (process.argv.includes("--explain")) {
    await explain("availability (client, with pet)", withPet);
    await explain("calendar (day, by doctor)", calendarDay);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
