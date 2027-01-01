import { Effect } from "effect"
import type { Config, Redacted } from "effect"
import { HttpClient } from "effect/http"
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api"

import { Authorized, HeadriseApi } from "./api.ts"
import { FoodStore } from "./food.ts"
import { GermanStore } from "./german.ts"
import { HealthStore } from "./health.ts"
import { History } from "./history.ts"
import { ReadingStore } from "./reading.ts"
import { Records } from "./records.ts"

export const client = (baseUrl: string) =>
  HttpApiClient.make(HeadriseApi, {
    baseUrl,
    // Safe to repeat: the Worker ignores checks it already has.
    transformClient: HttpClient.retryTransient({ times: 3 })
  })

export const authorize = (token: Effect.Effect<Redacted.Redacted, Config.ConfigError>) =>
  HttpApiMiddleware.layerClientSecurity(Authorized, "token", Effect.orDie(token))

/** Sends everything not sent yet, a batch at a time. Returns how many checks went. */
export const push = Effect.fn("Sync.push")(function* (baseUrl: string) {
  const history = yield* History.Service
  const api = yield* client(baseUrl)
  let sent = 0
  while (true) {
    const checks = yield* history.unsent
    if (checks.length === 0) {
      return sent
    }
    yield* api.history.send({ payload: { checks } })
    yield* history.markSent(checks)
    sent += checks.length
  }
})

/** Puts the gym records of this device and everybody else's together. */
export const shareGym = Effect.fn("Sync.shareGym")(function* (baseUrl: string) {
  const api = yield* client(baseUrl)
  const everybody = yield* api.history.gym({ payload: yield* Records.all })
  yield* Records.merge(everybody)
  if (everybody.food !== undefined) {
    yield* FoodStore.keep(everybody.food)
  }
  if (everybody.learning !== undefined) {
    yield* GermanStore.keep(everybody.learning)
  }
  if (everybody.reading !== undefined) {
    yield* ReadingStore.keep(everybody.reading)
  }
  if (everybody.watch !== undefined) {
    yield* HealthStore.keep(everybody.watch.days)
  }
  return { watched: everybody.watch?.at ?? null }
})
