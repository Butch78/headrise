// German: exercises that come back before you forget them, and homework.
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"
import type { German, GermanAction, GermanNews } from "./api.ts"

/** Days until an exercise comes back, by how often in a row you knew it. */
export const WAIT = [0, 1, 3, 7, 14, 30, 60] as const
/** When to remind you, until you say otherwise. */
const HOUR = 17

const hourNow = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ value: number }>`SELECT value FROM settings WHERE name = 'german_hour'`
  return row?.value ?? HOUR
})

export const read = Effect.fnUntraced(function*(day: string) {
  const sql = yield* SqlClient.SqlClient
  const [today] = yield* sql<{ answers: number }>`SELECT answers FROM german_days WHERE day = ${day}`
  const german: German = {
    answers: today?.answers ?? 0,
    learned: yield* sql<German["learned"][number]>`SELECT card, box, due FROM learned`,
    words: yield* sql<German["words"][number]>`SELECT id, de, en FROM words ORDER BY at DESC, rowid`,
    homework: (yield* sql<{ id: string; what: string; due: string; done: string | null }>`
      SELECT id, what, due, done FROM homework WHERE done IS NULL OR done > date(${day}, '-7 days') ORDER BY due, rowid
    `).map((task) => ({ ...task, done: task.done !== null })),
    hour: yield* hourNow
  }
  return german
})

export const act = Effect.fnUntraced(function*(action: GermanAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "Answer": {
      const { card, day, right } = action
      // Counted from what the page showed, so sending it twice does not move it twice.
      const box = right ? Math.min(action.box + 1, WAIT.length - 1) : 0
      yield* sql`
        INSERT OR REPLACE INTO learned (card, box, due) VALUES (${card}, ${box}, date(${day}, ${`+${WAIT[box]} days`}))
      `
      yield* sql`
        INSERT INTO german_days (day, answers) VALUES (${day}, 1) ON CONFLICT (day) DO UPDATE SET answers = answers + 1
      `
      return
    }
    case "AddWords": {
      const at = yield* Clock.currentTimeMillis
      yield* sql`
        INSERT INTO words (id, at, de, en)
        SELECT value ->> 'id', ${at}, value ->> 'de', value ->> 'en' FROM json_each(${JSON.stringify(action.words)})
        WHERE true ON CONFLICT DO UPDATE SET en = excluded.en
      `
      return
    }
    case "RemoveWord":
      yield* sql`DELETE FROM words WHERE id = ${action.id}`
      yield* sql`DELETE FROM learned WHERE card = ${action.id}`
      return
    case "AddHomework":
      yield* sql`INSERT OR IGNORE INTO homework (id, what, due) VALUES (${action.id}, ${action.what}, ${action.due})`
      return
    case "MarkHomework":
      yield* sql`UPDATE homework SET done = ${action.done ? action.day : null} WHERE id = ${action.id}`
      return
    case "RemoveHomework":
      yield* sql`DELETE FROM homework WHERE id = ${action.id}`
      return
    case "SetHour":
      yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES ('german_hour', ${action.hour})`
      return
  }
})

/** What devices need to know, for the points and the reminder. */
export const news = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const german: GermanNews = {
    days: yield* sql<GermanNews["days"][number]>`
      SELECT day, sum(answers) AS answers, sum(homework) AS homework FROM (
        SELECT day, answers, 0 AS homework FROM german_days
        UNION ALL SELECT done, 0, 1 FROM homework WHERE done IS NOT NULL
      ) GROUP BY day ORDER BY day
    `,
    homework: yield* sql<GermanNews["homework"][number]>`SELECT what, due FROM homework WHERE done IS NULL ORDER BY due, rowid`,
    hour: yield* hourNow
  }
  return german
})

/** On a device: takes that over. */
export const keep = Effect.fnUntraced(function*({ days, homework, hour }: GermanNews) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM german_days`
  yield* sql`
    INSERT INTO german_days (day, answers, homework)
    SELECT value ->> 'day', value ->> 'answers', value ->> 'homework' FROM json_each(${JSON.stringify(days)})
  `
  yield* sql`DELETE FROM homework`
  yield* sql`
    INSERT INTO homework (what, due) SELECT value ->> 'what', value ->> 'due' FROM json_each(${JSON.stringify(homework)})
  `
  yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES ('german_hour', ${hour})`
}, (effect) => Effect.flatMap(SqlClient.SqlClient, (sql) => sql.withTransaction(effect)))

export * as GermanStore from "./german.ts"
