import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

import { NodeHttpServer } from "@effect/platform-node"
import { SqliteClient } from "@effect/sql-sqlite-node"
import { expect, it } from "@effect/vitest"
import { Context, Effect, Layer, Redacted } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse, HttpRouter } from "effect/http"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"

import { CHAT_LIMIT } from "../src/api.ts"
import type { Assistant } from "../src/chat.ts"
import { HealthStore } from "../src/health.ts"
import { History } from "../src/history.ts"
import { Lookup } from "../src/lookup.ts"
import { plan, raise } from "../src/nsuns.ts"
import type { WorkoutId } from "../src/nsuns.ts"
import { NudgeStore } from "../src/nudges.ts"
import { encrypt, signer } from "../src/push.ts"
import type { Post } from "../src/push.ts"
import { remind } from "../src/remind.ts"
import * as Server from "../src/server.ts"
import { authorize, client, push, shareGym } from "../src/sync.ts"
import { WatchStore } from "../src/watch.ts"
import nsuns from "./nsuns.json" with { type: "json" }

/** Rows of SQLite have no prototype, which toStrictEqual takes for a difference. */
const plain = <A>(rows: A): A => structuredClone(rows)

const token = Redacted.make("right")
const folder = mkdtempSync(path.join(tmpdir(), "headrise-sync-"))

const database = (name: string, ...schemas: ReadonlyArray<string>) => {
  const filename = path.join(folder, name)
  const db = new DatabaseSync(filename)
  for (const schema of schemas) {
    db.exec(readFileSync(new URL(schema, import.meta.url), "utf8"))
  }
  db.close()
  return SqliteClient.layer({ filename })
}

/** The Worker's code on a real local port, over its real tables. */
const server = (name: string, assistant?: Assistant, post?: Post, web?: Layer.Layer<HttpClient.HttpClient>) =>
  HttpRouter.serve(Server.layer(token, assistant, post, web), { disableLogger: true }).pipe(
    Layer.provide(
      database(
        name,
        "../migrations/0001_checks.sql",
        "../migrations/0002_gym.sql",
        "../migrations/0003_food.sql",
        "../migrations/0004_health.sql",
        "../migrations/0005_german.sql",
        "../migrations/0006_only_prompts.sql",
        "../migrations/0007_reading.sql",
        "../migrations/0008_water.sql",
        "../migrations/0009_people.sql",
        "../migrations/0010_chat.sql",
        "../migrations/0011_push.sql",
        "../migrations/0012_sleep.sql",
        "../migrations/0013_morning.sql",
        "../migrations/0014_claude.sql",
        "../migrations/0015_claude_adds.sql",
        "../migrations/0016_phone.sql",
        "../migrations/0017_visits.sql",
        "../migrations/0018_links.sql",
        "../migrations/0019_money.sql",
        "../migrations/0020_morning_steps.sql"
      )
    ),
    Layer.provideMerge(NodeHttpServer.layerTest)
  )

const id = (n: number) => n.toString(16).padStart(32, "0")
const midnight = Date.UTC(2026, 11, 23)

/** A device's history, in the tables the monitor makes. */
const device = (name: string, count: number, from = 0) => {
  const local = database(`${name}.db`, "../../core/src/history.sql")
  const filled = Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      for (let n = 0; n < count; n++) {
        yield* sql`INSERT INTO checks (id, device, at, state, why) VALUES
        (${id(from + n)}, ${name}, ${midnight + n * 60_000}, ${n % 4 === 0 ? "slipped" : "good"}, ${"it's low"})`
      }
    })
  )
  return Layer.mergeAll(History.layer, filled).pipe(Layer.provideMerge(local))
}

const days = Effect.gen(function* () {
  return yield* (yield* client("")).history.days({ query: { since: 0, offset: 60 } })
})

it.effect("sends each check once, from several devices", () =>
  Effect.gen(function* () {
    const laptop = device("laptop", 450)
    yield* Effect.gen(function* () {
      expect(yield* push("")).toBe(450)
      expect(yield* push("")).toBe(0)
    }).pipe(Effect.provide(laptop))
    expect(yield* push("").pipe(Effect.provide(device("desk", 8, 1000)))).toBe(8)
    expect(yield* days).toStrictEqual([
      { day: "2026-12-23", device: "desk", seen: 8, good: 6 },
      { day: "2026-12-23", device: "laptop", seen: 450, good: 337 }
    ])
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("a")]))
)

it.effect("ignores checks it already has", () =>
  Effect.gen(function* () {
    const api = yield* client("")
    const check = { id: id(1), device: "laptop", at: midnight, state: "good" as const, why: "" }
    yield* api.history.send({ payload: { checks: [check] } })
    yield* api.history.send({ payload: { checks: [check, { ...check, id: id(2) }] } })
    expect((yield* days)[0]?.seen).toBe(2)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("b")]))
)

it.effect("keeps checks for later when the token is wrong", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(push(""))
    expect(error._tag).toBe("Unauthorized")
    expect(yield* (yield* History.Service).unsent).toHaveLength(3)
  }).pipe(
    Effect.provide(device("stranger", 3)),
    Effect.provide([authorize(Effect.succeed(Redacted.make("wrong"))), server("c")])
  )
)

it.effect("turns away bad requests", () =>
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    const status = (request: HttpClientRequest.HttpClientRequest) =>
      http.execute(request).pipe(Effect.map((response) => response.status))
    const post = (body: unknown) =>
      HttpClientRequest.post("/checks").pipe(
        HttpClientRequest.bearerToken("right"),
        HttpClientRequest.bodyJsonUnsafe(body)
      )
    expect(yield* status(HttpClientRequest.get("/days?since=0&offset=0"))).toBe(401)
    expect(
      yield* status(post({ checks: [{ id: "x'; DROP TABLE checks", device: "a", at: 1, state: "good", why: "" }] }))
    ).toBe(400)
    expect(yield* status(post({ checks: [{ id: id(1), device: "a", at: 1, state: "dancing", why: "" }] }))).toBe(400)
    expect(yield* status(post({ checks: [] }))).toBe(200)
  }).pipe(Effect.provide(server("d")))
)

it("reckons nSuns like the desktop does", () => {
  for (const {
    last,
    days,
    maxes: [bench, squat, deadlift, press],
    ...said
  } of nsuns.plans) {
    const mine = plan(last, days, { bench: bench!, squat: squat!, deadlift: deadlift!, press: press! })
    expect({
      workout: mine.workout,
      top: mine.top,
      names: mine.exercises.map((e) => e.name),
      sets: mine.exercises.map((e) => e.sets.map((s) => [s.kg, s.reps, s.orMore])),
      extras: mine.extras.map((e) => [e.name, e.sets, e.reps, e.unit])
    }).toStrictEqual(said)
  }
  for (const [raises, cut] of [
    [nsuns.raises, false],
    [nsuns.cutRaises, true]
  ] as const) {
    for (const [workout, kg] of Object.entries(raises)) {
      expect(kg.map((_, reps) => raise(workout as WorkoutId, reps, cut)?.kg ?? 0)).toStrictEqual(kg)
    }
  }
})

/** A browser: it keeps its cookie, and talks JSON. */
const browser = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient
  let kept = ""
  return Effect.fnUntraced(function* (method: "GET" | "POST", path: string, body?: unknown) {
    const response = yield* http.execute(
      HttpClientRequest.make(method)(path).pipe(
        HttpClientRequest.setHeader("cookie", kept),
        body === undefined ? (r) => r : HttpClientRequest.bodyJsonUnsafe(body)
      )
    )
    const given = response.headers["set-cookie"]
    if (given !== undefined) {
      kept = given.split(";")[0]!
    }
    const text = yield* response.text
    return {
      status: response.status,
      given,
      body: text === "" ? null : JSON.parse(text)
    }
  })
})

const invite = Effect.gen(function* () {
  return (yield* (yield* client("")).history.invite()).code
})

it.effect("lets a browser in with a code, once and for a while", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const [mine, other] = [yield* browser, yield* browser]
    expect((yield* mine("GET", "/api/gym")).status).toBe(401)
    expect((yield* mine("POST", "/api/gym", { _tag: "Own", last: null })).status).toBe(401)
    expect((yield* mine("POST", "/api/codes")).status).toBe(401)
    expect((yield* mine("POST", "/api/sign-in", { code: "AAAA-AAAA" })).status).toBe(403)
    const code = yield* invite
    const entered = yield* mine("POST", "/api/sign-in", { code: ` ${code.toLowerCase().replace("-", " ")}` })
    expect(entered.status).toBeLessThan(300)
    for (const word of ["__Host-headrise=", "HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) {
      expect(entered.given).toContain(word)
    }
    expect((yield* mine("GET", "/api/gym")).status).toBe(200)
    expect((yield* other("POST", "/api/sign-in", { code })).status).toBe(403)

    const late = yield* invite
    yield* TestClock.adjust("11 minutes")
    expect((yield* other("POST", "/api/sign-in", { code: late })).status).toBe(403)
    // One browser can let in the next.
    const second = (yield* mine("POST", "/api/codes")).body.code
    expect((yield* other("POST", "/api/sign-in", { code: second })).status).toBeLessThan(300)

    // Using it keeps you signed in. Three months away do not.
    yield* TestClock.adjust("80 days")
    expect((yield* mine("GET", "/api/gym")).given).toContain("Max-Age")
    expect((yield* mine("GET", "/api/gym")).given).toBeUndefined()
    yield* TestClock.adjust("20 days")
    expect((yield* mine("GET", "/api/gym")).status).toBe(200)
    expect((yield* other("GET", "/api/gym")).status).toBe(401)

    const third = yield* browser
    yield* third("POST", "/api/sign-in", { code: yield* invite })
    yield* third("POST", "/api/sign-out")
    expect((yield* third("GET", "/api/gym")).status).toBe(401)
    yield* (yield* client("")).history.signOutAll()
    expect((yield* mine("GET", "/api/gym")).status).toBe(401)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("e")]))
)

it.effect("keeps the gym the same on the desktop and in the browser", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const act = (body: unknown) => app("POST", "/api/gym", body)
    const read = app("GET", "/api/gym").pipe(Effect.map((r) => r.body))
    expect(yield* read).toStrictEqual({ programme: null, goal: 2, pullUps: null, sessions: [], last: null, visits: [] })

    const desk = yield* Layer.build(device("desk", 0))
    const share = shareGym("").pipe(Effect.provideContext(desk))
    const local = <A, E, R>(effect: (sql: SqlClient.SqlClient) => Effect.Effect<A, E, R>) =>
      Effect.flatMap(SqlClient.SqlClient, effect).pipe(Effect.map(plain), Effect.provideContext(desk))

    // The programme begins on the desktop, before choices had a time.
    yield* local((sql) =>
      Effect.gen(function* () {
        yield* sql`INSERT INTO settings VALUES ('gym_days', 4), ('gym_goal', 3), ('something else', 9)`
        yield* sql`INSERT INTO lifts VALUES (5, 'bench', 90), (5, 'squat', 107.5), (5, 'deadlift', 135), (5, 'press', 55)`
        yield* sql`INSERT INTO gym VALUES (${id(1)}, 'desk', 10, 'plan', 'volume', 0, NULL)`
        yield* sql`INSERT INTO gym VALUES (${id(2)}, 'desk', 20, 'calendar', NULL, NULL, 'event')`
      })
    )
    yield* share
    const before = yield* read
    expect(before.goal).toBe(3)
    expect(before.last).toBe(10)
    expect(before.programme.next.workout).toBe("squat")
    expect(before.sessions).toHaveLength(2)

    // Done in the browser. A second tap, or an old page, changes nothing.
    const done = { _tag: "Done", workout: "squat", reps: 4, last: 10 }
    expect((yield* act(done)).body).toStrictEqual({ lift: "squat", kg: 5 })
    expect((yield* act(done)).status).toBe(409)
    expect((yield* act({ _tag: "Own", last: 10 })).status).toBe(409)
    expect((yield* act({ ...done, reps: -1 })).status).toBe(400)
    expect((yield* read).programme.maxes.squat).toBe(112.5)

    yield* share
    yield* share
    expect(yield* local((sql) => sql`SELECT at, source, workout, reps, device FROM gym WHERE at > 20`)).toStrictEqual([
      { at: midnight, source: "plan", workout: "squat", reps: 4, device: "browser" }
    ])
    expect(yield* local((sql) => sql`SELECT max FROM lifts WHERE lift = 'squat' ORDER BY at`)).toStrictEqual([
      { max: 107.5 },
      { max: 112.5 }
    ])

    // Taken back on the desktop, the way the program does it. The event moved, and the goal changed.
    yield* local((sql) =>
      Effect.gen(function* () {
        yield* sql`INSERT INTO undone VALUES (${midnight})`
        yield* sql`DELETE FROM lifts WHERE at = ${midnight}`
        yield* sql`DELETE FROM gym WHERE at = ${midnight}`
        yield* sql`UPDATE gym SET at = 30 WHERE event = 'event'`
        yield* sql`INSERT OR REPLACE INTO settings VALUES ('gym_goal', 5)`
        yield* sql`INSERT OR REPLACE INTO changed VALUES ('gym_goal', 50)`
      })
    )
    yield* share
    const back = yield* read
    expect(back.programme).toStrictEqual(before.programme)
    expect(back.goal).toBe(5)
    expect(back.sessions.map((s: { at: number }) => s.at)).toStrictEqual([30, 10])

    // And the other way round.
    yield* TestClock.adjust("1 hour")
    yield* act({ _tag: "Own", last: 10 })
    yield* TestClock.adjust("1 minute")
    yield* act({ _tag: "SetGoal", sessions: 1 })
    yield* act({ _tag: "SetMaxes", maxes: { bench: 90, squat: 107.5, deadlift: 135, press: 50 } })
    yield* share
    const { last } = yield* read
    expect(last).toBeGreaterThan(midnight)
    expect((yield* act({ _tag: "Undo", last: 10 })).status).toBe(409)
    expect((yield* act({ _tag: "Undo", last })).status).toBe(200)
    yield* share
    expect(yield* local((sql) => sql`SELECT count(*) AS n FROM gym`)).toStrictEqual([{ n: 2 }])
    expect(yield* local((sql) => sql`SELECT name, value FROM settings ORDER BY name`)).toStrictEqual([
      { name: "gym_days", value: 4 },
      { name: "gym_goal", value: 1 },
      { name: "something else", value: 9 }
    ])
    // A session you forgot goes to its own day, once, and can be taken back.
    const forgot = { _tag: "OwnBefore", at: midnight - 36 * 3_600_000 }
    expect((yield* act(forgot)).status).toBe(200)
    expect((yield* act({ ...forgot, at: forgot.at + 1000 })).status).toBe(409)
    expect((yield* act({ ...forgot, at: midnight + 86_400_000 })).status).toBe(409)
    yield* share
    expect(yield* local((sql) => sql`SELECT source FROM gym WHERE at = ${forgot.at}`)).toStrictEqual([
      { source: "own" }
    ])
    expect((yield* act({ _tag: "TakeBack", at: forgot.at })).status).toBe(200)
    yield* share
    expect(yield* local((sql) => sql`SELECT count(*) AS n FROM gym`)).toStrictEqual([{ n: 2 }])
    expect((yield* read).programme.maxes.press).toBe(50)
    // Only what changed is written.
    expect(yield* local((sql) => sql`SELECT count(*) AS n FROM lifts`)).toStrictEqual([{ n: 5 }])
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("f")]))
)

it.effect("begins the programme in the browser", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const once = { bench: 100, squat: 120, deadlift: 150, press: 60 }
    expect((yield* app("POST", "/api/gym", { _tag: "Start", days: 3, once })).status).toBe(400)
    expect((yield* app("POST", "/api/gym", { _tag: "Start", days: 4, once: { ...once, press: 5 } })).status).toBe(400)
    yield* app("POST", "/api/gym", { _tag: "Start", days: 4, once })
    const { programme } = (yield* app("GET", "/api/gym")).body
    expect(programme.maxes).toStrictEqual({ bench: 90, squat: 107.5, deadlift: 135, press: 55 })
    expect(programme.next.workout).toBe("volume")

    expect((yield* app("POST", "/api/gym", { _tag: "SetPullUps", most: 51 })).status).toBe(400)
    yield* app("POST", "/api/gym", { _tag: "SetPullUps", most: 3 })
    expect((yield* app("GET", "/api/gym")).body.pullUps).toBe(3)

    // The version for a cut keeps the weights, raises them later, and goes on from the bench to the deadlift.
    yield* app("POST", "/api/gym", { _tag: "SetCut", cut: true })
    let last: number | null = null
    for (const [workout, reps, raise] of [
      ["volume", 0, null],
      ["squat", 12, null],
      ["bench", 8, { lift: "bench", kg: 2.5 }]
    ]) {
      const next = (yield* app("GET", "/api/gym")).body
      expect(next.programme.next).toMatchObject({ workout, cut: true })
      if (workout === "bench") {
        expect(next.programme.next.extras[0]).toMatchObject({ name: "Pull-up", reps: "2" })
      }
      expect((yield* app("POST", "/api/gym", { _tag: "Done", workout, reps, last })).body).toStrictEqual(raise)
      yield* TestClock.adjust("1 day")
      const { body } = yield* app("GET", "/api/gym")
      ;({ last } = body)
    }
    const then = (yield* app("GET", "/api/gym")).body.programme
    expect(then).toMatchObject({ maxes: { bench: 92.5, squat: 107.5 }, next: { workout: "deadlift" } })
    yield* app("POST", "/api/gym", { _tag: "SetCut", cut: false })
    expect((yield* app("GET", "/api/gym")).body.programme.next).toMatchObject({ workout: "volume", cut: false })
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("g")]))
)

it.effect("keeps what you ate, and tells devices only how the day went", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const [day, before] = ["2026-12-23", "2026-12-22"]
    expect((yield* app("GET", `/api/food?day=${day}`)).status).toBe(401)
    expect((yield* app("POST", "/api/food", { _tag: "Remove", id: id(1) })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const act = (body: unknown) => app("POST", "/api/food", body).pipe(Effect.map((r) => r.status))
    const read = (day: string) => app("GET", `/api/food?day=${day}`).pipe(Effect.map((r) => r.body))
    const egg = { name: "Egg", protein: 6, kcal: 70 }
    expect(yield* read(day)).toStrictEqual({ eaten: [], goal: null, usual: [], weights: [] })

    yield* act({ _tag: "Eat", id: id(1), day: before, portion: egg })
    yield* act({ _tag: "SetGoal", day, grams: 130 })
    // Sent twice, as after a lost answer.
    const chicken = { _tag: "Eat", id: id(2), day, portion: { name: "Chicken", protein: 120.5, kcal: null } }
    expect(yield* act(chicken)).toBeLessThan(300)
    expect(yield* act(chicken)).toBeLessThan(300)
    yield* TestClock.adjust("1 minute")
    yield* act({ _tag: "Eat", id: id(3), day, portion: { ...egg, name: "egg", protein: 12 } })
    yield* act({ _tag: "Weigh", day, kg: 81 })
    yield* act({ _tag: "Weigh", day, kg: 80.5 })
    expect(yield* act({ ...chicken, id: "x" })).toBe(400)
    expect(yield* act({ ...chicken, id: id(4), portion: { ...egg, protein: -1 } })).toBe(400)
    expect(yield* act({ _tag: "SetGoal", day, grams: 5 })).toBe(400)
    const food = yield* read(day)
    expect(food.eaten.map((f: { name: string }) => f.name)).toStrictEqual(["Chicken", "egg"])
    expect(food.usual).toStrictEqual([{ ...egg, name: "egg", protein: 12 }, chicken.portion])
    expect([food.goal, food.weights]).toStrictEqual([130, [{ day, kg: 80.5 }]])

    const desk = yield* Layer.build(device("cook", 0))
    const share = shareGym("").pipe(Effect.provideContext(desk))
    const kept = Effect.flatMap(SqlClient.SqlClient, (sql) => sql`SELECT * FROM food_days ORDER BY day`).pipe(
      Effect.provideContext(desk)
    )
    yield* share
    expect(plain(yield* kept)).toStrictEqual([
      { day: before, protein: 6, goal: null },
      { day, protein: 132.5, goal: 130 }
    ])
    yield* act({ _tag: "Remove", id: id(1) })
    yield* act({ _tag: "Remove", id: id(3) })
    yield* share
    expect(plain(yield* kept)).toStrictEqual([{ day, protein: 120.5, goal: 130 }])
    // The gym does not trip over the goal for protein.
    expect((yield* app("GET", "/api/gym")).status).toBe(200)
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("h")]))
)

it.effect("shows the days and workouts from the watch", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    expect((yield* app("GET", "/api/health")).status).toBe(401)
    expect((yield* app("POST", "/watch", { days: [] })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const day = {
      day: "2026-12-23",
      steps: 100,
      goal: 7500,
      walks: 0,
      active: 5,
      resting: 54,
      stress: null,
      battery: 40,
      charged: 88
    }
    const { history } = yield* client("")
    yield* history.watch({ payload: { days: [day] } })
    yield* history.watch({
      payload: {
        days: [
          { ...day, steps: 900 },
          { ...day, day: "2026-12-22" }
        ]
      }
    })
    expect((yield* app("GET", "/api/health")).body).toStrictEqual([
      { ...day, steps: 900 },
      { ...day, day: "2026-12-22" }
    ])

    const desk = yield* Layer.build(device("wrist", 0))
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO device VALUES ('wrist')`
      yield* sql`INSERT INTO gym VALUES (${id(1)}, 'wrist', 5, 'plan', 'volume', 0, NULL)`
      yield* HealthStore.lifted([{ id: 7, at: 90 }], "wrist")
      yield* HealthStore.lifted([{ id: 7, at: 100 }], "wrist")
      yield* shareGym("")
    }).pipe(Effect.provideContext(desk))
    const { sessions, last } = (yield* app("GET", "/api/gym")).body
    expect(sessions).toStrictEqual([
      { at: 100, source: "watch", workout: null, reps: null },
      { at: 5, source: "plan", workout: "volume", reps: 0 }
    ])
    // Only what you noted yourself can be taken back or moves the programme on.
    expect(last).toBe(5)
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("i")]))
)

it.effect("reads the watch in the Worker, and lets the devices know", () =>
  Effect.gen(function* () {
    const asked: Array<string> = []
    let status = 200
    const garmin = HttpClient.make((request, url) => {
      asked.push(`${request.headers["authorization"]} ${url.pathname}${url.search}`)
      const body = url.pathname.endsWith("/token")
        ? "day-token"
        : url.pathname.includes("dailysummaries")
          ? JSON.stringify({
              data: [
                {
                  calendarDate: "2026-12-24",
                  movement: { steps: { value: 1234, goal: 7500 } },
                  hydration: { consumedInFractionalMl: 250 }
                }
              ]
            })
          : JSON.stringify([
              {
                activityId: 9,
                beginTimestamp: midnight,
                startTimeLocal: "2026-12-23 01:00:00",
                duration: 3000,
                activityType: { typeKey: "strength_training" }
              }
            ])
      return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, { status })))
    })
    // Half past eleven at night in UTC is the next day where you are.
    const late = Date.UTC(2026, 11, 23, 23, 30)
    const minute = 60_000
    const look = (key: string | null, now: number) =>
      WatchStore.look(key === null ? null : Redacted.make(key), now).pipe(
        Effect.provideService(HttpClient.HttpClient, garmin),
        Effect.provide(database("cloud"))
      )
    const desk = yield* Layer.build(device("cloud-desk", 0))
    const share = shareGym("").pipe(Effect.provideContext(desk))

    yield* look(null, late)
    yield* look(" ", late)
    expect(asked).toStrictEqual([])
    expect(yield* share).toStrictEqual({ watched: null })

    yield* look("secret\n", late)
    expect(asked).toHaveLength(3)
    expect(asked[0]).toMatch(/^ApiKey secret \//u)
    expect(asked[1]).toMatch(/^Bearer day-token .*startDate=2026-11-27&endDate=2026-12-24$/u)
    // The next time is only for when this one had not worked.
    yield* look("secret", late + 30 * minute)
    expect(asked).toHaveLength(3)
    yield* look("secret", late + 60 * minute)
    expect(asked).toHaveLength(6)

    expect(yield* share).toStrictEqual({ watched: late + 60 * minute })
    const sql = Context.get(desk, SqlClient.SqlClient)
    expect(plain(yield* sql`SELECT day, steps FROM health`)).toStrictEqual([{ day: "2026-12-24", steps: 1234 }])
    expect(plain(yield* sql`SELECT device, at, event FROM gym`)).toStrictEqual([
      { device: "watch", at: midnight, event: "garmin:9" }
    ])

    // Too busy: again the next time. A refused key: not before the one after.
    status = 504
    yield* Effect.flip(look("secret", late + 120 * minute))
    status = 401
    yield* Effect.flip(look("secret", late + 150 * minute))
    yield* look("secret", late + 180 * minute)
    expect(asked).toHaveLength(8)
    expect(yield* share).toStrictEqual({ watched: late + 60 * minute })
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("cloud")]))
)

it.effect("keeps what you drank, from the app and from the watch", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const [day, path] = ["2026-12-23", "/api/water?day=2026-12-23"]
    expect((yield* app("GET", path)).status).toBe(401)
    expect((yield* app("POST", "/api/water", { _tag: "Drink", id: id(1), day, ml: 500 })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    expect((yield* app("GET", path)).body).toStrictEqual({ drinks: [], food: [], watch: null })
    // Sent twice, it is one drink.
    for (const n of [1, 1, 2]) {
      yield* app("POST", "/api/water", { _tag: "Drink", id: id(n), day, ml: 250 * n })
    }
    yield* app("POST", "/api/water", { _tag: "Drink", id: id(3), day: "2026-12-24", ml: 330 })
    expect((yield* app("POST", "/api/water", { _tag: "Drink", id: id(4), day, ml: 9000 })).status).toBe(400)
    yield* app("POST", "/api/water", { _tag: "Remove", id: id(1) })
    for (const [n, name] of [
      [5, "Coffee"],
      [6, "Bread"]
    ] as const) {
      yield* app("POST", "/api/food", { _tag: "Eat", id: id(n), day, portion: { name, protein: 1, kcal: 10 } })
    }

    const seen = {
      day,
      steps: 100,
      goal: 7500,
      walks: 0,
      active: 5,
      resting: 54,
      stress: null,
      battery: 40,
      charged: 88
    }
    const { history } = yield* client("")
    yield* history.watch({ payload: { days: [{ ...seen, water: 750 }] } })
    // A computer that does not ask Garmin for water yet leaves it alone.
    yield* history.watch({ payload: { days: [seen] } })
    expect((yield* app("GET", path)).body).toStrictEqual({
      drinks: [{ id: id(2), ml: 500 }],
      food: [{ id: id(5), name: "Coffee", ml: 200 }],
      watch: 750
    })
    yield* history.watch({ payload: { days: [{ ...seen, water: 0 }] } })
    expect((yield* app("GET", path)).body.watch).toBe(0)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("water")]))
)

it.effect("keeps how long you slept, and the average of a week", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const note = (day: string, minutes: number | null) => app("POST", "/api/sleep", { day, minutes })
    const night = (day: string) => Effect.map(app("GET", `/api/sleep?day=${day}`), ({ body }) => body)
    expect((yield* app("GET", "/api/sleep?day=2026-12-23")).status).toBe(401)
    expect((yield* note("2026-12-23", 480)).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    expect(yield* night("2026-12-23")).toStrictEqual({ minutes: null, week: null })
    yield* note("2026-12-16", 300)
    yield* note("2026-12-17", 360)
    yield* note("2026-12-23", 300)
    yield* note("2026-12-23", 480)
    yield* note("2026-12-24", 540)
    expect((yield* note("2026-12-23", 2000)).status).toBe(400)
    expect(yield* night("2026-12-23")).toStrictEqual({ minutes: 480, week: { nights: 2, average: 420 } })
    yield* note("2026-12-23", null)
    expect(yield* night("2026-12-23")).toStrictEqual({ minutes: null, week: { nights: 1, average: 360 } })
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("sleep")]))
)

it.effect("keeps the morning routine", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const [day, path] = ["2027-01-01", "/api/morning?day=2027-01-01"]
    expect((yield* app("POST", "/api/morning", { day, done: true })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    for (const _ of [1, 2]) {
      yield* app("POST", "/api/morning", { day, done: true })
    }
    expect((yield* app("GET", path)).body).toStrictEqual({ done: true, steps: [] })
    expect((yield* app("GET", "/api/morning?day=2027-01-02")).body).toStrictEqual({ done: false, steps: [] })
    yield* app("POST", "/api/morning", { day, done: false })
    for (const step of ["shower", "ready", "ready"]) {
      yield* app("POST", "/api/morning", { day, done: true, step })
    }
    expect((yield* app("GET", path)).body).toStrictEqual({ done: false, steps: ["shower", "ready"] })
    yield* app("POST", "/api/morning", { day, done: false, step: "shower" })
    expect((yield* app("GET", path)).body).toStrictEqual({ done: false, steps: ["ready"] })
    expect((yield* app("GET", "/api/morning?day=2027-01-02")).body).toStrictEqual({ done: false, steps: [] })
    expect((yield* app("POST", "/api/morning", { day, done: true, step: "nap" })).status).toBe(400)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("morning")]))
)

/** As the feed of the show looks, with years of older ones after it. */
const feed = `<?xml version="1.0"?><rss><channel><title>The Shotgun Start</title>${[
  '<item><title>Masters &amp; more</title><itunes:title>Other</itunes:title><description><![CDATA[<title>No</title>]]></description><guid isPermaLink="false">one</guid><pubDate>Tue, 22 Dec 2026 22:40:00 +0000</pubDate><itunes:duration>8238</itunes:duration><enclosure url="https://example.com/a.mp3?b=1&amp;c=2" length="1" type="audio/mpeg"/></item>',
  '<item><title><![CDATA[Andy&#8217;s "pick"]]></title><guid>two</guid><pubDate>Mon, 21 Dec 2026 08:00:00 +0000</pubDate><itunes:duration>1:02:03</itunes:duration><enclosure type="audio/mpeg" url="https://example.com/b.mp3"/></item>',
  "<item><title>Only to read</title><guid>three</guid><pubDate>Mon, 21 Dec 2026 08:00:00 +0000</pubDate></item>"
].join("")}`
const older = (n: number) =>
  `<item><title>${n}</title><guid>${n}</guid><pubDate>Mon, 7 Dec 2026 08:00:00 +0000</pubDate><enclosure url="https://example.com/${n}.mp3"/></item>`

it.effect("reads the newest episodes of the podcast, and no more of its feed than that", () => {
  let sent = 0
  const show = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(
            new ReadableStream({
              pull: (controller) => {
                controller.enqueue(new TextEncoder().encode(sent === 0 ? feed : older(sent)))
                sent += 1
              }
            })
          )
        )
      )
    )
  )
  return Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    expect((yield* app("GET", "/api/podcast")).status).toBe(401)
    expect(sent).toBe(0)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const { body } = yield* app("GET", "/api/podcast")
    expect(body).toHaveLength(14)
    expect((body as ReadonlyArray<unknown>).slice(0, 3)).toStrictEqual([
      {
        id: "one",
        title: "Masters & more",
        at: Date.UTC(2026, 11, 22, 22, 40),
        length: 8238,
        url: "https://example.com/a.mp3?b=1&c=2"
      },
      {
        id: "two",
        title: 'Andy’s "pick"',
        at: Date.UTC(2026, 11, 21, 8),
        length: 3723,
        url: "https://example.com/b.mp3"
      },
      { id: "1", title: "1", at: Date.UTC(2026, 11, 7, 8), length: null, url: "https://example.com/1.mp3" }
    ])
    expect(sent).toBeLessThan(20)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("podcast", undefined, undefined, show)]))
})

it.effect("keeps the link of the chat icon, and only one to Claude", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const path = "/api/chat-link"
    const address = "https://claude.ai/code/project/chan_1"
    expect((yield* app("GET", path)).status).toBe(401)
    expect((yield* app("POST", path, { address })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    expect((yield* app("GET", path)).body).toStrictEqual({ address: null })
    yield* app("POST", path, { address })
    for (const wrong of ["https://claude.ai.example.com/a", "http://claude.ai/a", "intent://claude.ai/a"]) {
      expect((yield* app("POST", path, { address: wrong })).status).toBe(400)
    }
    expect((yield* app("GET", path)).body).toStrictEqual({ address })
    yield* app("POST", path, { address: null })
    expect((yield* app("GET", path)).body).toStrictEqual({ address: null })
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("links")]))
)

it.effect("keeps your German, and reminds you once at the desk", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const [day, next] = ["2026-12-23", "2026-12-24"]
    expect((yield* app("GET", `/api/german?day=${day}`)).status).toBe(401)
    expect((yield* app("POST", "/api/german", { _tag: "SetHour", hour: 9 })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const act = (body: unknown) => app("POST", "/api/german", body).pipe(Effect.map((r) => r.status))
    const read = (day: string) => app("GET", `/api/german?day=${day}`).pipe(Effect.map((r) => r.body))
    expect(yield* read(day)).toStrictEqual({ done: false, homework: [], hour: null })

    yield* act({ _tag: "MarkDay", day, done: true })
    yield* act({ _tag: "MarkDay", day, done: true })
    expect((yield* read(day)).done).toBe(true)
    expect((yield* read(next)).done).toBe(false)

    yield* act({ _tag: "AddHomework", id: id(4), what: "Page 34; rm -rf", due: next })
    yield* act({ _tag: "AddHomework", id: id(5), what: "Essay", due: day })
    yield* act({ _tag: "MarkHomework", id: id(5), done: true, day })
    expect(yield* act({ _tag: "SetHour", hour: 3 })).toBe(400)
    yield* act({ _tag: "SetHour", hour: 18 })
    expect((yield* read(day)).homework.map((h: { done: boolean }) => h.done)).toStrictEqual([true, false])
    expect((yield* read("2027-01-05")).homework).toHaveLength(1)

    const desk = yield* Layer.build(device("pupil", 0))
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const told: Array<string> = []
      const at = (hour: number, works = true) =>
        remind(new Date(2026, 11, 23, hour), (text) =>
          Effect.sync(() => {
            told.push(text)
            return works
          })
        )
      yield* at(19)
      yield* shareGym("")
      yield* shareGym("")
      expect(plain(yield* sql`SELECT * FROM german`)).toStrictEqual([{ day, done: 1, homework: 1 }])
      yield* at(17)
      const seen = new Date(2026, 11, 23, 18, 50).getTime()
      yield* sql`INSERT INTO checks (id, device, at, state, why) VALUES ('a', 'pupil', ${seen}, 'away', '')`
      yield* at(19)
      expect(told).toStrictEqual([])
      yield* sql`UPDATE checks SET state = 'good'`
      // One that could not be shown is tried again.
      yield* at(19, false)
      yield* at(19)
      yield* at(20)
      expect(told).toStrictEqual(Array.from({ length: 2 }).fill("Page 34; rm -rf: due tomorrow."))
      // Taken back, and stopped: nothing on the next day.
      yield* act({ _tag: "MarkDay", day, done: false })
      yield* act({ _tag: "SetHour", hour: null })
      yield* shareGym("")
      yield* remind(new Date(2026, 11, 24, 19), (text) =>
        Effect.sync(() => {
          told.push(text)
          return true
        })
      )
      expect(told).toHaveLength(2)
      expect(plain(yield* sql`SELECT * FROM german`)).toStrictEqual([{ day, done: 0, homework: 1 }])
    }).pipe(Effect.provideContext(desk))
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("j")]))
)

it.effect("keeps your reading, one book at a time, and tells devices only the pages", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const [day, next] = ["2026-12-23", "2026-12-24"]
    expect((yield* app("GET", `/api/reading?day=${day}`)).status).toBe(401)
    expect((yield* app("POST", "/api/reading", { _tag: "Reopen", book: id(1) })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const act = (body: unknown) => app("POST", "/api/reading", body).pipe(Effect.map((r) => r.status))
    const read = (day: string) => app("GET", `/api/reading?day=${day}`).pipe(Effect.map((r) => r.body))
    expect(yield* read(day)).toStrictEqual({ current: null, noted: [], finished: [] })

    const start = { _tag: "Start", id: id(1), title: "Momo", pages: 300, before: 40, day }
    expect(yield* act({ ...start, pages: 0 })).toBe(400)
    yield* act(start)
    yield* act(start)
    yield* act({ ...start, id: id(2), title: "Another" })
    // Noted again, it is corrected and not added up.
    yield* act({ _tag: "Note", day, book: id(1), pages: 21 })
    yield* act({ _tag: "Note", day, book: id(1), pages: 12 })
    yield* act({ _tag: "Note", day: next, book: id(1), pages: 8 })
    yield* act({ _tag: "Note", day, book: id(9), pages: 8 })
    expect(yield* act({ _tag: "Note", day, book: id(1), pages: -1 })).toBe(400)
    yield* act({ _tag: "Change", book: id(1), title: "Momo", pages: 304 })
    expect(yield* read(day)).toStrictEqual({
      current: { id: id(1), title: "Momo", pages: 304, read: 60, started: day },
      noted: [{ book: id(1), title: "Momo", pages: 12 }],
      finished: []
    })

    const desk = yield* Layer.build(device("reader", 0))
    const share = shareGym("").pipe(Effect.provideContext(desk))
    const kept = Effect.flatMap(SqlClient.SqlClient, (sql) => sql`SELECT * FROM reading ORDER BY day`).pipe(
      Effect.provideContext(desk)
    )
    yield* act({ _tag: "End", book: id(1), day: next, finished: true })
    yield* share
    expect(plain(yield* kept)).toStrictEqual([
      { day, pages: 12, finished: 0 },
      { day: next, pages: 8, finished: 1 }
    ])
    expect((yield* read(day)).finished).toStrictEqual([{ id: id(1), title: "Momo", day: next }])

    // Taken back, one night too, and then put aside.
    yield* act({ _tag: "Reopen", book: id(1) })
    yield* act({ _tag: "Note", day, book: id(1), pages: 0 })
    expect((yield* read(day)).current.read).toBe(48)
    yield* act({ _tag: "End", book: id(1), day: next, finished: false })
    yield* share
    expect(plain(yield* kept)).toStrictEqual([{ day: next, pages: 8, finished: 0 }])
    expect(yield* read(day)).toStrictEqual({ current: null, noted: [], finished: [] })
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("k")]))
)

it.effect("keeps the people you know, and tells devices nothing about them", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    const [day, next] = ["2026-12-23", "2026-12-24"]
    expect((yield* app("GET", "/api/people")).status).toBe(401)
    expect((yield* app("GET", `/api/person?id=${id(1)}`)).status).toBe(401)
    expect((yield* app("POST", "/api/people", { _tag: "Remove", id: id(1) })).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const act = (body: unknown) => app("POST", "/api/people", body).pipe(Effect.map((r) => r.status))
    const all = app("GET", "/api/people").pipe(Effect.map((r) => r.body))
    const one = (n: number) => app("GET", `/api/person?id=${id(n)}`).pipe(Effect.map((r) => r.body))
    expect(yield* all).toStrictEqual([])
    expect(yield* one(1)).toBeNull()

    const details = { name: "Tom Test", about: "Plays chess", birthday: "02-29", born: null, every: 30 }
    const add = { _tag: "Add", id: id(1), day, last: "2026-11-01", ...details }
    expect(yield* act({ ...add, birthday: "13-01" })).toBe(400)
    expect(yield* act({ ...add, every: 0 })).toBe(400)
    yield* act(add)
    yield* act(add)
    yield* act({ ...add, id: id(2), last: null, name: "anna Example" })
    expect((yield* all).map((p: { name: string; last: string | null }) => [p.name, p.last])).toStrictEqual([
      ["anna Example", null],
      ["Tom Test", "2026-11-01"]
    ])

    yield* act({ _tag: "Contact", id: id(3), person: id(1), day: next, note: "New job" })
    yield* act({ _tag: "Contact", id: id(3), person: id(1), day: next, note: "New job" })
    yield* act({ _tag: "Contact", id: id(4), person: id(1), day, note: "" })
    yield* act({ _tag: "Contact", id: id(5), person: id(9), day, note: "Nobody" })
    yield* act({ _tag: "Change", id: id(1), ...details, name: "Tom T.", every: null })
    expect(yield* one(1)).toStrictEqual({
      person: { id: id(1), ...details, name: "Tom T.", every: null, since: day, last: next },
      contacts: [
        { id: id(3), day: next, note: "New job" },
        { id: id(4), day, note: "" },
        { id: id(1), day: "2026-11-01", note: "" }
      ]
    })
    const answer = yield* (yield* client("")).history.gym({ payload: { gym: [], lifts: [], settings: [], undone: [] } })
    expect(JSON.stringify(answer)).not.toMatch(/Tom|anna|chess|New job/u)

    yield* act({ _tag: "RemoveContact", id: id(3) })
    expect((yield* one(1)).person.last).toBe(day)
    // Gone with all notes: added again, nothing old comes back.
    yield* act({ _tag: "Remove", id: id(1) })
    expect(yield* one(1)).toBeNull()
    yield* act({ ...add, last: null })
    expect((yield* one(1)).contacts).toStrictEqual([])
    expect(yield* all).toHaveLength(2)
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("p")]))
)

/** Stands in for the model: gives these replies in turn, and keeps what it was sent. */
const model = (...replies: ReadonlyArray<() => Response | Promise<Response>>) => {
  const sent: Array<any> = []
  const fetch = async (_: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(init?.body as string))
    return replies[(sent.length - 1) % replies.length]!()
  }
  return { sent, assistant: { key: Redacted.make("a key"), fetch: fetch as typeof globalThis.fetch } }
}
const reply =
  (stop_reason: string, ...content: ReadonlyArray<unknown>) =>
  () =>
    Response.json({
      id: "msg",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-6",
      stop_reason,
      stop_sequence: null,
      content,
      usage: { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 100 }
    })
const says = (text: string) => reply("end_turn", { type: "text", text })
const uses = (name: string, input: unknown) => ({ type: "tool_use", id: `use_${name}`, name, input })
const asking = (n: number, words: string) => ({ id: id(n), words, day: "2026-12-24", time: "17:20", offset: 60 })
const signedInBrowser = Effect.gen(function* () {
  const mine = yield* browser
  yield* mine("POST", "/api/sign-in", { code: yield* invite })
  return mine
})

{
  const { sent, assistant } = model(says("Hello."))

  it.effect("lets nobody chat who is not signed in", () =>
    Effect.gen(function* () {
      const stranger = yield* browser
      expect((yield* stranger("GET", "/api/chat")).status).toBe(401)
      expect((yield* stranger("POST", "/api/ask", asking(1, "Hi"))).status).toBe(401)
      expect((yield* stranger("POST", "/api/chat", { _tag: "Clear" })).status).toBe(401)
      const mine = yield* signedInBrowser
      expect((yield* mine("POST", "/api/ask", asking(1, "x".repeat(2001)))).status).toBe(400)
      expect(sent).toStrictEqual([])
      expect((yield* mine("POST", "/api/ask", asking(1, "Hi"))).body).toStrictEqual({ said: "answered" })
      yield* mine("POST", "/api/sign-out")
      expect((yield* mine("POST", "/api/ask", asking(2, "Hi"))).status).toBe(401)
      expect(sent).toHaveLength(1)
    }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("chat-door", assistant)]))
  )
}

it.effect("says when the chat has no key", () =>
  Effect.gen(function* () {
    const mine = yield* signedInBrowser
    expect((yield* mine("GET", "/api/chat")).body).toStrictEqual({ on: false, messages: [], remembered: [], spent: 0 })
    expect((yield* mine("POST", "/api/ask", asking(1, "Hi"))).body).toStrictEqual({ said: "off" })
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("chat-off")]))
)

{
  const look = {
    areas: ["food", "weight", "water", "health", "gym", "german", "reading", "posture"],
    from: "2026-12-18",
    to: "2026-12-24"
  }
  const { sent, assistant } = model(
    reply("tool_use", uses("look_up", look), uses("remember", { fact: "Does not eat mushrooms." })),
    reply("tool_use", uses("look_up", { ...look, areas: ["money"] })),
    reply("tool_use", uses("look_up", { ...look, from: "2020-01-01" })),
    says("You had 24 g of protein.")
  )

  it.effect("answers from your days, remembers you, and sees people only when it asks for them", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2026, 11, 24, 16, 20))
      const mine = yield* signedInBrowser
      yield* mine("POST", "/api/food", {
        _tag: "Eat",
        id: id(1),
        day: "2026-12-24",
        portion: { name: "Skyr", protein: 24, kcal: 180 }
      })
      yield* mine("POST", "/api/water", { _tag: "Drink", id: id(2), day: "2026-12-24", ml: 500 })
      yield* mine("POST", "/api/gym", { _tag: "Own", last: null })
      yield* mine("POST", "/api/people", {
        _tag: "Add",
        id: id(3),
        day: "2026-12-24",
        last: null,
        name: "Zora Example",
        about: "Likes chess",
        birthday: null,
        born: null,
        every: 7
      })
      const question = asking(10, "How is my day?")
      expect((yield* mine("POST", "/api/ask", question)).body).toStrictEqual({ said: "answered" })
      expect(sent).toHaveLength(4)
      const [first, wrong, long] = [1, 2, 3].map((n) => sent[n].messages.at(-1).content)
      const found = JSON.parse(first[0].content)
      expect(found.food).toMatchObject({
        days: [{ day: "2026-12-24", protein_g: 24, kcal: 180 }],
        eaten: [{ name: "Skyr" }]
      })
      expect(found.water).toStrictEqual([{ day: "2026-12-24", ml: 500, logged_as_food_ml: 0 }])
      expect(found.gym.sessions).toMatchObject([{ day: "2026-12-24", noted_by: "own" }])
      expect(first[1]).toMatchObject({ content: "Kept.", is_error: false })
      expect(wrong[0].is_error).toBe(true)
      expect(long[0].is_error).toBe(true)
      expect(JSON.stringify(sent)).not.toMatch(/Zora|chess/u)
      expect(
        yield* Lookup.look({ areas: ["people"], from: "2026-12-24", to: "2026-12-24" }, 60).pipe(
          Effect.map(({ text }) => JSON.parse(text)),
          Effect.provide(SqliteClient.layer({ filename: path.join(folder, "chat-days") }))
        )
      ).toMatchObject({
        people: { everyone: [{ name: "Zora Example", about: "Likes chess", be_in_touch_every_days: 7 }], contacts: [] }
      })

      // Sent twice, it is paid once.
      yield* mine("POST", "/api/ask", question)
      expect(sent).toHaveLength(4)
      const chat = (yield* mine("GET", "/api/chat")).body
      expect(chat.messages.map((m: any) => [m.who, m.words])).toStrictEqual([
        ["you", "How is my day?"],
        ["claude", "You had 24 g of protein."]
      ])
      expect(chat.spent).toBeCloseTo((4 * (1000 * 4 + 100 * 20)) / 1_000_000, 6)

      // The next question brings the conversation and the notes along, until you remove them.
      yield* mine("POST", "/api/ask", asking(11, "And now?"))
      expect(sent[4].messages).toHaveLength(3)
      expect(sent[4].messages[2].content[0].text).toContain("mushrooms")
      yield* mine("POST", "/api/chat", { _tag: "Forget", id: chat.remembered[0].id })
      yield* mine("POST", "/api/chat", { _tag: "Clear" })
      expect((yield* mine("GET", "/api/chat")).body).toMatchObject({ messages: [], remembered: [] })
    }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("chat-days", assistant)]))
  )
}

{
  const { sent, assistant } = model(
    () => Response.json({ type: "error", error: { type: "authentication_error", message: "no" } }, { status: 401 }),
    () => {
      throw new TypeError("no connection")
    },
    // Slow enough that the other question comes while this one waits.
    () =>
      new Promise((resolve) => {
        setTimeout(() => {
          resolve(says("Fine.")())
        }, 200)
      })
  )
  const spend = (micros: number) =>
    Effect.sync(() => {
      const db = new DatabaseSync(path.join(folder, "chat-cost"))
      db.prepare("DELETE FROM chat_costs").run()
      db.prepare("INSERT INTO chat_costs (id, month, micros) VALUES ('a', '2026-12', ?)").run(micros)
      db.close()
    })

  it.effect("stops at the month's limit, and counts what it cannot know", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2026, 11, 31, 12))
      const mine = yield* signedInBrowser
      const spent = Effect.map(mine("GET", "/api/chat"), ({ body }) => body.spent)
      expect((yield* mine("POST", "/api/ask", asking(1, "Hi"))).body).toStrictEqual({ said: "key" })
      expect(yield* spent).toBe(0)
      expect((yield* mine("POST", "/api/ask", asking(2, "Hi"))).body).toStrictEqual({ said: "trouble" })
      // It may have been answered and paid, so the most it can cost stays counted.
      expect(yield* spent).toBeGreaterThan(0.16)
      expect((yield* mine("GET", "/api/chat")).body.messages).toStrictEqual([])

      yield* spend(CHAT_LIMIT * 1_000_000 - 1000)
      expect((yield* mine("POST", "/api/ask", asking(3, "Hi"))).body).toStrictEqual({ said: "limit" })
      expect(sent).toHaveLength(2)
      // Enough for one answer: of two at the same moment, one is turned away.
      yield* spend(CHAT_LIMIT * 1_000_000 - 250_000)
      const both = yield* Effect.forEach([4, 5], (n) => mine("POST", "/api/ask", asking(n, "Hi")), { concurrency: 2 })
      expect(both.map(({ body }) => body.said).toSorted((a, b) => String(a).localeCompare(String(b)))).toStrictEqual([
        "answered",
        "limit"
      ])
      expect(sent).toHaveLength(3)

      yield* TestClock.setTime(Date.UTC(2027, 0, 1, 1))
      expect(yield* spent).toBe(0)
    }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("chat-cost", assistant)]))
  )
}

/** The browser's side of the example in RFC 8291, section 5. */
const example = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  d: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
}
const raw = (text: string) => Uint8Array.fromBase64(text, { alphabet: "base64url" })
const ecKey = (key: string, d: string) =>
  crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d,
      x: Buffer.from(raw(key).slice(1, 33)).toString("base64url"),
      y: Buffer.from(raw(key).slice(33)).toString("base64url")
    },
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  )

/** Opens a message as the browser does. */
const opened = async (body: Uint8Array): Promise<any> => {
  const hkdf = async (secret: BufferSource, salt: BufferSource, info: BufferSource, length: number) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt, info },
        await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]),
        length * 8
      )
    )
  const [salt, sender, sealed] = [body.slice(0, 16), body.slice(21, 86), body.slice(86)]
  const theirs = await crypto.subtle.importKey("raw", sender, { name: "ECDH", namedCurve: "P-256" }, false, [])
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: theirs },
    await ecKey(example.p256dh, example.d),
    256
  )
  const text = (words: string) => new TextEncoder().encode(words)
  const secret = await hkdf(
    shared,
    raw(example.auth),
    Buffer.concat([text("WebPush: info\0"), raw(example.p256dh), sender]),
    32
  )
  const key = await crypto.subtle.importKey(
    "raw",
    await hkdf(secret, salt, text("Content-Encoding: aes128gcm\0"), 16),
    "AES-GCM",
    false,
    ["decrypt"]
  )
  const iv = await hkdf(secret, salt, text("Content-Encoding: nonce\0"), 12)
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed))
  expect(plain.at(-1)).toBe(2)
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)))
}

it("encrypts notifications as in the example of the standard", async () => {
  const sender = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
  const pair = {
    privateKey: await ecKey(sender, "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
    publicKey: await crypto.subtle.importKey("raw", raw(sender), { name: "ECDH", namedCurve: "P-256" }, true, [])
  }
  const sealed = await encrypt(
    example,
    "When I grow up, I want to be a watermelon",
    raw("DGv6ra1nlYgDCS1FRnbzlw"),
    pair
  )
  expect(Buffer.from(sealed).toString("base64url")).toBe(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  )
})

{
  const sent: Array<{ url: string; init: RequestInit }> = []
  let answer = 201
  const post: Post = async (url, init) => {
    sent.push({ url, init })
    return new Response(null, { status: answer })
  }
  const endpoint = "https://fcm.googleapis.com/fcm/send/phone"
  const device = { endpoint, p256dh: example.p256dh, auth: example.auth }
  const layer = server("nudges", undefined, post)

  it.effect("sends reminders to your phone, few and without private things", () =>
    Effect.gen(function* () {
      const store = SqliteClient.layer({ filename: path.join(folder, "nudges") })
      /** The Worker's clock runs, at this time in UTC. */
      const at = (time: string) =>
        Effect.gen(function* () {
          sent.length = 0
          yield* NudgeStore.look(token, Date.parse(`${time}Z`), post).pipe(Effect.provide(store))
          return yield* Effect.promise(() => Promise.all(sent.map(({ init }) => opened(init.body as Uint8Array))))
        })
      yield* TestClock.setTime(Date.parse("2027-01-04T06:00:00Z"))
      const stranger = yield* browser
      expect((yield* stranger("GET", "/api/nudges")).status).toBe(401)
      expect((yield* stranger("POST", "/api/nudges/try")).status).toBe(401)
      expect((yield* stranger("POST", "/api/nudges", { _tag: "TurnOn", device })).status).toBe(401)

      const mine = yield* signedInBrowser
      const act = (body: unknown) => mine("POST", "/api/nudges", body).pipe(Effect.map((r) => r.status))
      const { key } = yield* Effect.promise(() => signer(token))
      expect((yield* mine("GET", "/api/nudges")).body).toStrictEqual({
        here: false,
        key,
        on: ["reading", "weight", "food", "german", "people"],
        quiet: { from: 1260, to: 450 }
      })
      expect((yield* mine("POST", "/api/nudges/try")).body).toStrictEqual({ said: "gone" })
      for (const elsewhere of [
        "https://example.com/x",
        "http://fcm.googleapis.com/x",
        "https://fcm.googleapis.com.example.com/x",
        "https://fcm.googleapis.com@example.com/x"
      ]) {
        expect(yield* act({ _tag: "TurnOn", device: { ...device, endpoint: elsewhere } })).toBe(400)
      }
      // Nobody to tell yet, so the morning is not used up.
      expect(yield* at("2027-01-04T07:00")).toStrictEqual([])
      expect(yield* act({ _tag: "TurnOn", device })).toBeLessThan(300)
      expect((yield* mine("GET", "/api/nudges")).body.here).toBe(true)

      expect((yield* mine("POST", "/api/nudges/try")).body).toStrictEqual({ said: "sent" })
      const { url, init } = sent.at(-1)!
      expect(url).toBe(endpoint)
      const [, claims, signature, k] = /^vapid t=([\w-]+\.[\w-]+)\.([\w-]+), k=([\w-]+)$/u.exec(
        (init.headers as Record<string, string>)["Authorization"]!
      )!
      expect(k).toBe(key)
      const checker = yield* Effect.promise(() =>
        crypto.subtle.importKey("raw", raw(key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
      )
      expect(
        yield* Effect.promise(() =>
          crypto.subtle.verify(
            { name: "ECDSA", hash: "SHA-256" },
            checker,
            raw(signature!),
            new TextEncoder().encode(claims)
          )
        )
      ).toBe(true)
      expect(JSON.parse(Buffer.from(claims!.split(".")[1]!, "base64url").toString())).toMatchObject({
        aud: "https://fcm.googleapis.com"
      })

      // Monday morning, with a book and a weight still to note.
      yield* mine("POST", "/api/reading", {
        _tag: "Start",
        id: id(1),
        title: "Secret book",
        pages: 300,
        before: 0,
        day: "2027-01-01"
      })
      yield* mine("POST", "/api/people", {
        _tag: "Add",
        id: id(2),
        name: "Tom Test",
        about: "",
        birthday: "01-05",
        born: null,
        every: 1,
        day: "2027-01-01",
        last: null
      })
      yield* mine("POST", "/api/german", { _tag: "AddHomework", id: id(3), what: "Secret page", due: "2027-01-04" })
      expect(yield* at("2027-01-04T06:45")).toStrictEqual([])
      expect(yield* at("2027-01-04T07:00")).toStrictEqual([
        {
          title: "Good morning",
          body: "Note last night's pages.\nNo weight noted for a week.",
          page: "/",
          tag: "reminder"
        }
      ])
      expect(yield* at("2027-01-04T07:15")).toStrictEqual([])
      const [afternoon] = yield* at("2027-01-04T13:00")
      expect(afternoon.body).toBe(
        "Water: 0.0 l so far. On pace is about 1.8 l.\nProtein: 0 g so far. On pace is about 100 g.\nIt is time to get in touch with someone."
      )
      const [evening] = yield* at("2027-01-04T17:00")
      expect(evening.body).toMatch(/Homework is due\.[^]*No German yet today\./u)
      expect(JSON.stringify([afternoon, evening])).not.toMatch(/Tom|Secret/u)
      expect(yield* at("2027-01-04T20:15")).toStrictEqual([])

      // The next day: a birthday, but no second word about who is due. What is switched off stays out.
      yield* act({ _tag: "Choose", nudge: "food", on: false })
      expect((yield* at("2027-01-05T13:00"))[0].body).toBe("Someone you know has their birthday today.")
      yield* mine("POST", "/api/german", { _tag: "MarkDay", day: "2027-01-05", done: true })
      yield* mine("POST", "/api/german", { _tag: "MarkHomework", id: id(3), day: "2027-01-05", done: true })
      expect(yield* at("2027-01-05T17:00")).toStrictEqual([])

      // Quiet until half past nine: the morning waits. Until noon it is left out.
      yield* act({ _tag: "KeepQuiet", quiet: { from: 1260, to: 570 } })
      expect(yield* at("2027-01-06T07:00")).toStrictEqual([])
      expect(yield* at("2027-01-06T08:30")).toHaveLength(1)
      yield* act({ _tag: "KeepQuiet", quiet: { from: 1260, to: 720 } })
      expect(yield* at("2027-01-07T11:00")).toStrictEqual([])
      yield* act({ _tag: "KeepQuiet", quiet: { from: 1260, to: 450 } })

      // In summer the same hour is another one in UTC.
      yield* TestClock.setTime(Date.parse("2027-04-01T06:00:00Z"))
      expect((yield* mine("GET", "/api/nudges")).status).toBe(200)
      expect(yield* at("2027-04-05T06:00")).toHaveLength(1)

      // A phone that took back its permission is forgotten. So is one that signs out.
      answer = 410
      expect((yield* mine("POST", "/api/nudges/try")).body).toStrictEqual({ said: "gone" })
      answer = 201
      expect((yield* mine("GET", "/api/nudges")).body.here).toBe(false)
      yield* act({ _tag: "TurnOn", device })
      yield* mine("POST", "/api/sign-out")
      expect(yield* at("2027-04-06T06:00")).toStrictEqual([])
    }).pipe(Effect.provide([authorize(Effect.succeed(token)), layer]))
  )
}

it.effect("lets Claude read once you allow it, and nobody else", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.UTC(2027, 0, 1, 23, 30))
    const http = yield* HttpClient.HttpClient
    const sending = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
      const response = yield* http.execute(request)
      const text = yield* response.text
      return { status: response.status, headers: response.headers, body: text === "" ? null : JSON.parse(text) }
    })
    const form = (fields: Record<string, string>) =>
      sending(HttpClientRequest.post("/oauth/token").pipe(HttpClientRequest.bodyUrlParams(fields)))
    const mcp = (key: string, method: string, params?: unknown, id: number | undefined = 1) =>
      sending(
        HttpClientRequest.post("/mcp").pipe(
          HttpClientRequest.bearerToken(key),
          HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", id, method, params })
        )
      )
    const back = "https://claude.ai/api/mcp/auth_callback"

    // How Claude finds out where to ask.
    const closed = yield* mcp("wrong", "tools/list")
    expect(closed.status).toBe(401)
    const where = new URL(/resource_metadata="([^"]+)"/u.exec(closed.headers["www-authenticate"] ?? "")![1]!)
    const about = (yield* sending(HttpClientRequest.get(where.pathname))).body
    expect(about.resource).toBe(`${where.origin}/mcp`)
    expect(about.authorization_servers).toStrictEqual([where.origin])
    const signing = (yield* sending(HttpClientRequest.get("/.well-known/oauth-authorization-server"))).body
    expect(signing).toMatchObject({ issuer: where.origin, code_challenge_methods_supported: ["S256"] })
    const registering = (to: string) =>
      sending(HttpClientRequest.post("/oauth/register").pipe(HttpClientRequest.bodyJsonUnsafe({ redirect_uris: [to] })))
    expect((yield* registering(back)).body).toMatchObject({ client_id: "claude", redirect_uris: [back] })
    expect((yield* registering("https://example.com/")).status).toBe(400)

    // The example of RFC 7636.
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    const asked = {
      client: "claude",
      back,
      challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      state: "a&b",
      add: false
    }
    expect((yield* (yield* browser)("POST", "/api/claude/allow", asked)).status).toBe(401)
    const mine = yield* signedInBrowser
    expect((yield* mine("POST", "/api/claude/allow", { ...asked, back: "https://example.com/" })).status).toBe(400)
    const allow = Effect.gen(function* () {
      const to = new URL((yield* mine("POST", "/api/claude/allow", asked)).body.to)
      expect(to.origin + to.pathname).toBe(back)
      expect(to.searchParams.get("state")).toBe("a&b")
      expect(to.searchParams.get("iss")).toBe(where.origin)
      return to.searchParams.get("code")!
    })
    const change = (code: string, code_verifier = verifier) =>
      form({ grant_type: "authorization_code", client_id: "claude", redirect_uri: back, code, code_verifier })
    const stolen = yield* allow
    expect((yield* change(stolen, "x".repeat(43))).body).toStrictEqual({ error: "invalid_grant" })
    expect((yield* change(stolen)).status).toBe(400)
    const late = yield* allow
    yield* TestClock.adjust("6 minutes")
    expect((yield* change(late)).status).toBe(400)
    expect((yield* mine("GET", "/api/claude")).body).toMatchObject({ connected: false })
    const code = yield* allow
    const keys = (yield* change(code)).body
    expect((yield* change(code)).status).toBe(400)
    expect((yield* mine("GET", "/api/claude")).body).toMatchObject({ connected: true, adds: false })

    // A key for the one does not do for the other.
    expect((yield* mcp(keys.refresh_token, "tools/list")).status).toBe(401)
    expect((yield* form({ grant_type: "refresh_token", refresh_token: keys.access_token })).status).toBe(400)

    const read = (params: unknown, key: string = keys.access_token) =>
      mcp(key, "tools/call", { name: "read_headrise", arguments: params })
    expect((yield* mcp(keys.access_token, "initialize", { protocolVersion: "2025-06-18" })).body.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} }
    })
    expect(
      (yield* sending(
        HttpClientRequest.post("/mcp").pipe(
          HttpClientRequest.bearerToken(keys.access_token),
          HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", method: "notifications/initialized" })
        )
      )).status
    ).toBe(202)
    expect((yield* mcp(keys.access_token, "server/discover")).body.error.code).toBe(-32_601)
    const [tool] = (yield* mcp(keys.access_token, "tools/list")).body.result.tools
    expect(tool).toMatchObject({ name: "read_headrise", annotations: { readOnlyHint: true } })
    expect(tool.inputSchema.properties.areas.items.enum).not.toContain("people")

    // In Zürich the next day has begun.
    const day = "2027-01-02"
    yield* mine("POST", "/api/food", {
      _tag: "Eat",
      id: id(1),
      day,
      portion: { name: "Salmon poke bowl", protein: 16, kcal: 450 }
    })
    yield* mine("POST", "/api/sleep", { day, minutes: 450 })
    const { result } = (yield* read({ areas: ["food", "sleep", "morning"] })).body
    expect(result.isError).toBe(false)
    expect(result.content[0].text).toContain(`It is 00:36 on ${day}`)
    expect(JSON.parse(result.content[0].text.split("\n")[1])).toMatchObject({
      food: { days: [{ day, protein_g: 16, kcal: 450 }], eaten: [{ name: "Salmon poke bowl" }] },
      sleep: [{ woke_up_on: day, minutes: 450 }],
      morning: { days_done: [], other_steps_done: [] }
    })
    for (const area of ["people", "money", "chat"]) {
      expect((yield* read({ areas: [area] })).body.result.isError).toBe(true)
    }
    expect((yield* read({ areas: ["food"], from: "2020-01-01" })).body.result.isError).toBe(true)
    // Every area works.
    expect((yield* read({ areas: tool.inputSchema.properties.areas.items.enum })).body.result.isError).toBe(false)

    yield* TestClock.adjust("61 minutes")
    expect((yield* read({ areas: ["food"] })).status).toBe(401)
    const next = (yield* form({ grant_type: "refresh_token", refresh_token: keys.refresh_token })).body
    expect((yield* form({ grant_type: "refresh_token", refresh_token: keys.refresh_token })).body).toStrictEqual({
      error: "invalid_grant"
    })
    expect((yield* read({ areas: ["food"] }, next.access_token)).status).toBe(200)

    yield* mine("POST", "/api/claude/stop")
    expect((yield* read({ areas: ["food"] }, next.access_token)).status).toBe(401)
    expect((yield* form({ grant_type: "refresh_token", refresh_token: next.refresh_token })).status).toBe(400)
    const last = (yield* change(yield* allow)).body
    yield* (yield* client("")).history.signOutAll()
    expect((yield* read({ areas: ["food"] }, last.access_token)).status).toBe(401)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("claude")]))
)

it.effect("lets Claude add what you allow, and take back only that", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.UTC(2027, 0, 2, 17, 0))
    const day = "2027-01-02"
    const http = yield* HttpClient.HttpClient
    const mine = yield* signedInBrowser
    const back = "https://claude.ai/api/mcp/auth_callback"
    const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    const key = Effect.fnUntraced(function* (add: boolean) {
      const { to } = (yield* mine("POST", "/api/claude/allow", { client: "claude", back, challenge, state: "", add }))
        .body
      const response = yield* http.execute(
        HttpClientRequest.post("/oauth/token").pipe(
          HttpClientRequest.bodyUrlParams({
            grant_type: "authorization_code",
            client_id: "claude",
            redirect_uri: back,
            code: new URL(to).searchParams.get("code")!,
            code_verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
          })
        )
      )
      return JSON.parse(yield* response.text)
    })
    const call = Effect.fnUntraced(function* (token: string, name: string, input: unknown) {
      const response = yield* http.execute(
        HttpClientRequest.post("/mcp").pipe(
          HttpClientRequest.bearerToken(token),
          HttpClientRequest.bodyJsonUnsafe({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: input }
          })
        )
      )
      const body = JSON.parse(yield* response.text)
      const text: string = body.result?.content[0].text ?? ""
      return {
        status: response.status,
        asks: response.headers["www-authenticate"],
        wrong: body.result?.isError,
        text,
        answers: text.startsWith("[") ? JSON.parse(text) : []
      }
    })

    // Reading alone is not enough, and the answer makes Claude ask you for more.
    const reader = yield* key(false)
    expect(reader.scope).toBe("read")
    const water = { kind: "water", ml: 500 }
    for (const [name, input] of [
      ["add_to_headrise", { entries: [water] }],
      ["undo_in_headrise", { ids: [id(1)] }]
    ] as const) {
      const refused = yield* call(reader.access_token, name, input)
      expect(refused.status).toBe(403)
      expect(refused.asks).toMatch(/error="insufficient_scope".*scope="read write"/u)
    }
    expect((yield* mine("GET", `/api/water?day=${day}`)).body.drinks).toStrictEqual([])

    const both = yield* key(true)
    expect(both.scope).toBe("read write")
    // Still so after the keys were changed for new ones.
    const renewed = yield* http.execute(
      HttpClientRequest.post("/oauth/token").pipe(
        HttpClientRequest.bodyUrlParams({ grant_type: "refresh_token", refresh_token: both.refresh_token })
      )
    )
    const token = JSON.parse(yield* renewed.text).access_token
    const add = (...entries: ReadonlyArray<unknown>) => call(token, "add_to_headrise", { entries })
    const undo = (...ids: ReadonlyArray<string>) => call(token, "undo_in_headrise", { ids })

    yield* mine("POST", "/api/food", { _tag: "Weigh", day, kg: 104.6 })
    yield* mine("POST", "/api/food", {
      _tag: "Eat",
      id: id(1),
      day,
      portion: { name: "Quark", protein: 20, kcal: 150 }
    })
    yield* mine("POST", "/api/reading", { _tag: "Start", id: id(2), title: "Momo", pages: 300, before: 0, day })
    const egg = { kind: "food", name: "Egg", protein_g: 6.5, kcal: 75 }
    const { answers } = yield* add(
      egg,
      egg,
      { kind: "food", name: "quark", protein_g: 20, kcal: 150 },
      water,
      { kind: "weight", kg: 90 },
      { kind: "weight", kg: 105, day: "2027-01-01" },
      { kind: "sleep", minutes: 450 },
      { kind: "reading", pages: 12, day: "2027-01-01" },
      { kind: "sleep", minutes: 450, day: "2027-01-03" },
      { kind: "sleep", minutes: 450, day: "2026-11-01" }
    )
    // What you noted stays: the quark is there already, and so is the weight.
    expect(answers.map(({ added }: { added: boolean }) => added)).toStrictEqual([
      true,
      true,
      false,
      true,
      false,
      true,
      true,
      true,
      false,
      false
    ])
    const food = Effect.map(mine("GET", `/api/food?day=${day}`), ({ body }) => body)
    expect((yield* food).eaten).toStrictEqual([
      { id: id(1), name: "Quark", protein: 20, kcal: 150 },
      { id: answers[0].id, name: "Egg", protein: 6.5, kcal: 75, claude: true },
      { id: answers[1].id, name: "Egg", protein: 6.5, kcal: 75, claude: true }
    ])
    expect((yield* food).weights).toStrictEqual([
      { day, kg: 104.6 },
      { day: "2027-01-01", kg: 105, claude: true }
    ])
    expect((yield* mine("GET", `/api/sleep?day=${day}`)).body).toMatchObject({ minutes: 450, claude: true })
    expect((yield* mine("GET", "/api/reading?day=2027-01-01")).body.noted).toStrictEqual([
      { book: id(2), title: "Momo", pages: 12, claude: true }
    ])
    // The same again is a mistake, unless Claude says that it is not.
    expect((yield* add(egg, water)).wrong).toBe(true)
    expect((yield* add({ ...water, again: true })).wrong).toBe(false)

    const { added, adds } = (yield* mine("GET", "/api/claude")).body
    expect(adds).toBe(true)
    expect(added.map(({ what }: { what: string }) => what).toSorted()).toStrictEqual([
      "105 kg",
      "12 pages of Momo",
      "500 ml of water",
      "500 ml of water",
      "7 h 30 min of sleep",
      "Egg, 6.5 g protein, 75 kcal",
      "Egg, 6.5 g protein, 75 kcal"
    ])
    const listed = (yield* call(token, "read_headrise", {
      areas: ["added_by_claude"],
      from: "2027-01-01",
      to: day
    })).text
    expect(listed).toContain(answers[0].id)

    // Nothing of yours, and no nonsense.
    expect((yield* undo(id(1))).wrong).toBe(true)
    expect((yield* food).eaten).toHaveLength(3)
    for (const entry of [
      { ...egg, kcal: 9000 },
      { ...egg, name: "" },
      { kind: "water", ml: 90_000 },
      { kind: "person", name: "Anna" }
    ]) {
      expect((yield* add(entry)).wrong).toBe(true)
    }
    expect((yield* add(...Array.from({ length: 21 }, () => water))).wrong).toBe(true)

    // What you note again yourself is yours from then on.
    yield* mine("POST", "/api/sleep", { day, minutes: 480 })
    expect((yield* mine("GET", `/api/sleep?day=${day}`)).body.claude).toBeUndefined()
    expect((yield* undo(answers[6].id)).wrong).toBe(true)
    expect((yield* mine("GET", `/api/sleep?day=${day}`)).body.minutes).toBe(480)

    expect((yield* undo(answers[0].id, answers[3].id, answers[5].id, answers[7].id)).answers).toStrictEqual(
      [0, 3, 5, 7].map((n) => ({ id: answers[n].id, taken_back: true }))
    )
    yield* mine("POST", "/api/claude/undo", { id: answers[1].id })
    expect((yield* food).eaten).toHaveLength(1)
    expect((yield* food).weights).toStrictEqual([{ day, kg: 104.6 }])
    expect((yield* mine("GET", "/api/reading?day=2027-01-01")).body.noted).toStrictEqual([])
    expect((yield* mine("GET", "/api/claude")).body.added).toHaveLength(1)
    expect((yield* (yield* browser)("POST", "/api/claude/undo", { id: id(1) })).status).toBe(401)
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("claude-adds")]))
)

it.effect("lets the phone in once, to send its days and nothing else", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.UTC(2027, 0, 1, 12))
    const http = yield* HttpClient.HttpClient
    const phone = Effect.fnUntraced(function* (method: "GET" | "POST", path: string, body?: unknown, key = "") {
      const response = yield* http.execute(
        HttpClientRequest.make(method)(path).pipe(
          HttpClientRequest.bearerToken(key),
          body === undefined ? (r) => r : HttpClientRequest.bodyJsonUnsafe(body)
        )
      )
      const text = yield* response.text
      return { status: response.status, body: text === "" ? null : JSON.parse(text) }
    })
    // As in the Android app's own test.
    const verifier = "ab".repeat(32)
    const challenge = createHash("sha256").update(verifier).digest("hex")
    expect((yield* (yield* browser)("POST", "/api/phone/allow", { challenge })).status).toBe(401)
    const mine = yield* signedInBrowser
    const allow = Effect.map(mine("POST", "/api/phone/allow", { challenge }), ({ body }) => body.code)
    const pair = (code: string, secret = verifier) => phone("POST", "/from-phone/pair", { code, verifier: secret })

    const stolen = yield* allow
    expect((yield* pair(stolen, "cd".repeat(32))).status).toBe(403)
    expect((yield* pair(stolen)).status).toBe(403)
    const late = yield* allow
    yield* TestClock.adjust("6 minutes")
    expect((yield* pair(late)).status).toBe(403)
    const code = yield* allow
    expect((yield* phone("GET", "/from-phone/today?day=2027-01-01", undefined, code)).status).toBe(401)
    const { key } = (yield* pair(code)).body
    expect((yield* pair(code)).status).toBe(403)

    // The computer and the phone each know a part. What was noted by hand counts first.
    const watch = { goal: 8000, walks: 0, active: 1, resting: 50, stress: 1, battery: 1, charged: 1 }
    yield* (yield* client("")).history.watch({
      payload: {
        days: [
          { day: "2026-12-30", steps: 9000, ...watch },
          { day: "2026-12-31", steps: 100, ...watch }
        ]
      }
    })
    yield* mine("POST", "/api/sleep", { day: "2026-12-31", minutes: 330 })
    const day = (
      day: string,
      screen: number | null,
      steps: number | null,
      sleep: number | null,
      apps: unknown = []
    ) => ({
      day,
      screen,
      steps,
      sleep,
      apps
    })
    const send = (...days: ReadonlyArray<unknown>) => phone("POST", "/from-phone/days", { days }, key)
    expect((yield* phone("POST", "/from-phone/days", { days: [] }, "wrong")).status).toBe(401)
    expect((yield* send({ ...day("2027-01-01", 1, 1, 1), screen: -1 })).status).toBe(400)
    yield* send(
      day("2026-12-30", 200, 8000, 420),
      day("2026-12-31", 150, 5000, 480),
      day("2027-01-01", 60, 3000, 450, [
        { app: "Maps", minutes: 20 },
        { app: "Chrome", minutes: 40 }
      ])
    )
    yield* send(day("2027-01-01", 70, null, null, [{ app: "Chrome", minutes: 70 }]))

    expect((yield* mine("GET", "/api/screen?day=2027-01-01")).body).toStrictEqual({
      connected: true,
      days: [
        { day: "2027-01-01", minutes: 70 },
        { day: "2026-12-31", minutes: 150 },
        { day: "2026-12-30", minutes: 200 }
      ],
      apps: [{ app: "Chrome", minutes: 70 }]
    })
    const arrived = Date.UTC(2027, 0, 1, 17, 2)
    const visit = { id: id(8), arrived, left: arrived + 68 * 60_000 }
    yield* phone("POST", "/from-phone/visit", visit, key)
    yield* phone("POST", "/from-phone/visit", visit, key)
    expect((yield* phone("POST", "/from-phone/visit", { ...visit, left: arrived }, key)).status).toBe(400)
    expect((yield* phone("POST", "/from-phone/visit", visit, "wrong")).status).toBe(401)
    expect((yield* mine("GET", "/api/gym")).body.visits).toStrictEqual([{ arrived, left: visit.left }])
    const gym = yield* Lookup.look({ areas: ["gym"], from: "2027-01-01", to: "2027-01-01" }, 60).pipe(
      Effect.map(({ text }) => JSON.parse(text).gym),
      Effect.provide(SqliteClient.layer({ filename: path.join(folder, "phone") }))
    )
    expect(gym.visits).toStrictEqual([{ day: "2027-01-01", arrived: "18:02", minutes: 68 }])

    // What Claude sees of it: each day's apps for a week, and only their sums for longer.
    const look = (from: string) =>
      Lookup.look({ areas: ["screen"], from, to: "2027-01-01" }, 60).pipe(
        Effect.map(({ text }) => JSON.parse(text)),
        Effect.provide(SqliteClient.layer({ filename: path.join(folder, "phone") }))
      )
    expect(yield* look("2026-12-31")).toStrictEqual({
      screen: {
        days: [
          { day: "2026-12-31", minutes: 150 },
          { day: "2027-01-01", minutes: 70 }
        ],
        apps: [{ day: "2027-01-01", app: "Chrome", minutes: 70 }]
      }
    })
    expect((yield* look("2026-12-01")).screen.apps).toStrictEqual([{ app: "Chrome", minutes: 70 }])
    const health = (yield* mine("GET", "/api/health")).body
    expect(health.map(({ day, steps, resting }: Record<string, unknown>) => [day, steps, resting])).toStrictEqual([
      ["2027-01-01", 3000, null],
      ["2026-12-31", 5000, 50],
      ["2026-12-30", 9000, 50]
    ])
    expect((yield* mine("GET", "/api/sleep?day=2027-01-01")).body).toStrictEqual({
      minutes: 450,
      week: { nights: 3, average: 400 }
    })

    const drink = { id: id(7), day: "2027-01-01", ml: 250 }
    yield* phone("POST", "/from-phone/water", drink, key)
    expect((yield* phone("POST", "/from-phone/water", drink, key)).body).toMatchObject({ water: 250, waterGoal: 3500 })
    expect((yield* phone("GET", "/from-phone/today?day=2027-01-01", undefined, key)).body.water).toBe(250)
    // The key opens nothing of the app or of the computer.
    expect((yield* phone("GET", "/api/food?day=2027-01-01", undefined, key)).status).toBe(401)
    expect((yield* phone("GET", "/days?since=0&offset=0", undefined, key)).status).toBe(401)

    yield* mine("POST", "/api/phone/stop")
    expect((yield* send()).status).toBe(401)
    const [link] = (yield* phone("GET", "/.well-known/assetlinks.json")).body
    expect(link.target.package_name).toBe("cards.fruit.headrise")
  }).pipe(Effect.provide([authorize(Effect.succeed(token)), server("phone")]))
)

it.effect("keeps your money goals, and tells devices nothing about them", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight)
    const app = yield* browser
    expect((yield* app("GET", "/api/money")).status).toBe(401)
    expect((yield* app("POST", "/api/money", [])).status).toBe(401)
    yield* app("POST", "/api/sign-in", { code: yield* invite })
    const keep = (body: unknown) => app("POST", "/api/money", body).pipe(Effect.map((r) => r.status))
    const goals = app("GET", "/api/money").pipe(Effect.map((r) => r.body))
    expect(yield* goals).toStrictEqual([])

    const tax = { id: "tax", saved: 54_321, target: 65_432 }
    const buffer = { id: "buffer", saved: 0, target: null }
    expect(yield* keep([{ ...tax, saved: -1 }])).toBe(400)
    expect(yield* keep([{ ...tax, id: "car" }])).toBe(400)
    yield* keep([tax, buffer])
    yield* keep([{ ...tax, saved: 54_322 }])
    expect(yield* goals).toHaveLength(2)
    expect(yield* goals).toStrictEqual(expect.arrayContaining([{ ...tax, saved: 54_322 }, buffer]))
    const answer = yield* (yield* client("")).history.gym({
      payload: { gym: [], lifts: [], settings: [], undone: [] }
    })
    expect(JSON.stringify(answer)).not.toMatch(/5432|65432/u)
  }).pipe(Effect.scoped, Effect.provide([authorize(Effect.succeed(token)), server("m")]))
)
