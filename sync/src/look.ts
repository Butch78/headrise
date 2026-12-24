// Shows which fields your Garmin fills in, by name only. Reads the key from its file.
import { NodeRuntime } from "@effect/platform-node"
import { Console, Effect, Redacted } from "effect"
import { FetchHttpClient } from "effect/http"
import { readFileSync } from "node:fs"
import { GARMIN, open, outline } from "./garmin.ts"

const day = (now: Date, ago: number) => {
  const then = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${then.getFullYear()}-${two(then.getMonth() + 1)}-${two(then.getDate())}`
}
const ACTIVITIES = "/activitylist-service/activities/search/activities?start=0&limit=20"

/** The four weeks up to a day. */
const parts = (last: Date): Record<string, string> => {
  const [from, to] = [day(last, 27), day(last, 0)]
  return {
    steps: `/usersummary-service/stats/steps/daily/${from}/${to}`,
    days: `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`,
    nights: `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`,
    stress: `/usersummary-service/stats/stress/daily/${from}/${to}`,
    battery: `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${day(last, 6)}&endDate=${to}`,
    heart: `/wellness-service/wellness/dailyHeartRate?date=${to}`,
    weight: `/weight-service/weight/range/${from}/${to}?includeAll=true`
  }
}

/** When the newest activity was. The watch was worn then, which it may not have been lately. */
const newest = (activities: unknown): Date => {
  const times = (Array.isArray(activities) ? activities : [])
    .map((activity) => new Date(String(activity?.startTimeLocal).replace(" ", "T")))
    .filter((time) => !Number.isNaN(time.getTime()))
  return times.length === 0 ? new Date() : new Date(Math.max(...times.map((time) => time.getTime())))
}

Effect.gen(function*() {
  const key = Redacted.make(readFileSync(process.argv[2]!, "utf8").trim())
  const read = yield* open(key, process.env.HEADRISE_GARMIN_URL ?? GARMIN)
  if (process.argv[3] === "try") return
  const last = newest(yield* read(ACTIVITIES))
  yield* Console.log("The four weeks up to your newest activity:")
  for (const [name, path] of Object.entries(parts(last))) {
    const lines = yield* read(path).pipe(
      Effect.map(outline),
      // One part that the watch or the key does not have should not hide the others.
      Effect.catch((error) => Effect.succeed([error.message]))
    )
    yield* Console.log([`== ${name}`, ...lines].join("\n"))
    yield* Effect.sleep("400 millis")
  }
}).pipe(
  Effect.catchTag("GarminError", (error) =>
    Console.error(error.message).pipe(Effect.andThen(Effect.sync(() => { process.exitCode = 1 })))),
  Effect.provide(FetchHttpClient.layer),
  NodeRuntime.runMain
)
