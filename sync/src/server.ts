// The API over any SQLite-like database: D1 when deployed, a local file in the tests.
import { Effect, Layer, Redacted, Schema } from "effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { SqlClient } from "effect/sql"

import { Adding } from "./added.ts"
import { Authorized, cookie, Day, HeadriseApi, SignedIn } from "./api.ts"
import { ChatStore } from "./chat.ts"
import type { Assistant } from "./chat.ts"
import { Claude } from "./claude.ts"
import { digest, Door } from "./door.ts"
import { FoodStore } from "./food.ts"
import { GermanStore } from "./german.ts"
import { GymStore } from "./gym.ts"
import { HealthStore } from "./health.ts"
import { LinkStore } from "./links.ts"
import { MoneyStore } from "./money.ts"
import { MorningStore } from "./morning.ts"
import { NudgeStore } from "./nudges.ts"
import { PeopleStore } from "./people.ts"
import { Phone } from "./phone.ts"
import { Podcast } from "./podcast.ts"
import { post } from "./push.ts"
import type { Post } from "./push.ts"
import { ReadingStore } from "./reading.ts"
import { Records } from "./records.ts"
import { SleepStore } from "./sleep.ts"
import { WatchStore } from "./watch.ts"
import { WaterStore } from "./water.ts"

/** Compares digests in full, so the time taken says nothing about the token. */
const same = Effect.fnUntraced(function* (a: string, b: string) {
  const [x, y] = yield* Effect.all([digest(a), digest(b)], { concurrency: 1 })
  // Hex digits, all of them compared whatever the first ones say.
  // oxlint-disable-next-line eslint/no-bitwise, typescript/no-misused-spread, unicorn/prefer-code-point
  return [...x].reduce((diff, letter, i) => diff | (letter.charCodeAt(0) ^ y.charCodeAt(i)), 0) === 0
})

const authorized = (token: Redacted.Redacted) =>
  Layer.succeed(Authorized, {
    token: (respond, { credential }) =>
      Effect.gen(function* () {
        if (!(yield* same(Redacted.value(credential), Redacted.value(token)))) {
          return yield* HttpApiError.Unauthorized.make({})
        }
        return yield* respond
      })
  })

const giveCookie = (key: Redacted.Redacted) =>
  HttpApiBuilder.securitySetCookie(cookie, key, { path: "/", sameSite: "strict", maxAge: Door.STAY })

const signedIn = Layer.effect(
  SignedIn,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return {
      cookie: (respond, { credential }) =>
        Effect.gen(function* () {
          const { known, renew } = yield* Door.check(credential).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.orDie
          )
          if (!known) {
            return yield* HttpApiError.Unauthorized.make({})
          }
          if (renew) {
            yield* giveCookie(credential)
          }
          return yield* respond
        })
    }
  })
)

const history = HttpApiBuilder.group(
  HeadriseApi,
  "history",
  Effect.fnUntraced(function* (handlers) {
    const sql = yield* SqlClient.SqlClient
    const decodeDays = Schema.decodeUnknownEffect(Schema.Array(Day))

    return handlers
      .handle("send", ({ payload }) =>
        // One JSON parameter: D1 allows 100 parameters per query. Rows sent twice are ignored.
        sql`
          INSERT OR IGNORE INTO checks (id, device, at, state, why)
          SELECT value ->> 'id', value ->> 'device', value ->> 'at', value ->> 'state', value ->> 'why'
          FROM json_each(${JSON.stringify(payload.checks)})
        `.pipe(Effect.as({ received: payload.checks.length }), Effect.orDie)
      )
      .handle("days", ({ query }) =>
        sql`
          SELECT date(at / 1000 + ${query.offset * 60}, 'unixepoch') AS day, device,
            count(*) AS seen, sum(state = 'good') AS good
          FROM checks
          WHERE at >= ${query.since} AND state IN ('good', 'checking', 'slipped')
          GROUP BY 1, 2 ORDER BY 1, 2
        `.pipe(Effect.flatMap(decodeDays), Effect.orDie)
      )
      .handle("gym", ({ payload }) =>
        Records.merge(payload).pipe(
          Effect.andThen(Records.move(payload)),
          Effect.andThen(
            Effect.all(
              [Records.all, FoodStore.days, GermanStore.news, ReadingStore.days, WatchStore.last, HealthStore.read],
              {
                concurrency: 1
              }
            )
          ),
          Effect.map(([records, food, learning, reading, at, days]) => ({
            ...records,
            food,
            learning,
            reading,
            ...(at === null ? {} : { watch: { at, days } })
          })),
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.orDie
        )
      )
      .handle("watch", ({ payload }) =>
        HealthStore.keep(payload.days).pipe(
          Effect.andThen(WaterStore.keep(payload.days)),
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.orDie
        )
      )
      .handle("invite", () => code(sql))
      .handle("signOutAll", () =>
        Door.everyoneLeaves.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
      )
  })
)

const code = (sql: SqlClient.SqlClient) =>
  Door.makeCode.pipe(
    Effect.map((code) => ({ code })),
    Effect.provideService(SqlClient.SqlClient, sql),
    Effect.orDie
  )

const door = HttpApiBuilder.group(
  HeadriseApi,
  "door",
  Effect.fnUntraced(function* (handlers) {
    const sql = yield* SqlClient.SqlClient
    return handlers.handle("signIn", ({ payload }) =>
      Effect.gen(function* () {
        const key = yield* Door.enter(payload.code).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        if (key === null) {
          return yield* HttpApiError.Forbidden.make({})
        }
        yield* giveCookie(key)
      })
    )
  })
)

const app = (token: Redacted.Redacted, assistant: Assistant, send: Post) =>
  HttpApiBuilder.group(
    HeadriseApi,
    "app",
    Effect.fnUntraced(function* (handlers) {
      const sql = yield* SqlClient.SqlClient
      const http = yield* HttpClient.HttpClient
      return handlers
        .handle("read", () => GymStore.read.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie))
        .handle("act", ({ payload }) =>
          GymStore.act(payload).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.catchTag("SqlError", Effect.die)
          )
        )
        .handle("readFood", ({ query }) =>
          FoodStore.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("eat", ({ payload }) =>
          FoodStore.act(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readHealth", () =>
          HealthStore.read.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readGerman", ({ query }) =>
          GermanStore.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("learn", ({ payload }) =>
          GermanStore.act(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readReading", ({ query }) =>
          ReadingStore.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("noteReading", ({ payload }) =>
          ReadingStore.act(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readPodcast", () =>
          Podcast.read.pipe(Effect.provideService(HttpClient.HttpClient, http), Effect.orDie)
        )
        .handle("readSleep", ({ query }) =>
          SleepStore.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("noteSleep", ({ payload }) =>
          SleepStore.note(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readMorning", ({ query }) =>
          MorningStore.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("markMorning", ({ payload }) =>
          MorningStore.mark(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readWater", ({ query }) =>
          WaterStore.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("drink", ({ payload }) =>
          WaterStore.act(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readPeople", () =>
          PeopleStore.read.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readPerson", ({ query }) =>
          PeopleStore.readOne(query.id).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("notePeople", ({ payload }) =>
          PeopleStore.act(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readMoney", () => MoneyStore.read.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie))
        .handle("manageMoney", ({ payload }) =>
          MoneyStore.keep(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readChat", () =>
          ChatStore.read(assistant).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("ask", ({ payload }) =>
          ChatStore.ask(assistant, payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("tidyChat", ({ payload }) =>
          ChatStore.act(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readChatLink", () =>
          LinkStore.read.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("keepChatLink", ({ payload }) =>
          LinkStore.keep(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readNudges", () =>
          Effect.flatMap(HttpApiBuilder.securityDecode(cookie), (key) => NudgeStore.read(key, token)).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.orDie
          )
        )
        .handle("setNudges", ({ payload }) =>
          Effect.flatMap(HttpApiBuilder.securityDecode(cookie), (key) => NudgeStore.act(key, payload)).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.orDie
          )
        )
        .handle("tryNudge", () =>
          Effect.flatMap(HttpApiBuilder.securityDecode(cookie), (key) => NudgeStore.attempt(key, token, send)).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.orDie
          )
        )
        .handle("readClaude", () =>
          Claude.connected.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("allowClaude", ({ payload }) =>
          Effect.flatMap(Claude.origin, (here) => Claude.allow(payload, here)).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
            Effect.orDie
          )
        )
        .handle("undoClaude", ({ payload }) =>
          Adding.takeBack(payload.id).pipe(Effect.asVoid, Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("stopClaude", () =>
          Claude.disconnect.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("readScreen", ({ query }) =>
          Phone.read(query.day).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("allowPhone", ({ payload }) =>
          Phone.allow(payload.challenge).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
        )
        .handle("stopPhone", () => Phone.disconnect.pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie))
        .handle("addDevice", () => code(sql))
        .handle("signOut", () =>
          Effect.gen(function* () {
            const key = yield* HttpApiBuilder.securityDecode(cookie)
            yield* Door.leave(key).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie)
            yield* HttpApiBuilder.securitySetCookie(cookie, "", { path: "/", sameSite: "strict", maxAge: 0 })
          })
        )
    })
  )

const NOBODY: Assistant = { key: null }

export const layer = (
  token: Redacted.Redacted,
  assistant: Assistant = NOBODY,
  send: Post = post,
  web: Layer.Layer<HttpClient.HttpClient> = FetchHttpClient.layer
) =>
  HttpApiBuilder.layer(HeadriseApi).pipe(
    Layer.provide([history, door, app(token, assistant, send).pipe(Layer.provide(web)), Phone.groups]),
    Layer.provide([authorized(token), signedIn]),
    Layer.merge(Claude.layer),
    Layer.merge(Phone.links)
  )
