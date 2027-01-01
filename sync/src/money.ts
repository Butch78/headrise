// Money: what is put aside for a few goals. They are in the table "pots" of migration 0019, whose other tables nothing uses.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import { GoalId } from "./api.ts"
import type { MoneyGoal } from "./api.ts"

/** Only the ones that you have filled in. */
export const read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<MoneyGoal>`SELECT id, before AS saved, target FROM pots WHERE ${sql.in("id", GoalId.literals)}`
})

/** Replaces what was there for each of these. */
export const keep = Effect.fnUntraced(function* (goals: ReadonlyArray<MoneyGoal>) {
  const sql = yield* SqlClient.SqlClient
  const rows = JSON.stringify(goals)
  yield* sql`
    INSERT OR REPLACE INTO pots (id, name, kind, monthly, target, before)
    SELECT value ->> 'id', value ->> 'id', 'saving', 0, value ->> 'target', value ->> 'saved' FROM json_each(${rows})
  `
})

export * as MoneyStore from "./money.ts"
