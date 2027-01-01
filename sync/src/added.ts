// What Claude adds from outside, once you allow that too. It only ever adds: what is there stays as it is, and it can
// take back nothing but its own.
import { Clock, Effect, Schema } from "effect"
import { SqlClient } from "effect/sql"

import { BOOK_LIMITS, DayName, FOOD_LIMITS, Portion, SLEEP_LIMITS, WATER_LIMITS } from "./api.ts"
import type { Added } from "./api.ts"
import { FoodStore } from "./food.ts"
import { ReadingStore } from "./reading.ts"
import { WaterStore } from "./water.ts"

/** Days back that it may still add something for. */
export const BACK = 31
/** Entries in one go. */
export const MANY = 20
/** Minutes within which the same drink again looks like a mistake. */
const SOON = 10
const SHOWN = 30

const between = ([minimum, maximum]: readonly [number, number]) => Schema.isBetween({ minimum, maximum })
const day = Schema.optionalKey(DayName)
const again = Schema.optionalKey(Schema.Boolean)

export const Entry = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("food"),
    name: Portion.fields.name,
    protein_g: Portion.fields.protein,
    kcal: Schema.Finite.check(between([0, FOOD_LIMITS.kcal])),
    day,
    again
  }),
  Schema.Struct({ kind: Schema.Literal("water"), ml: Schema.Int.check(between(WATER_LIMITS)), day, again }),
  Schema.Struct({ kind: Schema.Literal("weight"), kg: Schema.Finite.check(between(FOOD_LIMITS.kg)), day }),
  Schema.Struct({ kind: Schema.Literal("sleep"), minutes: Schema.Int.check(between(SLEEP_LIMITS)), day }),
  Schema.Struct({
    kind: Schema.Literal("reading"),
    pages: Schema.Int.check(between([1, BOOK_LIMITS.night])),
    day
  })
])
export type Entry = typeof Entry.Type

/** Those that are still as Claude left them, the newest first. */
const standing = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return sql`(
    SELECT id, at, rowid AS nth, kind, day, CASE kind
      WHEN 'food' THEN (SELECT printf('%s, %g g protein, %g kcal', name, protein, kcal) FROM foods WHERE foods.id = claude_notes.id)
      WHEN 'water' THEN (SELECT printf('%d ml of water', ml) FROM drinks WHERE drinks.id = claude_notes.id)
      WHEN 'weight' THEN (SELECT printf('%g kg', kg) FROM body WHERE body.day = claude_notes.day AND kg = value)
      WHEN 'sleep' THEN (SELECT printf('%d h %02d min of sleep', minutes / 60, minutes % 60) FROM sleep WHERE sleep.day = claude_notes.day AND minutes = value)
      WHEN 'reading' THEN (
        SELECT printf('%d pages of %s', nights.pages, title) FROM nights JOIN books ON books.id = nights.book
        WHERE nights.day = claude_notes.day AND nights.book = claude_notes.book AND nights.pages = value
      )
    END AS what FROM claude_notes
  )`
})

export const newest = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<Added>`
    SELECT id, day, what FROM ${yield* standing} WHERE what IS NOT NULL ORDER BY at DESC, nth DESC LIMIT ${SHOWN}
  `
})

export const during = Effect.fnUntraced(function* (from: string, to: string) {
  const sql = yield* SqlClient.SqlClient
  return yield* sql`
    SELECT id, kind, day, what FROM ${yield* standing}
    WHERE what IS NOT NULL AND day BETWEEN ${from} AND ${to} ORDER BY at, nth
  `
})

const mark = Effect.fnUntraced(function* (kind: Entry["kind"], on: string, value: number | null, book: string | null) {
  const sql = yield* SqlClient.SqlClient
  const id = crypto.randomUUID().replaceAll("-", "")
  yield* sql`
    INSERT INTO claude_notes (id, at, kind, day, value, book)
    VALUES (${id}, ${yield* Clock.currentTimeMillis}, ${kind}, ${on}, ${value}, ${book})
  `
  return id
})

const added = (id: string) => ({ added: true, id })
const not = (why: string) => ({ added: false, why })
const TAKEN = "There is one noted for this day already. Claude cannot change it: the person can, in the app."

const addOne = Effect.fnUntraced(function* (entry: Entry, on: string, seen: ReadonlySet<string>) {
  const sql = yield* SqlClient.SqlClient
  switch (entry.kind) {
    case "food": {
      if (entry.again !== true && seen.has(`${on} ${entry.name.toLowerCase()}`)) {
        return not('The same food is noted for this day already. If it was eaten twice, add it with "again": true.')
      }
      const id = yield* mark("food", on, null, null)
      const portion = { name: entry.name, protein: entry.protein_g, kcal: entry.kcal }
      yield* FoodStore.act({ _tag: "Eat", id, day: on, portion })
      return added(id)
    }
    case "water": {
      const since = (yield* Clock.currentTimeMillis) - SOON * 60_000
      const same = yield* sql`SELECT 1 FROM drinks WHERE day = ${on} AND ml = ${entry.ml} AND at > ${since} LIMIT 1`
      if (entry.again !== true && same.length > 0) {
        return not('The same drink was noted a few minutes ago. If it was another one, add it with "again": true.')
      }
      const id = yield* mark("water", on, null, null)
      yield* WaterStore.act({ _tag: "Drink", id, day: on, ml: entry.ml })
      return added(id)
    }
    case "weight": {
      const rows = yield* sql`INSERT OR IGNORE INTO body (day, kg) VALUES (${on}, ${entry.kg}) RETURNING day`
      return rows.length === 0 ? not(TAKEN) : added(yield* mark("weight", on, entry.kg, null))
    }
    case "sleep": {
      const rows = yield* sql`INSERT OR IGNORE INTO sleep (day, minutes) VALUES (${on}, ${entry.minutes}) RETURNING day`
      return rows.length === 0 ? not(TAKEN) : added(yield* mark("sleep", on, entry.minutes, null))
    }
    case "reading": {
      const { current } = yield* ReadingStore.read(on)
      if (current === null) {
        return not("No book is being read. The person can start one in the app.")
      }
      const rows = yield* sql`
        INSERT OR IGNORE INTO nights (day, book, pages) VALUES (${on}, ${current.id}, ${entry.pages}) RETURNING day
      `
      return rows.length === 0 ? not(TAKEN) : added(yield* mark("reading", on, entry.pages, current.id))
    }
  }
})

/** One answer for each entry, in the same order. */
export const add = Effect.fnUntraced(function* (entries: ReadonlyArray<Entry>, today: string) {
  const sql = yield* SqlClient.SqlClient
  const first = new Date(Date.parse(today) - BACK * 86_400_000).toISOString().slice(0, 10)
  // From before this call: two of the same in one call are meant.
  const foods = yield* sql<{ day: string; name: string }>`SELECT day, name FROM foods WHERE day >= ${first}`
  const seen = new Set(foods.map(({ day, name }) => `${day} ${name.toLowerCase()}`))
  const answers = []
  for (const entry of entries) {
    const on = entry.day ?? today
    answers.push(
      on > today || on < first || Number.isNaN(Date.parse(on))
        ? not(`The day has to be from ${first} to ${today}.`)
        : { day: on, ...(yield* addOne(entry, on, seen)) }
    )
  }
  return answers
})

/** Whether it was there, and still Claude's. */
export const takeBack = Effect.fnUntraced(function* (id: string) {
  const sql = yield* SqlClient.SqlClient
  const [note] = yield* sql<{ kind: Entry["kind"]; day: string; value: number | null; book: string | null }>`
    SELECT kind, day, value, book FROM claude_notes WHERE id = ${id}
  `
  if (note === undefined) {
    return false
  }
  const { kind, day, value, book } = note
  const gone = yield* {
    food: sql`DELETE FROM foods WHERE id = ${id} RETURNING 1`,
    water: sql`DELETE FROM drinks WHERE id = ${id} RETURNING 1`,
    weight: sql`DELETE FROM body WHERE day = ${day} AND kg = ${value} RETURNING 1`,
    sleep: sql`DELETE FROM sleep WHERE day = ${day} AND minutes = ${value} RETURNING 1`,
    reading: sql`DELETE FROM nights WHERE day = ${day} AND book = ${book} AND pages = ${value} RETURNING 1`
  }[kind]
  yield* sql`DELETE FROM claude_notes WHERE id = ${id}`
  return gone.length > 0
})

export * as Adding from "./added.ts"
