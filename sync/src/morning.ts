// The morning: on which days you did the exercises, and the steps that are noted nowhere else.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { MorningMark, MorningStep } from "./api.ts"

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  return {
    done: (yield* sql`SELECT day FROM mornings WHERE day = ${day}`).length > 0,
    steps: (yield* sql<{
      step: MorningStep
    }>`SELECT step FROM morning_steps WHERE day = ${day} ORDER BY rowid`).map(({ step }) => step)
  }
})

/** Without a step it is the exercises. */
export const mark = Effect.fnUntraced(function* ({ day, done, step }: MorningMark) {
  const sql = yield* SqlClient.SqlClient
  if (step === undefined) {
    yield* done
      ? sql`INSERT OR IGNORE INTO mornings (day) VALUES (${day})`
      : sql`DELETE FROM mornings WHERE day = ${day}`
    return
  }
  yield* done
    ? sql`INSERT OR IGNORE INTO morning_steps (day, step) VALUES (${day}, ${step})`
    : sql`DELETE FROM morning_steps WHERE day = ${day} AND step = ${step}`
})

export * as MorningStore from "./morning.ts"
