// headrise-sync push   sends new checks to your Worker
// headrise-sync days   shows the last two weeks, from all your devices
// headrise-sync code   prints an address that opens the app in a browser once
// headrise-sync out    signs out every browser
import { NodeRuntime } from "@effect/platform-node"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { Config, Console, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { homedir } from "node:os"
import { History } from "./history.ts"
import { MINUTES } from "./api.ts"
import { authorize, client, push, shareGym } from "./sync.ts"

const url = Config.String("HEADRISE_URL")

const Database = Layer.unwrap(
  Config.String("HEADRISE_HISTORY").pipe(
    Config.withDefault(`${homedir()}/.local/state/headrise/history.db`),
    Effect.map((filename) => SqliteClient.layer({ filename }))
  )
)

const sendNew = Effect.gen(function*() {
  yield* Console.log(`Sent ${yield* push(yield* url)} checks.`)
  yield* shareGym(yield* url)
}).pipe(Effect.provide(History.layer.pipe(Layer.provideMerge(Database))))

// After the #, which browsers keep to themselves, so the code is in nobody's logs.
const code = Effect.gen(function*() {
  const base = yield* url
  const { code } = yield* (yield* client(base)).history.invite()
  yield* Console.log(`${base}/#${code}`)
  yield* Console.error(`It works once, within ${MINUTES} minutes.`)
})

const out = Effect.gen(function*() {
  yield* (yield* client(yield* url)).history.signOutAll()
  yield* Console.log("Every browser is signed out.")
})

const showDays = Effect.gen(function*() {
  const api = yield* client(yield* url)
  const now = new Date()
  const days = yield* api.history.days({
    query: { since: now.getTime() - 14 * 24 * 3600 * 1000, offset: -now.getTimezoneOffset() }
  })
  if (days.length === 0) yield* Console.log("Nothing yet.")
  for (const { day, device, good, seen } of days) {
    yield* Console.log(`${day}  ${String(Math.round((100 * good) / seen)).padStart(3)}% good of ${seen} checks  ${device}`)
  }
})

const program = Effect.gen(function*() {
  switch (process.argv[2]) {
    case "push":
      return yield* sendNew
    case "days":
      return yield* showDays
    case "code":
      return yield* code
    case "out":
      return yield* out
    default:
      yield* Console.error("Say push, days, code or out.")
      process.exitCode = 2
  }
})

program.pipe(
  Effect.provide(authorize(Config.Redacted("HEADRISE_TOKEN"))),
  Effect.provide(FetchHttpClient.layer),
  NodeRuntime.runMain
)
