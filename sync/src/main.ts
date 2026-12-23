// headrise-sync push   sends new checks to your Worker
// headrise-sync days   shows the last two weeks, from all your devices
import { NodeRuntime } from "@effect/platform-node"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { Config, Console, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { homedir } from "node:os"
import { History } from "./history.ts"
import { authorize, client, push } from "./sync.ts"

const url = Config.String("HEADRISE_URL")

const Database = Layer.unwrap(
  Config.String("HEADRISE_HISTORY").pipe(
    Config.withDefault(`${homedir()}/.local/state/headrise/history.db`),
    Effect.map((filename) => SqliteClient.layer({ filename }))
  )
)

const sendNew = Effect.gen(function*() {
  yield* Console.log(`Sent ${yield* push(yield* url)} checks.`)
}).pipe(Effect.provide(History.layer.pipe(Layer.provide(Database))))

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
    default:
      yield* Console.error("Say push or days.")
      process.exitCode = 2
  }
})

program.pipe(
  Effect.provide(authorize(Config.Redacted("HEADRISE_TOKEN"))),
  Effect.provide(FetchHttpClient.layer),
  NodeRuntime.runMain
)
