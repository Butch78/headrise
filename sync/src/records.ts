// Puts the gym records of a device and the Worker together. Both run this on the same tables.
import { Effect, Schema } from "effect"
import { SqlClient } from "effect/sql"

import { GymRecords } from "./api.ts"

const decode = Schema.decodeUnknownEffect(GymRecords)

export const all = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* decode({
    gym: yield* sql`SELECT id, device, at, source, workout, reps, event FROM gym`,
    lifts: yield* sql`SELECT at, lift, max FROM lifts ORDER BY at, rowid`,
    settings: yield* sql`
      SELECT name, value, coalesce(at, 0) AS at FROM settings LEFT JOIN changed USING (name)
      WHERE name IN ('gym_days', 'gym_goal')
    `,
    undone: (yield* sql<{ at: number }>`SELECT at FROM undone`).map((row) => row.at)
  })
})

/** Every step can run again without harm, because D1 has no transactions to hold them together. */
export const merge = Effect.fnUntraced(function* (theirs: GymRecords) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`INSERT OR IGNORE INTO undone SELECT value FROM json_each(${JSON.stringify(theirs.undone)})`
  yield* sql`
    INSERT OR IGNORE INTO gym (id, device, at, source, workout, reps, event)
    SELECT value ->> 'id', value ->> 'device', value ->> 'at', value ->> 'source', value ->> 'workout',
      value ->> 'reps', value ->> 'event'
    FROM json_each(${JSON.stringify(theirs.gym)})
  `
  yield* sql`
    INSERT INTO lifts (at, lift, max)
    SELECT value ->> 'at', value ->> 'lift', value ->> 'max' FROM json_each(${JSON.stringify(theirs.lifts)})
    WHERE NOT EXISTS (SELECT 1 FROM lifts WHERE at = value ->> 'at' AND lift = value ->> 'lift' AND max = value ->> 'max')
  `
  yield* sql`DELETE FROM lifts WHERE at IN (SELECT at FROM undone)`
  yield* sql`DELETE FROM gym WHERE source <> 'calendar' AND at IN (SELECT at FROM undone)`
  // The newer choice counts. One from before the choices had a time is the oldest.
  for (const { name, value, at } of theirs.settings) {
    yield* sql`
      INSERT OR REPLACE INTO settings (name, value) SELECT ${name}, ${value}
      WHERE ${at} > coalesce((SELECT at FROM changed WHERE name = ${name}), (SELECT 0 FROM settings WHERE name = ${name}), -1)
    `
    yield* sql`
      INSERT OR REPLACE INTO changed (name, at) SELECT ${name}, ${at}
      WHERE ${at} > coalesce((SELECT at FROM changed WHERE name = ${name}), -1)
    `
  }
})

/** Events in the calendar can move. The device that reads the calendar knows best. */
export const move = Effect.fnUntraced(function* (theirs: GymRecords) {
  const sql = yield* SqlClient.SqlClient
  const events = theirs.gym.filter((row) => row.event !== null)
  yield* sql`
    UPDATE gym SET at = moved.value ->> 'at' FROM json_each(${JSON.stringify(events)}) AS moved
    WHERE gym.event = moved.value ->> 'event' AND gym.at <> moved.value ->> 'at'
  `
})

export * as Records from "./records.ts"
