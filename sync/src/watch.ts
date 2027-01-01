// Reads your watch's days from Garmin in the Worker, so that no computer of yours has to be on.
import { Effect, Redacted } from "effect"
import { SqlClient } from "effect/sql"

import type { GarminError } from "./garmin.ts"
import { GARMIN, open, recent } from "./garmin.ts"
import { HealthStore } from "./health.ts"
import { clock } from "./nudges.ts"
import { WaterStore } from "./water.ts"

/** Garmin is often too busy on the full hour. The second time only reads if the first did not work. */
export const WHEN = "17,47 * * * *"
/** Long enough to skip the next time, and short enough not to skip the one after. */
const PAUSE = 45 * 60_000

const keep = Effect.fnUntraced(function* (name: string, value: number) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES (${name}, ${value})`
})

const setting = Effect.fnUntraced(function* (name: string) {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ value: number }>`SELECT value FROM settings WHERE name = ${name}`
  return row?.value ?? null
})

/** When the Worker last read your watch by itself. Null if it never did. */
export const last = setting("garmin_read")

/** Whether a refused key or a request to slow down makes trying again soon pointless. */
const final = ({ status }: GarminError) => status === 401 || status === 403 || status === 429

export const look = Effect.fnUntraced(function* (key: Redacted.Redacted | null, now: number, base: string = GARMIN) {
  const secret = key === null ? "" : Redacted.value(key).trim()
  if (secret === "" || now < ((yield* setting("garmin_next")) ?? 0)) {
    return
  }
  const read = yield* open(Redacted.make(secret), base).pipe(
    // The Worker's clock is UTC, and your day is not.
    Effect.flatMap((ask) => recent(ask, new Date(`${clock(now).day}T12:00:00`))),
    Effect.tapError((error) => (final(error) ? keep("garmin_next", now + PAUSE) : Effect.void))
  )
  yield* HealthStore.keep(read.days)
  yield* WaterStore.keep(read.days)
  yield* HealthStore.lifted(read.workouts, "watch")
  yield* keep("garmin_next", now + PAUSE)
  yield* keep("garmin_read", now)
  yield* Effect.log(`Your watch knows ${read.days.length} of the last 28 days.`)
})

export * as WatchStore from "./watch.ts"
