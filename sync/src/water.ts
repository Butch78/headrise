// What you drank: noted in the app, or on your watch.
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { HealthDay, Water, WaterAction } from "./api.ts"

export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const [watch] = yield* sql<{ ml: number }>`SELECT ml FROM watch_water WHERE day = ${day}`
  const water: Water = {
    drinks: yield* sql<Water["drinks"][number]>`SELECT id, ml FROM drinks WHERE day = ${day} ORDER BY at, rowid`,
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
