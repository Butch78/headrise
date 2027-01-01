// Addresses of your own that the app opens. They are only in your database, not in the code.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

import type { ChatLink } from "./api.ts"

export const read = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const [row] = yield* sql<{ address: ChatLink["address"] }>`SELECT address FROM links WHERE name = 'chat'`
  return { address: row?.address ?? null }
})

export const keep = Effect.fnUntraced(function* ({ address }: ChatLink) {
  const sql = yield* SqlClient.SqlClient
  yield* address === null
    ? sql`DELETE FROM links WHERE name = 'chat'`
    : sql`INSERT OR REPLACE INTO links (name, address) VALUES ('chat', ${address})`
})

export * as LinkStore from "./links.ts"
