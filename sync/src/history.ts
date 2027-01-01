// The history the monitor keeps on this machine.
import { Context, Effect, Layer, Schema } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql"

import { BATCH, Check } from "./api.ts"

export interface Interface {
  readonly unsent: Effect.Effect<ReadonlyArray<Check>, SqlError.SqlError | Schema.SchemaError>
  readonly markSent: (checks: ReadonlyArray<Check>) => Effect.Effect<void, SqlError.SqlError>
}

export class Service extends Context.Service<Service, Interface>()("headrise-sync/history/Service") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const decode = Schema.decodeUnknownEffect(Schema.Array(Check))

    const unsent = Effect.gen(function* () {
      return yield* decode(
        yield* sql`SELECT id, device, at, state, why FROM checks WHERE sent = 0 ORDER BY at LIMIT ${BATCH}`
      )
    }).pipe(Effect.withSpan("History.unsent"))
    const markSent = Effect.fn("History.markSent")(function* (checks: ReadonlyArray<Check>) {
      yield* sql`UPDATE checks SET sent = 1 WHERE id IN ${sql.in(checks.map((check) => check.id))}`
    })
    return Service.of({ unsent, markSent })
  })
)

export * as History from "./history.ts"
