// Reminders on your phone: at most three a day, and none when there is nothing to do.
import { Clock, Effect, Redacted } from "effect"
import { SqlClient } from "effect/sql"

import { dayName } from "../app/day.ts"
import { TARGET } from "../app/meals.ts"
import { birthdays, dueNow } from "../app/people.ts"
import { behind } from "../app/today.ts"
import type { Behind, Day } from "../app/today.ts"
import { NUDGES } from "./api.ts"
import type { Device, Nudge, NudgeAction, Nudges, Quiet } from "./api.ts"
import { digest } from "./door.ts"
import { FoodStore } from "./food.ts"
import { GermanStore } from "./german.ts"
import { PeopleStore } from "./people.ts"
import { send, signer } from "./push.ts"
import type { Message, Post } from "./push.ts"
import { ReadingStore } from "./reading.ts"
import { WaterStore } from "./water.ts"

const ZONE = "Europe/Zurich"
export const QUIET: Quiet = { from: 21 * 60, to: 7 * 60 + 30 }

/** The only times that something may be said, and what about. Moved to the end of the quiet hours if that is within `LATE`. */
export const TIMES = [
  { name: "morning", at: 8 * 60, title: "Good morning", about: ["reading", "weight"] },
  { name: "afternoon", at: 14 * 60, title: "Halfway through the day", about: ["food", "people"] },
  { name: "evening", at: 18 * 60, title: "This evening", about: ["food", "german"] }
] as const satisfies ReadonlyArray<{ name: string; at: number; title: string; about: ReadonlyArray<Nudge> }>
/** Minutes after which it is too late to say it. */
const LATE = 180
/** Days until it speaks again of the same people. */
const AGAIN = 7

/** The clock where you are, wherever the Worker runs. */
export const clock = (now: number) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value])
  )
  return {
    day: `${parts["year"]}-${parts["month"]}-${parts["day"]}`,
    minute: Number(parts["hour"]) * 60 + Number(parts["minute"])
  }
}

export const isQuiet = ({ from, to }: Quiet, minute: number) =>
  from <= to ? minute >= from && minute < to : minute >= from || minute < to

/** Whose turn it is, if any. */
export const timeFor = (quiet: Quiet, minute: number) =>
  isQuiet(quiet, minute) ? undefined : TIMES.find(({ at }) => minute >= at && minute < at + LATE)

/** For each thing that can be behind: its switch, its words and its page. Others may see your locked screen, so there
    are no names, homework, titles, weights or money in them. */
const WORDS: Record<
  string,
  { readonly nudge: Nudge; readonly page: string; readonly says: (behind: Behind) => string }
> = {
  Reading: { nudge: "reading", page: "/reading", says: () => "Note last night's pages." },
  Weight: { nudge: "weight", page: "/food", says: () => "Weigh yourself before breakfast." },
  Water: { nudge: "food", page: "/", says: ({ says }) => `Water: ${says}` },
  Protein: { nudge: "food", page: "/food", says: ({ says }) => `Protein: ${says}` },
  Homework: { nudge: "german", page: "/german", says: () => "Homework is due." },
  German: { nudge: "german", page: "/german", says: () => "No German yet today." },
  Birthday: { nudge: "people", page: "/people", says: () => "Someone you know has their birthday today." },
  "Keep in touch": { nudge: "people", page: "/people", says: () => "It is time to get in touch with someone." }
}

/** Null if there is nothing to say. */
export const message = (time: (typeof TIMES)[number], day: Day, on: ReadonlyArray<Nudge>): Message | null => {
  const said = behind(day).flatMap((one) => {
    const words = WORDS[one.what]
    return words !== undefined && on.includes(words.nudge) && (time.about as ReadonlyArray<Nudge>).includes(words.nudge)
      ? [{ page: words.page, text: words.says(one) }]
      : []
  })
  if (said.length === 0) {
    return null
  }
  const pages = new Set(said.map(({ page }) => page))
  return {
    title: time.title,
    body: said.map(({ text }) => text).join("\n"),
    page: pages.size === 1 ? (said[0]?.page ?? "/") : "/",
    tag: "reminder"
  }
}

const settings = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ name: string; value: number }>`SELECT name, value FROM settings WHERE name LIKE 'nudge_%'`
  const set = new Map(rows.map(({ name, value }) => [name, value]))
  return {
    on: NUDGES.filter((nudge) => set.get(`nudge_${nudge}`) !== 0),
    quiet: { from: set.get("nudge_quiet_from") ?? QUIET.from, to: set.get("nudge_quiet_to") ?? QUIET.to }
  }
})

const keep = Effect.fnUntraced(function* (name: string, value: number) {
  const sql = yield* SqlClient.SqlClient
  yield* sql`INSERT OR REPLACE INTO settings (name, value) VALUES (${`nudge_${name}`}, ${value})`
})

const visitorOf = (cookie: Redacted.Redacted) => digest(Redacted.value(cookie))

export const read = Effect.fnUntraced(function* (cookie: Redacted.Redacted, token: Redacted.Redacted) {
  const sql = yield* SqlClient.SqlClient
  const nudges: Nudges = {
    here: (yield* sql`SELECT endpoint FROM push_devices WHERE visitor = ${yield* visitorOf(cookie)}`).length > 0,
    key: (yield* Effect.promise(() => signer(token))).key,
    ...(yield* settings)
  }
  return nudges
})

export const act = Effect.fnUntraced(function* (cookie: Redacted.Redacted, action: NudgeAction) {
  const sql = yield* SqlClient.SqlClient
  const visitor = yield* visitorOf(cookie)
  switch (action._tag) {
    case "TurnOn": {
      const { endpoint, p256dh, auth } = action.device
      const now = yield* Clock.currentTimeMillis
      yield* sql`INSERT OR REPLACE INTO push_devices (endpoint, p256dh, auth, visitor, since) VALUES (${endpoint}, ${p256dh}, ${auth}, ${visitor}, ${now})`
      // A browser has one address at a time.
      yield* sql`DELETE FROM push_devices WHERE visitor = ${visitor} AND endpoint <> ${endpoint}`
      return
    }
    case "TurnOff": {
      yield* sql`DELETE FROM push_devices WHERE visitor = ${visitor}`
      return
    }
    case "Choose": {
      yield* keep(action.nudge, action.on ? 1 : 0)
      return
    }
    case "KeepQuiet": {
      yield* keep("quiet_from", action.quiet.from)
      yield* keep("quiet_to", action.quiet.to)
      return
    }
  }
})

const tell = Effect.fnUntraced(function* (
  token: Redacted.Redacted,
  device: Device,
  message: Message,
  now: number,
  post: Post
) {
  const sql = yield* SqlClient.SqlClient
  const said = yield* send(token, device, message, now, post)
  if (said === "gone") {
    yield* sql`DELETE FROM push_devices WHERE endpoint = ${device.endpoint}`
  }
  return said
})

/** Sends one now to the browser that asks, also in the quiet hours. */
export const attempt = Effect.fnUntraced(function* (cookie: Redacted.Redacted, token: Redacted.Redacted, post: Post) {
  const sql = yield* SqlClient.SqlClient
  const now = yield* Clock.currentTimeMillis
  const [device] =
    yield* sql<Device>`SELECT endpoint, p256dh, auth FROM push_devices WHERE visitor = ${yield* visitorOf(cookie)}`
  if (device === undefined) {
    return { said: "gone" as const }
  }
  const message = {
    title: "Headrise can reach you",
    body: "This is what a reminder looks like.",
    page: "/reminders",
    tag: "test"
  }
  return { said: yield* tell(token, device, message, now, post) }
})

/** The day as the Today page sees it, without what no reminder is about. */
const today = Effect.fnUntraced(function* (name: string, minute: number) {
  const sql = yield* SqlClient.SqlClient
  const before = dayName(new Date(`${name}T12:00:00`), 1)
  const food = yield* FoodStore.read(name)
  const water = yield* WaterStore.read(name)
  const german = yield* GermanStore.read(name)
  const night = yield* ReadingStore.read(before)
  const people = yield* PeopleStore.read
  const lately = yield* sql`SELECT day FROM nudged WHERE what = 'people' AND day > date(${name}, ${`-${AGAIN} days`})`
  const day: Day = {
    hour: minute / 60,
    protein: { value: food.eaten.reduce((sum, { protein }) => sum + protein, 0), goal: food.goal ?? TARGET.protein },
    kcal: null,
    water: Math.max(
      water.drinks.reduce((sum, { ml }) => sum + ml, 0),
      water.watch ?? 0
    ),
    steps: null,
    // It can only be made up for at night, so no reminder is about it.
    slept: null,
    // The hour that you chose is for the desktop.
    german: {
      done: german.done,
      hour: null,
      due: german.homework.filter(({ done, due }) => !done && due <= name).map(({ what }) => what)
    },
    read: night.current === null && night.noted.length === 0 ? null : night.noted.length > 0,
    gym: { week: 0, goal: 0, left: 7 },
    weighed: food.weights[0]?.day === name,
    people: {
      birthdays: birthdays(people, name, 0)
        .filter(({ person }) => person.last !== name)
        .map(({ person }) => person.name),
      due: lately.length > 0 ? [] : dueNow(people, name).map(({ name }) => name)
    }
  }
  return day
})

/** Whether this is the first time, so that two runs at once cannot both say it. */
const first = Effect.fnUntraced(function* (day: string, what: string) {
  const sql = yield* SqlClient.SqlClient
  return (yield* sql`INSERT OR IGNORE INTO nudged (day, what) VALUES (${day}, ${what}) RETURNING what`).length > 0
})

/** Runs every quarter of an hour. Each time of day is looked at once, so being behind an hour later says nothing. */
export const look = Effect.fnUntraced(function* (token: Redacted.Redacted, now: number, post: Post) {
  const sql = yield* SqlClient.SqlClient
  const { day, minute } = clock(now)
  const { on, quiet } = yield* settings
  const time = timeFor(quiet, minute)
  if (time === undefined) {
    return
  }
  const devices = yield* sql<Device>`
    SELECT endpoint, p256dh, auth FROM push_devices JOIN visitors ON digest = visitor WHERE until >= ${now}
  `
  if (devices.length === 0 || !(yield* first(day, time.name))) {
    return
  }
  yield* sql`DELETE FROM nudged WHERE day < date(${day}, '-30 days')`
  const facts = yield* today(day, minute)
  const said = message(time, facts, on)
  if (said === null) {
    return
  }
  if (
    (facts.people?.due.length ?? 0) > 0 &&
    on.includes("people") &&
    (time.about as ReadonlyArray<Nudge>).includes("people")
  ) {
    yield* first(day, "people")
  }
  yield* Effect.forEach(devices, (device) => tell(token, device, said, now, post), { concurrency: 4, discard: true })
})

export * as NudgeStore from "./nudges.ts"
