import { type Config, Effect, Redacted } from "effect"
import { HttpClient } from "effect/http"
import { HttpApiClient, HttpApiMiddleware } from "effect/http-api"
import { Authorized, HeadriseApi } from "./api.ts"
import { History } from "./history.ts"

export const client = (baseUrl: string) =>
  HttpApiClient.make(HeadriseApi, {
    baseUrl,
    // Safe to repeat: the Worker ignores checks it already has.
    transformClient: HttpClient.retryTransient({ times: 3 })
  })

export const authorize = (token: Effect.Effect<Redacted.Redacted, Config.ConfigError>) =>
  HttpApiMiddleware.layerClientSecurity(Authorized, "token", Effect.orDie(token))

/** Sends everything not sent yet, a batch at a time. Returns how many checks went. */
export const push = Effect.fn("Sync.push")(function*(baseUrl: string) {
  const history = yield* History.Service
  const api = yield* client(baseUrl)
  let sent = 0
  while (true) {
    const checks = yield* history.unsent()
    if (checks.length === 0) return sent
    yield* api.history.send({ payload: { checks } })
    yield* history.markSent(checks)
    sent += checks.length
  }
})
