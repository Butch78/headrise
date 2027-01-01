// Money: the plan for a month, what you put aside, bills, and monthly totals of what you spent.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { Money, MoneyAction } from "./api.ts"

const PAID = 5

export const read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const [pay] = yield* sql<{ amount: number }>`SELECT amount FROM pay`
  const money: Money = {
    pay: pay?.amount ?? null,
    pots: yield* sql<Money["pots"][number]>`
      SELECT id, name, kind, monthly, target, until, before + coalesce((SELECT sum(amount) FROM put_aside WHERE pot = pots.id), 0) AS saved
      FROM pots ORDER BY rowid
    `,
    putAside: yield* sql<Money["putAside"][number]>`SELECT pot, month, amount FROM put_aside ORDER BY month, pot`,
    bills: yield* sql<Money["bills"][number]>`
      SELECT * FROM (SELECT id, name, amount, due, paid FROM bills WHERE paid IS NULL ORDER BY due, rowid)
      UNION ALL
      SELECT * FROM (SELECT id, name, amount, due, paid FROM bills WHERE paid IS NOT NULL ORDER BY paid DESC, rowid DESC LIMIT ${PAID})
    `,
    spending: yield* sql<Money["spending"][number]>`
      SELECT month, kind, sum(amount) AS amount FROM spending GROUP BY month, kind ORDER BY month, amount DESC, kind
    `
  }
  return money
})

export const act = Effect.fnUntraced(function* (action: MoneyAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "SetPay": {
      yield* sql`INSERT OR REPLACE INTO pay (one, amount) VALUES (1, ${action.amount})`
      return
    }
    case "AddPot": {
      yield* sql`
        INSERT OR IGNORE INTO pots (id, name, kind, monthly, target, until, before)
        VALUES (${action.id}, ${action.name}, ${action.kind}, ${action.monthly}, ${action.target}, ${action.until}, ${action.before})
      `
      return
    }
    case "ChangePot": {
      yield* sql`
        UPDATE pots SET name = ${action.name}, monthly = ${action.monthly}, target = ${action.target}, until = ${action.until}
        WHERE id = ${action.id}
      `
      return
    }
    case "RemovePot": {
      yield* sql`DELETE FROM pots WHERE id = ${action.id}`
      yield* sql`DELETE FROM put_aside WHERE pot = ${action.id}`
      return
    }
    case "PutAside": {
      // Once for each month. Again, it replaces what was there.
      yield* action.amount === 0
        ? sql`DELETE FROM put_aside WHERE pot = ${action.pot} AND month = ${action.month}`
        : sql`
          INSERT OR REPLACE INTO put_aside (pot, month, amount)
          SELECT id, ${action.month}, ${action.amount} FROM pots WHERE id = ${action.pot} AND kind = 'saving'
        `
      return
    }
    case "AddBill": {
      yield* sql`INSERT OR IGNORE INTO bills (id, name, amount, due) VALUES (${action.id}, ${action.name}, ${action.amount}, ${action.due})`
      return
    }
    case "MarkBill": {
      yield* sql`UPDATE bills SET paid = ${action.paid} WHERE id = ${action.id}`
      return
    }
    case "RemoveBill": {
      yield* sql`DELETE FROM bills WHERE id = ${action.id}`
      return
    }
    case "KeepSpending": {
      // A month loaded again replaces what this bank had for it.
      const rows = JSON.stringify(action.totals)
      yield* sql`
        DELETE FROM spending WHERE bank = ${action.bank} AND month IN (SELECT value ->> 'month' FROM json_each(${rows}))
      `
      yield* sql`
        INSERT INTO spending (month, bank, kind, amount)
        SELECT value ->> 'month', ${action.bank}, value ->> 'kind', sum(value ->> 'amount') FROM json_each(${rows}) GROUP BY 1, 3
      `
      return
    }
  }
})

export * as MoneyStore from "./money.ts"
