// The days that your watch recorded, over the same table on the device and in the Worker.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { HealthDay } from "./api.ts"

export const keep = Effect.fnUntraced(function* (days: ReadonlyArray<HealthDay>) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    INSERT OR REPLACE INTO health (day, steps, goal, walks, active, resting, stress, battery, charged)
    SELECT value ->> 'day', value ->> 'steps', value ->> 'goal', value ->> 'walks', value ->> 'active',
      value ->> 'resting', value ->> 'stress', value ->> 'battery', value ->> 'charged'
    FROM json_each(${JSON.stringify(days)})
  `
})

export const read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<HealthDay>`
    SELECT day, steps, goal, walks, active, resting, stress, battery, charged FROM health ORDER BY day DESC LIMIT 28
  `
})

/** Workouts with weights count as gym sessions. Kept like events from the calendar, which never count
    twice on one day and leave the programme alone. */
export const lifted = Effect.fnUntraced(function* (
  workouts: ReadonlyArray<{ readonly id: number; readonly at: number }>
) {
  const sql = yield* SqlClient.SqlClient
  const [device] = yield* sql<{ name: string }>`SELECT name FROM device`
  for (const { id, at } of workouts) {
    yield* sql`
      INSERT INTO gym (id, device, at, source, event)
      VALUES (${crypto.randomUUID().replaceAll("-", "")}, ${device?.name ?? "watch"}, ${at}, 'calendar', ${`garmin:${id}`})
      ON CONFLICT (event) DO UPDATE SET at = excluded.at
    `
  }
})

export * as HealthStore from "./health.ts"
