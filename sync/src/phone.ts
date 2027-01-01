// What the Android app around these pages may do. A signed-in browser lets it in, as it does for Claude. Its key opens
// only what is here: it sends the phone's days, and its widgets show today and add water.
import { Clock, Duration, Effect, Layer, Redacted } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { SqlClient } from "effect/sql"

import { TARGET } from "../app/meals.ts"
import { AIM, drunk } from "../app/today.ts"
import { HeadriseApi, PhoneKey } from "./api.ts"
import type { PhoneDay, Screen, Visit } from "./api.ts"
import { digest, random } from "./door.ts"
import { FoodStore } from "./food.ts"
import { WaterStore } from "./water.ts"

/** Each use of the key begins its time again. */
const LASTS = { code: Duration.minutes(5), key: Duration.days(90) } as const

/** Who signs the Android app, so that Chrome shows these pages in it without an address bar. Public, unlike the key. */
const APP = {
  package_name: "cards.fruit.headrise",
  sha256_cert_fingerprints: [
    "39:36:5C:40:39:8B:A7:A6:14:5D:66:1C:F7:7B:59:92:DE:91:E1:F1:CB:A1:2F:32:CE:C7:72:B7:35:D8:5A:A8"
  ]
}

const give = Effect.fnUntraced(function* (kind: keyof typeof LASTS, challenge: string | null) {
  const sql = yield* SqlClient.SqlClient
  const key = (yield* random(32)).toHex()
  const until = (yield* Clock.currentTimeMillis) + Duration.toMillis(LASTS[kind])
  yield* sql`INSERT INTO phone_keys (digest, kind, until, challenge) VALUES (${yield* digest(key)}, ${kind}, ${until}, ${challenge})`
  return key
})

/** A code for the phone that asked with this challenge. */
export const allow = Effect.fnUntraced(function* (challenge: string) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM phone_keys WHERE until < ${yield* Clock.currentTimeMillis}`
  return { code: yield* give("code", challenge) }
})

/** Changes the code into a key, once. Null if it is wrong or old, or if another app caught it. */
export const enter = Effect.fnUntraced(function* (code: string, verifier: string) {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ challenge: string }>`
    DELETE FROM phone_keys WHERE digest = ${yield* digest(code)} AND kind = 'code' AND until >= ${yield* Clock.currentTimeMillis}
    RETURNING challenge
  `
  return row?.challenge === (yield* digest(verifier)) ? { key: yield* give("key", null) } : null
})

export const disconnect = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM phone_keys`
})

const check = Effect.fnUntraced(function* (key: Redacted.Redacted) {
  const sql = yield* SqlClient.SqlClient
  const now = yield* Clock.currentTimeMillis
  const rows = yield* sql`
    UPDATE phone_keys SET until = ${now + Duration.toMillis(LASTS.key)}
    WHERE digest = ${yield* digest(Redacted.value(key))} AND kind = 'key' AND until >= ${now} RETURNING digest
  `
  return rows.length > 0
})

/** Takes over what the phone knows. It always sends whole days, and null where it was not allowed to look. */
export const keep = Effect.fnUntraced(function* (days: ReadonlyArray<PhoneDay>) {
  const sql = yield* SqlClient.SqlClient
  for (const { day, screen, steps, sleep, apps } of days) {
    yield* sql`
      INSERT INTO phone_days (day, screen, steps, sleep) VALUES (${day}, ${screen}, ${steps}, ${sleep})
      ON CONFLICT (day) DO UPDATE SET screen = coalesce(excluded.screen, screen),
        steps = coalesce(excluded.steps, steps), sleep = coalesce(excluded.sleep, sleep)
    `
    if (screen !== null) {
      yield* sql`DELETE FROM app_use WHERE day = ${day}`
      yield* sql`
        INSERT OR REPLACE INTO app_use (day, app, minutes)
        SELECT ${day}, value ->> 'app', value ->> 'minutes' FROM json_each(${JSON.stringify(apps)})
      `
    }
  }
})

/** Sent twice, a visit is still one. */
const visit = Effect.fnUntraced(function* ({ id, arrived, left }: Visit) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`INSERT OR IGNORE INTO visits (id, arrived, "left") VALUES (${id}, ${arrived}, ${left})`
})

/** The week up to a day, and the apps of that day. */
export const read = Effect.fnUntraced(function* (day: string) {
  const sql = yield* SqlClient.SqlClient
  const screen: Screen = {
    connected:
      (yield* sql`SELECT 1 FROM phone_keys WHERE kind = 'key' AND until >= ${yield* Clock.currentTimeMillis} LIMIT 1`)
        .length > 0,
    days: yield* sql<Screen["days"][number]>`
      SELECT day, screen AS minutes FROM phone_days
      WHERE screen IS NOT NULL AND day <= ${day} AND day > date(${day}, '-7 days') ORDER BY day DESC
    `,
    apps: yield* sql<Screen["apps"][number]>`
      SELECT app, minutes FROM app_use WHERE day = ${day} ORDER BY minutes DESC, app
    `
  }
  return screen
})

/** What the widgets show. */
const today = Effect.fnUntraced(function* (day: string) {
  const { eaten, goal } = yield* FoodStore.read(day)
  return {
    protein: Math.round(eaten.reduce((sum, { protein }) => sum + protein, 0)),
    proteinGoal: goal ?? TARGET.protein,
    kcal: Math.round(eaten.reduce((sum, { kcal }) => sum + (kcal ?? 0), 0)),
    kcalGoal: TARGET.kcal,
    water: drunk(yield* WaterStore.read(day)),
    waterGoal: AIM.water
  }
})

const known = Layer.effect(
  PhoneKey,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return {
      key: (respond, { credential }) =>
        Effect.gen(function* () {
          if (!(yield* check(credential).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie))) {
            return yield* HttpApiError.Unauthorized.make({})
          }
          return yield* respond
        })
    }
  })
)

const pairing = HttpApiBuilder.group(
  HeadriseApi,
  "pairing",
  Effect.fnUntraced(function* (handlers) {
    const sql = yield* SqlClient.SqlClient
    return handlers.handle("pair", ({ payload }) =>
      Effect.gen(function* () {
        const key = yield* enter(payload.code, payload.verifier).pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.orDie
        )
        return key ?? (yield* HttpApiError.Forbidden.make({}))
      })
    )
  })
)

const phone = HttpApiBuilder.group(
  HeadriseApi,
  "phone",
  Effect.fnUntraced(function* (handlers) {
    const sql = yield* SqlClient.SqlClient
    return handlers
      .handle("sendDays", ({ payload }) =>
        keep(payload.days).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
      )
      .handle("sendVisit", ({ payload }) =>
        visit(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
      )
      .handle("widget", ({ query }) =>
        today(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
      )
      .handle("widgetDrink", ({ payload }) =>
        WaterStore.act({ _tag: "Drink", ...payload }).pipe(
          Effect.andThen(today(payload.day)),
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.orDie
        )
      )
  })
)

const assetLinks = HttpRouter.use((router) =>
  router.add(
    "GET",
    "/.well-known/assetlinks.json",
    HttpServerResponse.jsonUnsafe([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", ...APP }
      }
    ])
  )
)

export const groups = Layer.mergeAll(pairing, phone).pipe(Layer.provide(known))
export const links = assetLinks

export * as Phone from "./phone.ts"
