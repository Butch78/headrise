// Who may open the app: a code from your own computer lets a browser in once, and a cookie keeps it in.
import { Clock, Duration, Effect, Redacted } from "effect"
import { SqlClient } from "effect/sql"

import { MINUTES } from "./api.ts"

export const digest = (text: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).pipe(
    Effect.map((bytes) => new Uint8Array(bytes).toHex())
  )

/** How long a browser stays signed in after you last used it. */
export const STAY = Duration.days(90)

// Without letters and digits that look alike. 32 of them, so every random byte counts evenly.
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
export const random = (bytes: number) => Effect.sync(() => crypto.getRandomValues(new Uint8Array(bytes)))

/** People may type it in small letters, and with or without the dash. */
const plain = (code: string) => code.toUpperCase().replaceAll(/[^A-Z0-9]/gu, "")

export const makeCode = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const now = yield* Clock.currentTimeMillis
  const code = Array.from(yield* random(8), (byte) => LETTERS[byte % LETTERS.length]).join("")
  yield* sql`DELETE FROM codes WHERE until < ${now}`
  yield* sql`DELETE FROM visitors WHERE until < ${now}`
  yield* sql`INSERT INTO codes (digest, until) VALUES (${yield* digest(code)}, ${now + MINUTES * 60_000})`
  return `${code.slice(0, 4)}-${code.slice(4)}`
})

/** Uses up the code. Returns what the cookie has to hold, or null if the code is wrong or old. */
export const enter = Effect.fnUntraced(function* (code: string) {
  const sql = yield* SqlClient.SqlClient
  const now = yield* Clock.currentTimeMillis
  const used =
    yield* sql`DELETE FROM codes WHERE digest = ${yield* digest(plain(code))} AND until >= ${now} RETURNING digest`
  if (used.length === 0) {
    return null
  }
  const key = (yield* random(32)).toHex()
  yield* sql`INSERT INTO visitors (digest, until) VALUES (${yield* digest(key)}, ${now + Duration.toMillis(STAY)})`
  return Redacted.make(key)
})

/** Whether this cookie is good, and whether it is time to give it more days. */
export const check = Effect.fnUntraced(function* (key: Redacted.Redacted) {
  const sql = yield* SqlClient.SqlClient
  const now = yield* Clock.currentTimeMillis
  const id = yield* digest(Redacted.value(key))
  const [row] = yield* sql<{ until: number }>`SELECT until FROM visitors WHERE digest = ${id} AND until >= ${now}`
  if (row === undefined) {
    return { known: false, renew: false }
  }
  const until = now + Duration.toMillis(STAY)
  const renew = until - row.until > Duration.toMillis(Duration.days(1))
  if (renew) {
    yield* sql`UPDATE visitors SET until = ${until} WHERE digest = ${id}`
  }
  return { known: true, renew }
})

export const leave = Effect.fnUntraced(function* (key: Redacted.Redacted) {
  const sql = yield* SqlClient.SqlClient
  const id = yield* digest(Redacted.value(key))
  yield* sql`DELETE FROM push_devices WHERE visitor = ${id}`
  yield* sql`DELETE FROM visitors WHERE digest = ${id}`
})

export const everyoneLeaves = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DELETE FROM push_devices`
  yield* sql`DELETE FROM visitors`
  yield* sql`DELETE FROM codes`
  yield* sql`DELETE FROM claude_keys`
  yield* sql`DELETE FROM phone_keys`
})

export * as Door from "./door.ts"
