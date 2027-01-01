// How long you slept, noted by hand. Garmin gave this app no nights when it was asked.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { Sleep } from "./api.ts"

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const nights = yield* sql<{ day: string; minutes: number; claude: number }>`
    SELECT day, minutes, EXISTS (
      SELECT 1 FROM claude_notes WHERE kind = 'sleep' AND claude_notes.day = sleep.day AND value = minutes
    ) AS claude FROM sleep WHERE day <= ${day} AND day > date(${day}, '-7 days')
  `
  const last = nights.find((night) => night.day === day)
  const sleep: Sleep = {
    minutes: last?.minutes ?? null,
    ...(last?.claude === 1 ? { claude: true } : {}),
    week:
      nights.length === 0
        ? null
        : {
            nights: nights.length,
            average: Math.round(nights.reduce((sum, { minutes }) => sum + minutes, 0) / nights.length)
          }
  }
  return sleep
})

/** Noted again, it replaces what was there. Null takes it back. */
export const note = Effect.fnUntraced(function* ({
  day,
  minutes
}: {
  readonly day: string
  readonly minutes: number | null
}) {
  const sql = yield* SqlClient.SqlClient
  yield* minutes === null
    ? sql`DELETE FROM sleep WHERE day = ${day}`
    : sql`INSERT OR REPLACE INTO sleep (day, minutes) VALUES (${day}, ${minutes})`
})

export * as SleepStore from "./sleep.ts"
