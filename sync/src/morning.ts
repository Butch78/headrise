// The short routine after getting up: on which days you did it.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  return { done: (yield* sql`SELECT day FROM mornings WHERE day = ${day}`).length > 0 }
})

export const mark = Effect.fnUntraced(function* ({ day, done }: { readonly day: string; readonly done: boolean }) {
  const sql = yield* SqlClient.SqlClient
  if (done) yield* sql`INSERT OR IGNORE INTO mornings (day) VALUES (${day})`
  else yield* sql`DELETE FROM mornings WHERE day = ${day}`
})

export * as MorningStore from "./morning.ts"
