// German: when to prompt you, whether you did some today, and homework.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { German, GermanAction, GermanNews } from "./api.ts"

const hourNow = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ value: number }>`SELECT value FROM settings WHERE name = 'german_hour'`
  return row?.value ?? null
})

const setHour = Effect.fnUntraced(function* (hour: number | null) {
  const sql = yield* SqlClient.SqlClient
  yield* hour === null
    ? sql`DELETE FROM settings WHERE name = 'german_hour'`
    : sql`INSERT OR REPLACE INTO settings (name, value) VALUES ('german_hour', ${hour})`
})

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const german: German = {
    done: (yield* sql`SELECT day FROM german_done WHERE day = ${day}`).length > 0,
    homework: (yield* sql<{ id: string; what: string; due: string; done: string | null }>`
      SELECT id, what, due, done FROM homework WHERE done IS NULL OR done > date(${day}, '-7 days') ORDER BY due, rowid
    `).map((task) => ({ ...task, done: task.done !== null })),
    hour: yield* hourNow
  }
  return german
})

export const act = Effect.fnUntraced(function* (action: GermanAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "MarkDay": {
      yield* action.done
        ? sql`INSERT OR IGNORE INTO german_done (day) VALUES (${action.day})`
        : sql`DELETE FROM german_done WHERE day = ${action.day}`
      return
    }
    case "AddHomework": {
      yield* sql`INSERT OR IGNORE INTO homework (id, what, due) VALUES (${action.id}, ${action.what}, ${action.due})`
      return
    }
    case "MarkHomework": {
      yield* sql`UPDATE homework SET done = ${action.done ? action.day : null} WHERE id = ${action.id}`
      return
    }
    case "RemoveHomework": {
      yield* sql`DELETE FROM homework WHERE id = ${action.id}`
      return
    }
    case "SetHour": {
      yield* setHour(action.hour)
      return
    }
  }
})

/** What devices need to know, for the points and the prompt. */
export const news = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const german: GermanNews = {
    days: yield* sql<GermanNews["days"][number]>`
      SELECT day, sum(done) AS done, sum(homework) AS homework FROM (
        SELECT day, 1 AS done, 0 AS homework FROM german_done
        UNION ALL SELECT done, 0, 1 FROM homework WHERE done IS NOT NULL
      ) GROUP BY day ORDER BY day
    `,
    homework: yield* sql<
      GermanNews["homework"][number]
    >`SELECT what, due FROM homework WHERE done IS NULL ORDER BY due, rowid`,
    hour: yield* hourNow
  }
  return german
})

/** On a device: takes that over. */
export const keep = Effect.fnUntraced(
  function* ({ days, homework, hour }: GermanNews) {
    const sql = yield* SqlClient.SqlClient
    yield* sql`DELETE FROM german`
    yield* sql`
    INSERT INTO german (day, done, homework)
    SELECT value ->> 'day', value ->> 'done', value ->> 'homework' FROM json_each(${JSON.stringify(days)})
  `
    yield* sql`DELETE FROM homework`
    yield* sql`
    INSERT INTO homework (what, due) SELECT value ->> 'what', value ->> 'due' FROM json_each(${JSON.stringify(homework)})
  `
    yield* setHour(hour)
  },
  (effect) => Effect.flatMap(SqlClient.SqlClient, (sql) => sql.withTransaction(effect))
)

export * as GermanStore from "./german.ts"
