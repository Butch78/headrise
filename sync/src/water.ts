// What you drank: noted in the app as water or as food, or on your watch.
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"

import { MEALS } from "../app/meals.ts"
import type { HealthDay, Water, WaterAction } from "./api.ts"

const ML = { ml: 1, cl: 10, dl: 100, l: 1000 } as const
/** Less is an ingredient, such as oil, and more a typing mistake. */
const [LEAST, MOST] = [100, 3000] as const
const SIZE = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|l)\b/iu
/** Only at the end or before "with", so that a coffee cake is no drink. */
const CUP = /(?:coffee|kaffee|latte|latte macchiato|cappuccino|flat white|americano|tea|tee)(?:\s+(?:with|mit)\s.*)?$/iu
/** A cup that says no size, in ml. */
const USUAL_CUP = 200
/** Drinks that do not name their size. The iced coffee is the 200 ml of milk and the coffee in it. */
const KNOWN = new Map([
  ["Iced coffee with milk", 250],
  ...Object.values(MEALS).flatMap((meals) =>
    meals.flatMap(({ name, grams }) => (grams.drink === undefined ? [] : [[name, grams.drink] as const]))
  )
])

/** How much of a food is a drink, by its name. 0 if it is none. Milk and coffee count in full, as in the European advice. */
export const mlOf = (name: string): number => {
  const known = KNOWN.get(name)
  if (known !== undefined) {
    return known
  }
  const [, number, unit] = SIZE.exec(name) ?? []
  if (number === undefined || unit === undefined) {
    return CUP.test(name.trim()) ? USUAL_CUP : 0
  }
  // The pattern lets only these units through.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const ml = Math.round(Number(number.replace(",", ".")) * ML[unit.toLowerCase() as keyof typeof ML])
  return ml >= LEAST && ml <= MOST ? ml : 0
}

/** The drinks among what is noted as food. */
export const drinksIn = (foods: ReadonlyArray<{ readonly id: string; readonly name: string }>): Water["food"] =>
  foods.flatMap(({ id, name }) => {
    const ml = mlOf(name)
    return ml === 0 ? [] : [{ id, name, ml }]
  })

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const [watch] = yield* sql<{ ml: number }>`SELECT ml FROM watch_water WHERE day = ${day}`
  const water: Water = {
    drinks: yield* sql<Water["drinks"][number]>`SELECT id, ml FROM drinks WHERE day = ${day} ORDER BY at, rowid`,
    food: drinksIn(
      yield* sql<{ id: string; name: string }>`
      SELECT id, name FROM foods WHERE day = ${day} ORDER BY at, rowid
    `
    ),
    watch: watch?.ml ?? null
  }
  return water
})

export const act = Effect.fnUntraced(function* (action: WaterAction) {
  const sql = yield* SqlClient.SqlClient
  switch (action._tag) {
    case "Drink": {
      const at = yield* Clock.currentTimeMillis
      yield* sql`INSERT OR IGNORE INTO drinks (id, day, at, ml) VALUES (${action.id}, ${action.day}, ${at}, ${action.ml})`
      return
    }
    case "Remove": {
      yield* sql`DELETE FROM drinks WHERE id = ${action.id}`
      return
    }
  }
})

/** Takes over what the watch knows. A day that it says nothing about stays as it was. */
export const keep = Effect.fnUntraced(function* (days: ReadonlyArray<HealthDay>) {
  const sql = yield* SqlClient.SqlClient
  const known = days.flatMap(({ day, water }) => (typeof water === "number" ? [{ day, ml: water }] : []))
  yield* sql`
    INSERT OR REPLACE INTO watch_water (day, ml) SELECT value ->> 'day', value ->> 'ml' FROM json_each(${JSON.stringify(known)})
  `
})

export * as WaterStore from "./water.ts"
