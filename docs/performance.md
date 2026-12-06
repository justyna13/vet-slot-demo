# Performance check (NFR-7)

NFR-7: the availability query for one day takes under 300 ms on seeded data (local), with no N+1 queries and proper indexes.

## How to run it

```sh
pnpm perf:check            # timings and query counts
pnpm perf:check --explain  # plus EXPLAIN ANALYZE for each query
```

`scripts/perf-check.ts` only reads. It uses the database in `DATABASE_URL` and picks the busiest day of the next two weeks. It warms up with 5 calls, then times 50 calls of each service in-process, without HTTP. It counts SQL statements per call from Prisma query events.

## Results (2026-12-06)

Local PostgreSQL 17 (Docker), Node 22, development database after `pnpm db:seed`: 206 appointments, 5 active doctors, 5 rooms, 8 pets. Measured day: 2026-12-07, with 6 appointments.

| Call                                       | Median  | p95     | Max     | SQL statements |
| ------------------------------------------ | ------- | ------- | ------- | -------------- |
| Availability, staff, all doctors           | 12.2 ms | 14.0 ms | 15.1 ms | 8              |
| Availability, client, with pet (ownership) | 12.3 ms | 13.5 ms | 14.1 ms | 9              |
| Calendar, one day, grouped by doctor       | 1.9 ms  | 3.2 ms  | 4.8 ms  | 8              |
| Calendar, one week, grouped by room        | 1.9 ms  | 2.6 ms  | 2.8 ms  | 8              |

- **NFR-7 is met.** Availability is about 25 times below the 300 ms target. Each SQL statement executes in under 0.05 ms in the database; the rest is round trips through the driver and computing the slot grid in JavaScript.
- **No N+1 queries.** The number of statements does not depend on the number of doctors, rooms or appointments. Prisma loads each relation with one `IN (…)` query, not one query per row.

## Query plans

With `--explain`:

- **Lookups by id** (visit type, settings, pet, and the relations loaded with `IN (…)`) use the primary keys.
- **Time off and room blocks** use `doctor_time_off_doctor_id_starts_at_ends_at_idx` and `room_blocks_room_id_starts_at_ends_at_idx`.
- **Appointments, doctors, rooms and working hours** are read with a sequential scan. At this size (a few hundred rows in 8–11 pages) that is the planner's correct choice, not a missing index. With sequential scans turned off, the same queries use `appointments_starts_at_idx` or the GiST indexes of the exclusion constraints.

No index was added.

## Known limit

The appointment queries filter overlap as `starts_at < end AND occupied_until > start`. The B-tree index on `starts_at` can only use the upper bound, so it reads every earlier appointment and filters them out. On the seeded data that meant 139 rows read for 6 results. The cost grows with the clinic's history, not with the size of the day.

It does not matter at the demo's size. When history reaches tens of thousands of visits, there are two remedies:

- add a lower bound `starts_at > start - longest occupancy`, with that maximum enforced by a database `CHECK` (today it is only checked in the app: 480 min visit + 120 min buffer);
- or query with `tstzrange(starts_at, occupied_until) && tstzrange(start, end)`. For availability the GiST indexes of the exclusion constraints already support it; they are partial (blocking statuses only), so the calendar, which shows every status, would need its own GiST index.

Either change needs raw SQL or a migration, so it was left out of this lightweight pass.
