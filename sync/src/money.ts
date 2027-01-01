// Money: the bills that you still have to pay. Migration 0019 made tables for a plan and spending too, which nothing uses now.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { Bill, MoneyAction } from "./api.ts"

/** The next one to pay first. */
export const read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<Bill>`SELECT id, name, amount, due FROM bills WHERE paid IS NULL ORDER BY due, rowid`
})

export const act = Effect.fnUntraced(function* (action: MoneyAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "AddBill": {
      yield* sql`INSERT OR IGNORE INTO bills (id, name, amount, due) VALUES (${action.id}, ${action.name}, ${action.amount}, ${action.due})`
      return
    }
    case "MarkBill": {
      yield* sql`UPDATE bills SET paid = ${action.paid} WHERE id = ${action.id}`
      return
    }
  }
})

export * as MoneyStore from "./money.ts"
