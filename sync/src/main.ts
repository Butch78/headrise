// headrise-sync push   sends new checks to your Worker
// headrise-sync days   shows the last two weeks, from all your devices
// headrise-sync garmin fetches the last weeks from your watch
// headrise-sync code   prints an address that opens the app in a browser once
// headrise-sync out    signs out every browser

import { readFileSync } from "node:fs"
import { homedir } from "node:os"

import { NodeRuntime } from "@effect/platform-node"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { Config, Console, Effect, Layer, Option, Redacted } from "effect"
import { FetchHttpClient } from "effect/http"
import { SqlClient } from "effect/sql"

import { MINUTES } from "./api.ts"
import { GARMIN, open, patiently, recent } from "./garmin.ts"
import { HealthStore } from "./health.ts"
import { History } from "./history.ts"
import { remind } from "./remind.ts"
import { authorize, client, push, shareGym } from "./sync.ts"

const url = Config.String("HEADRISE_URL")

const Database = Layer.unwrap(
  Config.String("HEADRISE_HISTORY").pipe(
    Config.withDefault(`${homedir()}/.local/state/headrise/history.db`),
    Effect.map((filename) => SqliteClient.layer({ filename }))
  )
)

const sendNew = Effect.gen(function* () {
  const shared = yield* Effect.exit(
    Effect.gen(function* () {
      yield* Console.log(`Sent ${yield* push(yield* url)} checks.`)
      yield* shareGym(yield* url)
    })
  )
  // Also without a connection, from what was known last.
  yield* remind(new Date())
  yield* shared
}).pipe(Effect.provide(History.layer.pipe(Layer.provideMerge(Database))))

/** After this long without an answer from Garmin in the Worker, this computer asks by itself again. */
const TRUST = 6 * 3600 * 1000

const fromWatch = Effect.gen(function* () {
  // One reader is enough. If the Worker cannot be reached, this computer still counts your steps.
  const shared = yield* Effect.option(Effect.flatMap(url, shareGym))
  const watched = Option.isSome(shared) ? shared.value.watched : null
  if (watched !== null && Date.now() - watched < TRUST) {
    yield* Console.log(
      `Your app reads the watch by itself, last at ${new Date(watched).toLocaleTimeString("en-GB")}. This computer does not have to.`
    )
    return
  }
  const file = yield* Config.String("HEADRISE_GARMIN_KEY").pipe(
    Config.withDefault(`${homedir()}/.config/headrise/garmin.key`)
  )
  const key = Redacted.make(readFileSync(file, "utf8").trim())
  const base = yield* Config.String("HEADRISE_GARMIN_URL").pipe(Config.withDefault(GARMIN))
  const { days, workouts } = yield* patiently(Effect.flatMap(open(key, base), (read) => recent(read, new Date())))
  // First here, for the points, so they count even if the Worker cannot be reached.
  yield* HealthStore.keep(days)
  const sql = yield* SqlClient.SqlClient
  const [device] = yield* sql<{ name: string }>`SELECT name FROM device`
  yield* HealthStore.lifted(workouts, device?.name ?? "watch")
  yield* Console.log(`Your watch knows ${days.length} of the last 28 days.`)
  if (days.some(({ water }) => (water ?? 0) > 0)) {
    yield* Console.log("It also knows what you drank.")
  }
  yield* (yield* client(yield* url)).history.watch({ payload: { days } })
  yield* shareGym(yield* url)
}).pipe(Effect.provide(Database))

// After the #, which browsers keep to themselves, so the code is in nobody's logs.
const code = Effect.gen(function* () {
  const base = yield* url
  const { code } = yield* (yield* client(base)).history.invite()
  yield* Console.log(`${base}/#${code}`)
  yield* Console.error(`It works once, within ${MINUTES} minutes.`)
})

const out = Effect.gen(function* () {
  yield* (yield* client(yield* url)).history.signOutAll()
  yield* Console.log("Every browser is signed out.")
})

const showDays = Effect.gen(function* () {
  const api = yield* client(yield* url)
  const now = new Date()
  const days = yield* api.history.days({
    query: { since: now.getTime() - 14 * 24 * 3600 * 1000, offset: -now.getTimezoneOffset() }
  })
  if (days.length === 0) {
    yield* Console.log("Nothing yet.")
  }
  for (const { day, device, good, seen } of days) {
    yield* Console.log(
      `${day}  ${String(Math.round((100 * good) / seen)).padStart(3)}% good of ${seen} checks  ${device}`
    )
  }
})

const program = Effect.gen(function* () {
  switch (process.argv[2]) {
    case "push": {
      return yield* sendNew
    }
    case "days": {
      return yield* showDays
    }
    case "garmin": {
      return yield* fromWatch
    }
    case "code": {
      return yield* code
    }
    case "out": {
      return yield* out
    }
    default: {
      yield* Console.error("Say push, days, garmin, code or out.")
      process.exitCode = 2
    }
  }
})

program.pipe(Effect.provide([authorize(Config.Redacted("HEADRISE_TOKEN")), FetchHttpClient.layer]), NodeRuntime.runMain)
