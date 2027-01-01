// What you ate, your protein goal and your weight.
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { Food, FoodAction, FoodDay, Portion } from "./api.ts"

/** SQLite says 1 or 0. In the app, the mark is there or it is not. */
export const marked = <A extends { readonly claude: number }>({ claude, ...row }: A) =>
  claude === 1 ? { ...row, claude: true as const } : row

const USUAL = 12
const WEIGHTS = 8

const goalNow = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ value: number }>`SELECT value FROM settings WHERE name = 'protein_goal'`
  return row?.value ?? null
})

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const [then] = yield* sql<{ goal: number }>`SELECT goal FROM food_days WHERE day = ${day}`
  const food: Food = {
    eaten: (yield* sql<Portion & { id: string; claude: number }>`
      SELECT id, name, protein, kcal, EXISTS (SELECT 1 FROM claude_notes WHERE claude_notes.id = foods.id) AS claude
      FROM foods WHERE day = ${day} ORDER BY at, rowid
    `).map(marked),
    goal: then?.goal ?? (yield* goalNow),
    // The columns beside max(at) come from that newest row, so a corrected portion is the one offered.
    usual: (yield* sql<Portion & { times: number; newest: number }>`
      SELECT name, protein, kcal, count(*) AS times, max(at) AS newest FROM foods
      WHERE day > date(${day}, '-60 days') GROUP BY lower(name) ORDER BY times DESC, newest DESC LIMIT ${USUAL}
    `).map(({ name, protein, kcal }) => ({ name, protein, kcal })),
    weights: (yield* sql<{ day: string; kg: number; claude: number }>`
      SELECT day, kg, EXISTS (
        SELECT 1 FROM claude_notes WHERE kind = 'weight' AND claude_notes.day = body.day AND value = kg
      ) AS claude FROM body ORDER BY day DESC LIMIT ${WEIGHTS}
    `).map(marked)
  }
  return food
})

export const act = Effect.fnUntraced(function* (action: FoodAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "Eat": {
      const { id, day, portion } = action
      const at = yield* Clock.currentTimeMillis
      yield* sql`
        INSERT OR IGNORE INTO foods (id, day, at, name, protein, kcal)
        VALUES (${id}, ${day}, ${at}, ${portion.name}, ${portion.protein}, ${portion.kcal})
      `
      const goal = yield* goalNow
      if (goal !== null) {
        yield* sql`INSERT OR IGNORE INTO food_days (day, goal) VALUES (${day}, ${goal})`
      }
      return
    }
    case "Remove": {
      yield* sql`DELETE FROM foods WHERE id = ${action.id}`
      return
    }
    case "SetGoal": {
      yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES ('protein_goal', ${action.grams})`
      yield* sql`INSERT OR REPLACE INTO food_days (day, goal) VALUES (${action.day}, ${action.grams})`
      return
    }
    case "Weigh": {
      yield* sql`INSERT OR REPLACE INTO body (day, kg) VALUES (${action.day}, ${action.kg})`
      return
    }
  }
})

/** Every day with something noted. */
export const days = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return yield* sql<FoodDay>`
    SELECT day, sum(protein) AS protein, goal FROM foods LEFT JOIN food_days USING (day) GROUP BY day ORDER BY day
  `
})

/** On a device: takes over how the days went, for the points. */
export const keep = Effect.fnUntraced(function* (days: ReadonlyArray<FoodDay>) {
  const sql = yield* SqlClient.SqlClient
  const all = JSON.stringify(days)
  yield* sql`
    INSERT OR REPLACE INTO food_days (day, protein, goal)
    SELECT value ->> 'day', value ->> 'protein', value ->> 'goal' FROM json_each(${all})
  `
  yield* sql`DELETE FROM food_days WHERE day NOT IN (SELECT value ->> 'day' FROM json_each(${all}))`
})

export * as FoodStore from "./food.ts"
