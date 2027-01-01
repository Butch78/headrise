// What the assistant may read of the app. Only reads, and only what is listed here: there is nothing about money
// on purpose, so no question can bring that to the model.
import { Effect, Schema } from "effect"
import { SqlClient } from "effect/sql"

import { drunk } from "../app/today.ts"
import { Adding } from "./added.ts"
import { DayName } from "./api.ts"
import { drinksIn } from "./water.ts"

export const AREAS = ["food", "weight", "water", "health", "gym", "german", "reading", "posture", "people"] as const
/** What Claude may read from outside the app, once you allow it. Without the notes about other people, and no money. */
export const SHARED = [
  "food",
  "weight",
  "water",
  "health",
  "gym",
  "sleep",
  "morning",
  "german",
  "reading",
  "posture",
  "screen",
  "added_by_claude"
] as const
type Area = (typeof AREAS)[number] | (typeof SHARED)[number]
/** Days that one look may span. */
export const SPAN = 92
/** Letters that one look may bring back. More would be slow and dear. */
const MOST = 24_000

export const Look = Schema.Struct({
  areas: Schema.Array(Schema.Literals(AREAS)).check(Schema.isMinLength(1), Schema.isMaxLength(AREAS.length)),
  from: DayName,
  to: DayName
})
export type Look = typeof Look.Type

const between = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000

/** `offset` is your time zone in minutes east of UTC, for what was noted by the clock and not by the day. */
const area = Effect.fnUntraced(function* (name: Area, from: string, to: string, offset: number) {
  const sql = yield* SqlClient.SqlClient
  const day = sql`date(at / 1000 + ${offset * 60}, 'unixepoch')`
  switch (name) {
    case "food": {
      return {
        days: yield* sql`
          SELECT day, sum(protein) AS protein_g, sum(kcal) AS kcal, sum(kcal IS NULL) AS without_kcal, food_days.goal AS protein_goal_g
          FROM foods LEFT JOIN food_days USING (day) WHERE day BETWEEN ${from} AND ${to} GROUP BY day ORDER BY day
        `,
        // Every single thing only for a week. For longer the days say enough.
        eaten:
          between(from, to) < 7
            ? yield* sql`SELECT day, name, protein AS protein_g, kcal FROM foods WHERE day BETWEEN ${from} AND ${to} ORDER BY day, at, rowid`
            : "Ask for at most 7 days to see each thing eaten."
      }
    }
    case "weight": {
      return yield* sql`SELECT day, kg FROM body WHERE day BETWEEN ${from} AND ${to} ORDER BY day`
    }
    case "water": {
      // Counted as on the Today page, by the same code, so that both say the same.
      const range = sql`day BETWEEN ${from} AND ${to}`
      const drinks = yield* sql<{ day: string; id: string; ml: number }>`SELECT day, id, ml FROM drinks WHERE ${range}`
      const foods = yield* sql<{
        day: string
        id: string
        name: string
      }>`SELECT day, id, name FROM foods WHERE ${range}`
      const watch = yield* sql<{ day: string; ml: number }>`SELECT day, ml FROM watch_water WHERE ${range}`
      const days = [...new Set([...drinks, ...foods, ...watch].map(({ day }) => day))].toSorted()
      return days.flatMap((day) => {
        const on = (row: { readonly day: string }) => row.day === day
        const food = drinksIn(foods.filter(on))
        const ml = drunk({ drinks: drinks.filter(on), food, watch: watch.find(on)?.ml ?? null })
        // What was eaten says nothing about whether you drank.
        return ml === 0 && !drinks.some(on) && !watch.some(on)
          ? []
          : [{ day, ml, logged_as_food_ml: food.reduce((sum, drink) => sum + drink.ml, 0) }]
      })
    }
    case "health": {
      return yield* sql`
        SELECT day, steps, walks, active AS active_minutes, resting AS resting_heart_rate, stress, charged AS body_battery_high
        FROM health_days WHERE day BETWEEN ${from} AND ${to} ORDER BY day
      `
    }
    case "gym": {
      return {
        sessions: yield* sql`
          SELECT ${day} AS day, iif(event LIKE 'garmin:%', 'watch', source) AS noted_by, workout, reps AS reps_in_top_set
          FROM gym WHERE ${day} BETWEEN ${from} AND ${to} ORDER BY at
        `,
        // From the phone, which notices it. A visit may belong to a session above, or to one that was never noted.
        visits: yield* sql`
          SELECT date(arrived / 1000 + ${offset * 60}, 'unixepoch') AS day,
            strftime('%H:%M', arrived / 1000 + ${offset * 60}, 'unixepoch') AS arrived, ("left" - arrived) / 60000 AS minutes
          FROM visits WHERE date(arrived / 1000 + ${offset * 60}, 'unixepoch') BETWEEN ${from} AND ${to} ORDER BY visits.arrived
        `,
        training_maxes_kg:
          yield* sql`SELECT ${day} AS day, lift, max FROM lifts WHERE ${day} <= ${to} ORDER BY at, rowid`,
        sessions_a_week_goal:
          (yield* sql<{ value: number }>`SELECT value FROM settings WHERE name = 'gym_goal'`)[0]?.value ?? null
      }
    }
    case "sleep": {
      return yield* sql`SELECT day AS woke_up_on, minutes FROM slept WHERE day BETWEEN ${from} AND ${to} ORDER BY day`
    }
    case "morning": {
      return {
        days_done: (yield* sql<{
          day: string
        }>`SELECT day FROM mornings WHERE day BETWEEN ${from} AND ${to} ORDER BY day`).map((row) => row.day),
        other_steps_done:
          yield* sql`SELECT day, step FROM morning_steps WHERE day BETWEEN ${from} AND ${to} ORDER BY day, rowid`
      }
    }
    case "german": {
      return {
        days_done: (yield* sql<{
          day: string
        }>`SELECT day FROM german_done WHERE day BETWEEN ${from} AND ${to} ORDER BY day`).map((row) => row.day),
        homework:
          yield* sql`SELECT what, due, done AS done_on FROM homework WHERE done IS NULL OR done BETWEEN ${from} AND ${to} ORDER BY due`
      }
    }
    case "reading": {
      return {
        nights: yield* sql`
          SELECT day, title, nights.pages AS pages FROM nights JOIN books ON books.id = book WHERE day BETWEEN ${from} AND ${to} ORDER BY day
        `,
        books: yield* sql`
          SELECT title, pages, before + coalesce((SELECT sum(pages) FROM nights WHERE book = books.id), 0) AS read, started, ended, finished
          FROM books WHERE ended IS NULL OR ended BETWEEN ${from} AND ${to} ORDER BY started
        `
      }
    }
    case "posture": {
      return yield* sql`
        SELECT ${day} AS day, count(*) AS checks, round(100.0 * sum(state = 'good') / count(*)) AS good_percent FROM checks
        WHERE state IN ('good', 'checking', 'slipped') AND ${day} BETWEEN ${from} AND ${to} GROUP BY 1 ORDER BY 1
      `
    }
    case "screen": {
      return {
        days: yield* sql`
          SELECT day, screen AS minutes FROM phone_days WHERE screen IS NOT NULL AND day BETWEEN ${from} AND ${to} ORDER BY day
        `,
        // Each day's apps only for a week, as with food. For longer, the ones that took the most.
        apps:
          between(from, to) < 7
            ? yield* sql`SELECT day, app, minutes FROM app_use WHERE day BETWEEN ${from} AND ${to} ORDER BY day, minutes DESC, app`
            : yield* sql`
                SELECT app, sum(minutes) AS minutes FROM app_use WHERE day BETWEEN ${from} AND ${to}
                GROUP BY app ORDER BY 2 DESC, app LIMIT 20
              `
      }
    }
    case "added_by_claude": {
      // With the ids, which taking something back needs.
      return yield* Adding.during(from, to)
    }
    case "people": {
      // Everyone, whatever the days, and what you noted in them. Long notes are cut, so that many people fit.
      return {
        everyone: yield* sql`
          SELECT name, substr(about, 1, 500) AS about, birthday, born, every AS be_in_touch_every_days, since AS added_on,
            (SELECT max(day) FROM contacts WHERE person = people.id) AS last_in_touch
          FROM people ORDER BY name COLLATE NOCASE, rowid
        `,
        contacts: yield* sql`
          SELECT day, name, substr(note, 1, 500) AS note FROM contacts JOIN people ON people.id = person
          WHERE day BETWEEN ${from} AND ${to} ORDER BY day, contacts.rowid
        `
      }
    }
  }
})

/** The answer as JSON, or what is wrong with the question. */
export const look = Effect.fnUntraced(function* (
  { areas, from, to }: { readonly areas: ReadonlyArray<Area>; readonly from: string; readonly to: string },
  offset: number
) {
  const span = between(from, to)
  if (!(span >= 0 && span < SPAN)) {
    return { ok: false, text: `Ask for 1 to ${SPAN} days, with "from" before "to".` }
  }
  const found: Record<string, unknown> = {}
  for (const name of new Set(areas)) {
    found[name] = yield* area(name, from, to, offset)
  }
  const text = JSON.stringify(found)
  return text.length > MOST
    ? { ok: false, text: "That is too much at once. Ask for fewer days or areas." }
    : { ok: true, text }
})

export * as Lookup from "./lookup.ts"
