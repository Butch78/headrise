// One reminder a day on the desktop, for German homework and practice.
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { execFile } from "node:child_process"
import { ENOUGH_GERMAN, type GermanNews } from "./api.ts"
import { dayBefore } from "./garmin.ts"

/** After this it is too late to begin. */
const NIGHT = 22

/** What to say now, if anything. */
export const reminder = (
  { homework, hour, answers }: Pick<GermanNews, "homework" | "hour"> & { readonly answers: number },
  now: Date
): string | null => {
  if (now.getHours() < hour || now.getHours() >= NIGHT) return null
  const [today, tomorrow] = [dayBefore(now, 0), dayBefore(now, -1)]
  const soon = homework.filter(({ due }) => due <= tomorrow)
  const left = Math.max(ENOUGH_GERMAN - answers, 0)
  const parts = [
    ...soon.slice(0, 3).map(({ what, due }) =>
      `${what}: ${due < today ? "overdue" : due === today ? "due today" : "due tomorrow"}.`
    ),
    ...(soon.length > 3 ? [`And ${soon.length - 3} more.`] : []),
    ...(left > 0 ? [`${left} ${left === 1 ? "exercise" : "exercises"} left today.`] : [])
  ]
  return parts.length === 0 ? null : parts.join(" ")
}

const notify = (text: string) =>
  Effect.callback<boolean>((done) => {
    // As separate words, so nothing in your homework can be a command.
    execFile("notify-send", ["--app-name=Headrise", "--expire-time=60000", "--", "German", text], (error) => done(Effect.succeed(error === null)))
  })

export const remind = Effect.fnUntraced(function*(now: Date, tell: (text: string) => Effect.Effect<boolean> = notify) {
  const sql = yield* SqlClient.SqlClient
  const today = dayBefore(now, 0)
  const settings = new Map(
    (yield* sql<{ name: string; value: number }>`SELECT name, value FROM settings WHERE name LIKE 'german%'`)
      .map(({ name, value }) => [name, value])
  )
  const hour = settings.get("german_hour")
  const stamp = Number(today.replaceAll("-", ""))
  if (hour === undefined || settings.get("german_told") === stamp) return
  // Somebody who has never opened the page is not learning German.
  const [used] = yield* sql<{ n: number }>`SELECT (SELECT count(*) FROM german_days) + (SELECT count(*) FROM homework) AS n`
  if (used?.n === 0) return
  // Waits until you are back at the desk. Without the camera there is no telling, so it just says it.
  const [look] = yield* sql<{ at: number; state: string }>`SELECT at, state FROM checks ORDER BY at DESC LIMIT 1`
  if (look?.state === "away" && now.getTime() - look.at < 24 * 3600 * 1000) return
  const [practised] = yield* sql<{ answers: number }>`SELECT answers FROM german_days WHERE day = ${today}`
  const homework = yield* sql<GermanNews["homework"][number]>`SELECT what, due FROM homework ORDER BY due, rowid`
  const text = reminder({ homework, hour, answers: practised?.answers ?? 0 }, now)
  if (text !== null && (yield* tell(text))) {
    yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES ('german_told', ${stamp})`
  }
})
