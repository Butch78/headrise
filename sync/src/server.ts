// The API over any SQLite-like database: D1 when deployed, a local file in the tests.
import { Effect, Layer, Redacted, Schema } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { SqlClient } from "effect/sql"
import { Authorized, Day, HeadriseApi } from "./api.ts"

const digest = (text: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).pipe(
    Effect.map((bytes) => new Uint8Array(bytes))
  )

/** Compares digests in full, so the time taken says nothing about the token. */
const same = Effect.fnUntraced(function*(a: string, b: string) {
  const [x, y] = yield* Effect.all([digest(a), digest(b)])
  return x.reduce((diff, byte, i) => diff | (byte ^ (y[i] ?? 0)), 0) === 0
})

const authorized = (token: Redacted.Redacted) =>
  Layer.succeed(Authorized, {
    token: (respond, { credential }) =>
      Effect.gen(function*() {
        if (!(yield* same(Redacted.value(credential), Redacted.value(token)))) {
          return yield* Effect.fail(new HttpApiError.Unauthorized({}))
        }
        return yield* respond
      })
  })

const history = HttpApiBuilder.group(
  HeadriseApi,
  "history",
  Effect.fnUntraced(function*(handlers) {
    const sql = yield* SqlClient.SqlClient
    const decodeDays = Schema.decodeUnknownEffect(Schema.Array(Day))

    return handlers
      .handle("send", ({ payload }) =>
        // One JSON parameter: D1 allows 100 parameters per query. Rows sent twice are ignored.
        sql`
          INSERT OR IGNORE INTO checks (id, device, at, state, why)
          SELECT value ->> 'id', value ->> 'device', value ->> 'at', value ->> 'state', value ->> 'why'
          FROM json_each(${JSON.stringify(payload.checks)})
        `.pipe(Effect.as({ received: payload.checks.length }), Effect.orDie))
      .handle("days", ({ query }) =>
        sql`
          SELECT date(at / 1000 + ${query.offset * 60}, 'unixepoch') AS day, device,
            count(*) AS seen, sum(state = 'good') AS good
          FROM checks
          WHERE at >= ${query.since} AND state IN ('good', 'checking', 'slipped')
          GROUP BY 1, 2 ORDER BY 1, 2
        `.pipe(Effect.flatMap(decodeDays), Effect.orDie))
  })
)

export const layer = (token: Redacted.Redacted) =>
  HttpApiBuilder.layer(HeadriseApi).pipe(Layer.provide(history), Layer.provide(authorized(token)))
