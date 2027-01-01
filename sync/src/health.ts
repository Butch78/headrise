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
    SELECT day, steps, goal, walks, active, resting, stress, battery, charged FROM health_days ORDER BY day DESC LIMIT 28
  `
})

/** Workouts with weights count as gym sessions. Kept like events from the calendar, which never count
    twice on one day and leave the programme alone. */
export const lifted = Effect.fnUntraced(function* (
  workouts: ReadonlyArray<{ readonly id: number; readonly at: number }>,
  device: string
) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    INSERT INTO gym (id, device, at, source, event)
    SELECT lower(hex(randomblob(16))), ${device}, value ->> 'at', 'calendar', 'garmin:' || (value ->> 'id')
    FROM json_each(${JSON.stringify(workouts)}) WHERE true
    ON CONFLICT (event) DO UPDATE SET at = excluded.at
  `
})

export * as HealthStore from "./health.ts"
