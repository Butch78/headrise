// The gym as the app in the browser sees it, over the same tables as the devices.
import { Clock, Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql"

import type { Action, Gym, Session } from "./api.ts"
import { CUT, LIFTS, onTheBar, plan, raise, withPullUps } from "./nsuns.ts"
import type { Maxes } from "./nsuns.ts"

/** The name that sessions noted in the browser carry. */
const DEVICE = "browser"
/** Sessions a week to aim for, until you say otherwise. */
const GOAL = 2
const SHOWN = 30
const HOUR = 3_600_000
/** How long ago a forgotten session can be. */
const FORGOTTEN = 62 * 24 * HOUR

const setting = Effect.fnUntraced(function* (name: string) {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ value: number }>`SELECT value FROM settings WHERE name = ${name}`
  return row?.value
})

const set = Effect.fnUntraced(function* (name: string, value: number, at: number) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES (${name}, ${value})`
  yield* sql`INSERT OR REPLACE INTO changed (name, at) VALUES (${name}, ${at})`
})

const programme = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const days = yield* setting("gym_days")
  const maxes: Partial<Record<keyof Maxes, number>> = {}
  for (const lift of LIFTS) {
    const [row] = yield* sql<{ max: number }>`
      SELECT max FROM lifts WHERE lift = ${lift} ORDER BY at DESC, rowid DESC LIMIT 1
    `
    if (row !== undefined) {
      maxes[lift] = row.max
    }
  }
  const { bench, squat, deadlift, press } = maxes
  if (
    days === undefined ||
    bench === undefined ||
    squat === undefined ||
    deadlift === undefined ||
    press === undefined
  ) {
    return null
  }
  const [last] = yield* sql<{ workout: string }>`
    SELECT workout FROM gym WHERE workout IS NOT NULL ORDER BY at DESC LIMIT 1
  `
  const all = { bench, squat, deadlift, press }
  return { next: withPullUps(plan(last?.workout ?? null, days, all), (yield* setting("pull_ups")) ?? null), maxes: all }
})

const lastByHand = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ at: number }>`SELECT at FROM gym WHERE source <> 'calendar' ORDER BY at DESC LIMIT 1`
  return row?.at ?? null
})

export const read: Effect.Effect<Gym, SqlError.SqlError, SqlClient.SqlClient> = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  return {
    programme: yield* programme,
    goal: (yield* setting("gym_goal")) ?? GOAL,
    pullUps: (yield* setting("pull_ups")) ?? null,
    sessions: yield* sql<Session>`
      SELECT at, iif(event LIKE 'garmin:%', 'watch', source) AS source, workout, reps FROM gym ORDER BY at DESC LIMIT ${SHOWN}
    `,
    last: yield* lastByHand,
    visits: yield* sql<Gym["visits"][number]>`SELECT arrived, "left" FROM visits ORDER BY arrived DESC LIMIT 5`
  }
})

/** Writes a session, unless another one came after `last` in the meantime. */
const note = Effect.fnUntraced(function* (
  at: number,
  last: number | null,
  workout: { readonly id: string; readonly reps: number } | null
) {
  const sql = yield* SqlClient.SqlClient
  const id = crypto.randomUUID().replaceAll("-", "")
  const written = yield* sql`
    INSERT INTO gym (id, device, at, source, workout, reps)
    SELECT ${id}, ${DEVICE}, ${at}, ${workout ? "plan" : "own"}, ${workout?.id ?? null}, ${workout?.reps ?? null}
    WHERE (SELECT max(at) FROM gym WHERE source <> 'calendar') IS ${last}
    RETURNING id
  `
  if (written.length === 0) {
    return yield* HttpApiError.Conflict.make({})
  }
})

export const act = Effect.fnUntraced(function* (action: Action) {
  const sql = yield* SqlClient.SqlClient
  const at = yield* Clock.currentTimeMillis
  switch (action._tag) {
    case "Done": {
      const now = yield* programme
      if (now === null || now.next.workout !== action.workout) {
        return yield* HttpApiError.Conflict.make({})
      }
      yield* note(at, action.last, { id: action.workout, reps: action.reps })
      const up = raise(action.workout, action.reps, now.next.cut)
      if (up !== null) {
        yield* sql`INSERT INTO lifts (at, lift, max) VALUES (${at}, ${up.lift}, ${now.maxes[up.lift] + up.kg})`
      }
      return up
    }
    case "Own": {
      yield* note(at, action.last, null)
      return null
    }
    case "OwnBefore": {
      if (action.at > at || action.at < at - FORGOTTEN) {
        return yield* HttpApiError.Conflict.make({})
      }
      const id = crypto.randomUUID().replaceAll("-", "")
      // One tap on two devices is one session.
      const written = yield* sql`
        INSERT INTO gym (id, device, at, source)
        SELECT ${id}, ${DEVICE}, ${action.at}, 'own'
        WHERE NOT EXISTS (
          SELECT 1 FROM gym WHERE source = 'own' AND at BETWEEN ${action.at - 2 * HOUR} AND ${action.at + 2 * HOUR}
        )
        RETURNING id
      `
      if (written.length === 0) {
        return yield* HttpApiError.Conflict.make({})
      }
      return null
    }
    case "TakeBack": {
      yield* sql`INSERT OR IGNORE INTO undone (at) SELECT at FROM gym WHERE at = ${action.at} AND source = 'own'`
      yield* sql`DELETE FROM gym WHERE at = ${action.at} AND source = 'own'`
      return null
    }
    case "Undo": {
      if ((yield* lastByHand) !== action.last) {
        return yield* HttpApiError.Conflict.make({})
      }
      yield* sql`INSERT OR IGNORE INTO undone (at) VALUES (${action.last})`
      yield* sql`DELETE FROM lifts WHERE at = ${action.last}`
      yield* sql`DELETE FROM gym WHERE at = ${action.last} AND source <> 'calendar'`
      return null
    }
    case "Start": {
      yield* set("gym_days", action.days, at)
      for (const lift of LIFTS) {
        yield* sql`INSERT INTO lifts (at, lift, max) VALUES (${at}, ${lift}, ${onTheBar(0.9 * action.once[lift])})`
      }
      return null
    }
    case "SetMaxes": {
      const now = yield* programme
      for (const lift of LIFTS.filter((lift) => action.maxes[lift] !== now?.maxes[lift])) {
        yield* sql`INSERT INTO lifts (at, lift, max) VALUES (${at}, ${lift}, ${action.maxes[lift]})`
      }
      return null
    }
    case "SetCut": {
      yield* set("gym_days", action.cut ? CUT : 4, at)
      return null
    }
    case "SetPullUps": {
      // Devices do not hear of it: they only take the settings that they know.
      yield* set("pull_ups", action.most, at)
      return null
    }
    case "SetGoal": {
      yield* set("gym_goal", action.sessions, at)
      return null
    }
  }
})

export * as GymStore from "./gym.ts"
