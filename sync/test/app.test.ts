import { existsSync } from "node:fs"

import { describe, expect, it } from "@effect/vitest"
import { Effect, Fiber, Schema } from "effect"
import { HttpApiError } from "effect/http-api"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"

import { Body } from "../app/Body.ts"
import { question } from "../app/ChatPage.ts"
import {
  Act,
  AddDevice,
  AllowClaude,
  AllowPhone,
  Drink,
  Eat,
  KeepChatLink,
  Learn,
  LookAgain,
  ManageMoney,
  MarkMorning,
  NewId,
  SetNudges,
  SignIn,
  SignOut,
  StopClaude,
  StopPhone,
  UndoClaude
} from "../app/client.ts"
import { COFFEE, COMMON } from "../app/common.ts"
import { ConnectPage } from "../app/ConnectPage.ts"
import { detailsOf, EMPTY, typedOf } from "../app/details.ts"
import { SaveDraft } from "../app/draft.ts"
import { back, Cheer, logged, towards } from "../app/feel.ts"
import { GymPage } from "../app/GymPage.ts"
import { activeThisWeek, usual } from "../app/HealthPage.ts"
import { Leave, readAsked } from "../app/leave.ts"
import { fat, mealFor, MEALS, outlook, portionOf, shopping, SLOTS, swapsOf } from "../app/meals.ts"
import { francs, goalsOf, MoneyPage } from "../app/MoneyPage.ts"
import { dayName, daysAgo, daysThisWeek, kg, withoutEchoes } from "../app/parts.ts"
import { ago, ahead, birthdays, dueIn, dueNow, nextBirthday } from "../app/people.ts"
import { backToApp, PhonePage } from "../app/PhonePage.ts"
import { picturesOf } from "../app/pictures.ts"
import { Control, withSpot } from "../app/player.ts"
import type { Now } from "../app/player.ts"
import { clock, leftOf, long, PodcastPage } from "../app/PodcastPage.ts"
import { Subscribe } from "../app/push.ts"
import { nightOf, pace } from "../app/ReadingPage.ts"
import { minuteOf, RemindersPage, timeOf } from "../app/RemindersPage.ts"
import { spent, usually } from "../app/ScreenTime.ts"
import { goalFor, PHONE_SETTINGS, SettingsPage } from "../app/SettingsPage.ts"
import { PRODUCTS, shopFood, SHOPS } from "../app/shops.ts"
import { SignInPage } from "../app/SignInPage.ts"
import { behind, drunk, litres, pace as pacing, thisPastWeek } from "../app/today.ts"
import type { Day } from "../app/today.ts"
import { MORNING, SHOW_BUS, TodayPage } from "../app/TodayPage.ts"
import { Workout, WorkoutEvents } from "../app/Workout.ts"
import { Portion } from "../src/api.ts"
import type { Gym, Person } from "../src/api.ts"
import { GarminError, outline, patiently, understand } from "../src/garmin.ts"
import { plan, withPullUps } from "../src/nsuns.ts"
import { isQuiet, timeFor } from "../src/nudges.ts"
import { reminder } from "../src/remind.ts"
import { mlOf } from "../src/water.ts"

const maxes = { bench: 90, squat: 107.5, deadlift: 135, press: 55 }
const gym: Gym = {
  programme: { next: plan("volume", 4, maxes), maxes },
  goal: 3,
  pullUps: null,
  sessions: [{ at: 10, source: "plan", workout: "volume", reps: 0 }],
  last: 10,
  visits: []
}
const page = (gym: Gym, ago = 0) =>
  HtmlScene.make(GymPage, { now: new Date(2026, 11, 31), ago, gym, initialDraft: null })
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const top = button("Set 3: 102.5 kg, 1 or more repeats")

it("has pictures of every exercise", () => {
  const names = [0, 4, 5].flatMap((days) =>
    [null, "volume", "squat", "press", "deadlift", "bench"].flatMap((last) => {
      const { exercises, extras } = plan(last, days, maxes)
      return [...exercises, ...extras].map(({ name }) => name)
    })
  )
  for (const name of [...names, ...MORNING.map(([name]) => name)]) {
    // There is no picture of it with a free licence that shows it well. The words do.
    if (name === "Curl-up") {
      continue
    }
    const files = picturesOf(name)
    expect(files.length, name).toBeGreaterThan(0)
    for (const file of files) {
      expect(existsSync(new URL(`../app/public${file}`, import.meta.url)), file).toBe(true)
    }
  }
})

it("sets pull-ups by how many you can do", () => {
  const day = plan("squat", 0, maxes)
  const first = (most: number | null) =>
    withPullUps(day, most)
      .extras.slice(0, 2)
      .map(({ name, sets, reps }) => `${name} ${sets} x ${reps}`)
  expect(first(null)).toStrictEqual(["Pull-up or pulldown 4 x 6-10", "Seated cable row 3 x 10-12"])
  expect(first(0)).toStrictEqual(["Lat pulldown 4 x 8-12", "Seated cable row 3 x 10-12"])
  expect(first(1)).toStrictEqual(["Pull-up 4 x 1", "Lat pulldown 3 x 8-12"])
  expect(first(3)).toStrictEqual(["Pull-up 4 x 2", "Lat pulldown 3 x 8-12"])
  expect(first(10)).toStrictEqual(["Pull-up 4 x 7", "Seated cable row 3 x 10-12"])
  // Other days have none.
  expect(withPullUps(plan(null, 0, maxes), 3)).toStrictEqual(plan(null, 0, maxes))
  for (const name of ["Pull-up", "Lat pulldown"]) {
    expect(picturesOf(name)).toHaveLength(2)
  }
})

describe("the app", () => {
  it.effect("ticks off sets and hands over the repeats", () =>
    Effect.gen(function* () {
      const next = plan("volume", 4, maxes)
      const props = {
        plan: next,
        pullUps: null,
        session: "a",
        busy: false,
        initialDraft: { session: "a", ticked: ["0-0"], reps: 3 }
      }
      const s = yield* HtmlScene.make(Workout, props)
      s.expect(button("Set 1: 80 kg, 5 repeats"))
        .toHaveAttribute("aria-pressed", "true")
        .click(top)
        .expect(top)
        .toHaveAttribute("aria-pressed", "true")
        .expectExact(
          SaveDraft.make({ draft: { session: "a", ticked: ["0-0", "0-2"], reps: 3 } }),
          Cheer.make({ feel: logged() })
        )
        .resolve(SaveDraft, undefined)
        .resolve(Cheer, undefined)
        .click(button("More: How many with 102.5 kg?"))
        .resolve(SaveDraft, undefined)
        .click(button("I did this"))
        .emitted(WorkoutEvents.Finished({ reps: 4 }))
      // Ticks from another session do not count for this one.
      const other = yield* HtmlScene.make(Workout, { ...props, session: "b" })
      other.expect(button("Set 1: 80 kg, 5 repeats")).toHaveAttribute("aria-pressed", "false")
    })
  )

  it.effect("shows pull-ups that fit", () =>
    Effect.gen(function* () {
      const next = withPullUps(plan("squat", 0, maxes), 3)
      const s = yield* HtmlScene.make(Workout, {
        plan: next,
        pullUps: 3,
        session: "a",
        busy: false,
        initialDraft: null
      })
      s.expect(HtmlLocator.role("link", { name: "Change it" })).toHaveAttribute("href", "/settings")
      s.expect(button("Pull-up, set 4: 2 repeats"))
        .toExist()
        .expect(button("Lat pulldown, set 1: 8 to 12 repeats"))
        .toExist()
    })
  )

  it.effect("takes a session back, and looks again when another device was first", () =>
    Effect.gen(function* () {
      const s = yield* page(gym)
      const undo = HtmlLocator.role("button", { name: /Take back/u })
      s.click(undo)
        .expectExact(Act.make({ payload: { _tag: "Undo", last: 10 } }), Cheer.make({ feel: back }))
        .resolve(Act, null)
        .resolve(Cheer, undefined)
        .expect(HtmlLocator.role("status"))
        .toHaveText("Taken back.")
        .click(undo)
        .fail(Act, HttpApiError.Conflict.make({}))
        .expect(HtmlLocator.role("alert"))
        .toHaveText(/already saved/u)
        .resolve(LookAgain, undefined)
        .resolve(Cheer, undefined)
        .resolve(Cheer, undefined)
    })
  )

  it.effect("notes a session on a day that is over, once", () =>
    Effect.gen(function* () {
      const noon = new Date(2026, 11, 29, 12).getTime()
      const s = yield* page(gym, 2)
      s.expect(HtmlLocator.role("heading", { name: "Gym, Tue 29 Dec" }))
        .toExist()
        .expect(button("I went to the gym that day"))
        .toExist()
      const own = { at: noon, source: "own" as const, workout: null, reps: null }
      const after = yield* page({ ...gym, sessions: [own, ...gym.sessions] }, 2)
      after
        .expect(button("I went to the gym that day"))
        .toBeAbsent()
        .click(button("Take it back"))
        .expectExact(Act.make({ payload: { _tag: "TakeBack", at: noon } }), Cheer.make({ feel: back }))
        .resolve(Act, null)
        .resolve(Cheer, undefined)
    })
  )

  it.effect("signs in with the code from the address, and says when it is no good", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(SignInPage, { initialCode: "ABCD-EFGH" })
      s.expectExact(SignIn.make({ payload: { code: "ABCD-EFGH" } }))
        .fail(SignIn, HttpApiError.Forbidden.make({}))
        .expect(HtmlLocator.role("alert"))
        .toHaveText(/Get a new one/u)
    })
  )
})

it("counts days from Monday", () => {
  const at = (...date: [number, number, number, number]) => new Date(...date).getTime()
  const own = (at: number) => ({ at, source: "own" as const, workout: null, reps: null })
  // 24 December 2026 is a Thursday.
  const sessions = [at(2026, 11, 24, 8), at(2026, 11, 24, 7), at(2026, 11, 21, 1), at(2026, 11, 20, 23)].map(own)
  expect(daysThisWeek(sessions, new Date(2026, 11, 24, 9))).toBe(2)
  expect(daysThisWeek(sessions, new Date(2026, 11, 20, 23, 30))).toBe(1)
})

it("reads weights the way people type them", () => {
  expect([" 82,5", "82.5", "19", "", "ten", "501"].map(kg)).toStrictEqual([82.5, 82.5, null, null, null, null])
})

it("names the day where you are, and picks a goal for your weight", () => {
  expect(dayName(new Date(2027, 0, 1, 0, 5))).toBe("2027-01-01")
  expect(dayName(new Date(2027, 0, 1, 23, 55), 1)).toBe("2026-12-31")
  expect([80, 82.4, 40, 250].map(goalFor)).toStrictEqual([130, 130, 65, 300])
})

it("offers food from the shops that can be saved, with photos that the app may load", async () => {
  const { readFileSync } = await import("node:fs")
  const allowed = /img-src ([^;]+);/u
    .exec(readFileSync(new URL("../src/worker.ts", import.meta.url), "utf8"))![1]!
    .split(" ")
  const foods = Object.values(SHOPS).flat()
  for (const { portion, photo } of foods) {
    expect(Schema.is(Portion)(portion)).toBe(true)
    if (photo !== null) {
      expect(allowed).toContain(new URL(photo).origin)
    }
  }
  for (const { photo, page } of Object.values(PRODUCTS)) {
    expect(allowed).toContain(new URL(photo).origin)
    expect(new URL(page).hostname).toMatch(/^(www\.coop|sortiment\.lidl)\.ch$/u)
  }
  expect(new Set(foods.map(({ portion }) => portion.name)).size).toBe(foods.length)
  expect(shopFood("betty bossi mischsalat, 150 g")?.price).toBe(1.95)
  expect(shopFood("Egg")).toBeUndefined()
  // The same coffees are offered twice, and must be the same.
  for (const coffee of COFFEE.slice(1)) {
    expect(shopFood(coffee.name)?.portion).toStrictEqual(coffee)
  }
})

it("plans days that fit, whichever meals you swap", () => {
  for (const breakfast of MEALS.Breakfast) {
    for (const lunch of MEALS.Lunch) {
      for (const snack of MEALS.Snack) {
        for (const dinner of MEALS.Dinner) {
          const day = [breakfast, lunch, snack, dinner]
          const total = (of: (meal: typeof lunch) => number) => day.reduce((sum, meal) => sum + of(meal), 0)
          const [kcal, protein, grams] = [
            total((m) => portionOf(m).kcal ?? 0),
            total((m) => portionOf(m).protein),
            total(fat)
          ]
          expect(
            [kcal >= 2400 && kcal <= 2600, protein >= 190 && protein <= 210, grams >= 52 && grams <= 80],
            day.map((m) => m.name).join(", ")
          ).toStrictEqual([true, true, true])
        }
      }
    }
  }
  // The ones for a few days in a row have little fat in the morning and more later, so they go together.
  const same = (day: string) => SLOTS.flatMap((slot) => mealFor(slot, swapsOf(null, day)) ?? [])
  expect(same("2027-01-02")).toStrictEqual(SLOTS.map((slot) => MEALS[slot].at(-1)))
  expect(same("2027-01-04")).toStrictEqual(same("2027-01-02"))
  expect(same("2027-01-05")).not.toStrictEqual(same("2027-01-02"))
  const together = same("2027-01-02").reduce((sum, meal) => sum + fat(meal), 0)
  expect(together).toBeGreaterThanOrEqual(63)
  expect(together).toBeLessThanOrEqual(75)
  const names = SLOTS.flatMap((slot) => MEALS[slot].map(({ name }) => name))
  expect(new Set(names).size).toBe(names.length)
})

it("says whether a day is going well", () => {
  const say = (protein: number, end: { protein: number; kcal: number }, left: number) =>
    outlook({ protein, goal: 200, end, left })
  expect(say(92, { protein: 196, kcal: 2480 }, 2)).toStrictEqual({
    good: true,
    says: "On track. Eat the 2 meals left in your plan and you end at about 196 g protein."
  })
  expect(say(92, { protein: 148, kcal: 1650 }, 1)).toMatchObject({
    good: false,
    says: expect.stringContaining("You need about 52 g more, such as 2 protein drinks")
  })
  expect(say(205, { protein: 205, kcal: 2400 }, 0)).toStrictEqual({
    good: true,
    says: "You have all your protein for today."
  })
  expect(say(120, { protein: 210, kcal: 2900 }, 2)).toMatchObject({
    good: false,
    says: expect.stringContaining("400 kcal more")
  })
})

it("has another meal each day, and remembers swaps for that day only", () => {
  const swaps = { day: "2026-12-31", moved: { Lunch: 1, Snack: null } }
  expect(mealFor("Lunch", swaps)).toBe(mealFor("Lunch", swapsOf(null, "2027-01-01")))
  expect(mealFor("Snack", swaps)).toBeNull()
  expect(swapsOf(swaps, "2027-01-01").moved).toStrictEqual({})
  expect(shopping([MEALS.Breakfast[1]!, MEALS.Dinner[3]!]).map(({ text }) => text)).toContain("5 eggs")
  expect(shopping([MEALS.Snack[0]!, MEALS.Snack[2]!]).map(({ text }) => text)).toStrictEqual([
    "2 bottles high-protein milk drink, 500 ml",
    "1 banana",
    "1 apple",
    "5 g almonds"
  ])
})

it("names Garmin's fields without telling what is in them", () => {
  const said = outline([
    {
      day: "2026-12-24",
      steps: 8123,
      vo2Max: {},
      name: "Morning Walk",
      at: "2026-12-24 07:00:00",
      "2026-12-24": {
        hr: [
          [1, 62],
          [2, null]
        ]
      }
    },
    { day: "2026-12-23", steps: null }
  ])
  expect(said).toStrictEqual([
    "[].day: date",
    "[].steps: number or nothing",
    "[].vo2Max: empty",
    "[].name: text",
    "[].at: date and time",
    "[].*.hr[][]: number or nothing"
  ])
})

const activity = (id: number, typeKey: string, startTimeLocal: string, duration: number) => ({
  activityId: id,
  beginTimestamp: 1000 * id,
  startTimeLocal,
  duration,
  activityType: { typeKey, typeId: 1 },
  locationName: "Home town",
  startLatitude: 51.5
})

it.effect("understands Garmin's days, also when the watch was off", () =>
  Effect.gen(function* () {
    const day = "2026-12-23"
    const { days, workouts } = yield* understand(
      {
        data: [
          {
            calendarDate: day,
            source: "watch",
            movement: { steps: { value: 8123, goal: 7500 }, pushes: {} },
            heartRate: { restingValue: 54 },
            stress: { avgLevel: 31 },
            bodyBattery: { latestValue: 40, maxValue: 88 },
            intensityMinutes: { goal: 150, moderate: 20, vigorous: 10 },
            hydration: { goalInMl: 2800, consumedInFractionalMl: 1250.4 }
          },
          { calendarDate: day, movement: { steps: { value: 12, goal: 7500 } } },
          {
            calendarDate: "2026-12-24",
            movement: { steps: { goal: 7500 } },
            heartRate: {},
            bodyBattery: {},
            hydration: {},
            stress: { avgLevel: -1 }
          }
        ]
      },
      [
        activity(1, "walking", `${day} 08:00:00`, 1500),
        activity(2, "casual_walking", `${day} 12:00:00`, 60),
        activity(3, "strength_training", `${day} 18:00:00`, 3600),
        activity(4, "strength_training", `${day} 19:30:00`, 20)
      ]
    )
    expect(days).toStrictEqual([
      {
        day,
        steps: 8123,
        goal: 7500,
        walks: 1,
        active: 40,
        resting: 54,
        stress: 31,
        battery: 40,
        charged: 88,
        water: 1250
      },
      {
        day: "2026-12-24",
        steps: null,
        goal: 7500,
        walks: 0,
        active: null,
        resting: null,
        stress: null,
        battery: null,
        charged: null,
        water: null
      }
    ])
    expect(workouts).toStrictEqual([{ id: 3, at: 3000 }])
    expect(yield* understand({ data: [] }, null)).toStrictEqual({ days: [], workouts: [] })
    expect((yield* Effect.flip(understand({ days: [] }, []))).message).toContain("does not know")
  })
)

it.effect("asks Garmin again when it is too busy, but not when it says no", () =>
  Effect.gen(function* () {
    const asked = Effect.fnUntraced(function* (...answers: ReadonlyArray<number>) {
      let times = 0
      const reading = Effect.suspend(() => {
        const status = answers[Math.min(times, answers.length - 1)]!
        times += 1
        return status === 200 ? Effect.succeed("days") : Effect.fail(GarminError.make({ status, path: "the key" }))
      })
      const run = yield* Effect.forkChild(Effect.exit(patiently(reading)))
      yield* TestClock.adjust("1 hour")
      return [(yield* Fiber.join(run))._tag, times]
    })
    expect(yield* asked(504, 0, 200)).toStrictEqual(["Success", 3])
    expect(yield* asked(504)).toStrictEqual(["Failure", 4])
    expect(yield* asked(401)).toStrictEqual(["Failure", 1])
    expect(yield* asked(429)).toStrictEqual(["Failure", 1])
  })
)

it("counts a drink once that is on the watch and in the app", () => {
  const drinks = [
    { id: "a", ml: 500 },
    { id: "b", ml: 250 }
  ]
  const food = [{ id: "c", name: "Coffee", ml: 200 }]
  expect([null, 500, 1000].map((watch) => drunk({ drinks, food, watch }))).toStrictEqual([950, 950, 1000])
})

it("knows which food is a drink, and how much of it", () => {
  const ml = (name: string) => mlOf(name)
  // All that the app offers with a size in its name, and the meals with a protein drink.
  const offered = [
    ...COFFEE,
    ...COMMON,
    ...Object.values(SHOPS).flatMap((foods) => foods.map(({ portion }) => portion))
  ]
  expect(offered.flatMap(({ name }) => (ml(name) > 0 ? [ml(name)] : []))).toStrictEqual([
    250, 370, 370, 250, 500, 330, 330, 370, 370, 250, 350
  ])
  expect(ml("Protein drink and a banana")).toBe(500)
  expect(["Cola 3.3 dl", "Beer, 0,5 l", "Oat drink 25 cl"].map(ml)).toStrictEqual([330, 500, 250])
  expect(["Coffee", "Latte macchiato with oat milk", "Kaffee"].map(ml)).toStrictEqual([200, 200, 200])
  expect(["Coffee cake", "Steak", "Olive oil, 15 ml", "Lasagne 400 g", "Water 90 l"].map(ml)).toStrictEqual([
    0, 0, 0, 0, 0
  ])
})

it("says what is behind by the time of day", () => {
  const nothing: Day = {
    hour: 7.5,
    protein: { value: 0, goal: 200 },
    kcal: 0,
    water: 0,
    slept: null,
    steps: { value: 0, synced: true },
    german: { done: false, hour: 18, due: [] },
    read: true,
    gym: { week: 1, goal: 3, left: 4 },
    weighed: true,
    people: null
  }
  const names = (day: Partial<Day>) => behind({ ...nothing, ...day }).map(({ what }) => what)
  expect(names({})).toStrictEqual([])
  expect(names({ read: false, weighed: false })).toStrictEqual(["Reading", "Weight"])
  expect(names({ hour: 13, weighed: false })).toStrictEqual(["Water", "Protein", "Steps"])
  expect(
    names({ hour: 13, water: 1400, protein: { value: 70, goal: 200 }, steps: { value: 0, synced: false } })
  ).toStrictEqual([])
  expect(
    names({ hour: 18, water: 3500, protein: { value: 200, goal: 200 }, steps: { value: 9000, synced: true } })
  ).toStrictEqual(["German"])
  expect(names({ kcal: 2700, gym: { week: 1, goal: 3, left: 2 } })).toStrictEqual(["Calories", "Gym"])
  expect(names({ german: { done: true, hour: null, due: ["Page 3", "Page 4"] } })).toStrictEqual(["Homework"])
  expect(names({ people: { birthdays: ["Mia Muster"], due: ["Tom Test"] } })).toStrictEqual([
    "Birthday",
    "Keep in touch"
  ])
  expect([389, 450, 540].map((slept) => names({ slept }))).toStrictEqual([["Sleep"], [], []])
  expect(behind({ ...nothing, slept: 390 })[0]?.says).toBe("6.5 h last night, 1 h short. Go to bed earlier tonight.")
  // Nothing known is not the same as nothing done.
  expect(
    names({ hour: 23, protein: null, kcal: null, water: null, steps: null, german: null, read: null, weighed: null })
  ).toStrictEqual([])
  expect(pacing("water", 14)).toBe(0.5)
  expect(
    [undefined, "2026-12-28", "2026-12-29", "2027-01-04"].map((day) => thisPastWeek(day, "2027-01-04"))
  ).toStrictEqual([false, false, true, true])
  expect([500, 1250, 330, 3000].map(litres)).toStrictEqual(["0.5 l", "1.25 l", "0.33 l", "3.0 l"])
})

it("compares with your usual, and counts one session a day", () => {
  const day = (day: string, resting: number | null, active: number | null) => ({
    day,
    resting,
    active,
    steps: null,
    goal: null,
    walks: 0,
    stress: null,
    battery: null,
    charged: null
  })
  const days = [day("2026-12-24", 70, 10), day("2026-12-21", 50, 30), day("2026-12-20", 52, 99)]
  expect(usual(days, "resting")).toBeNull()
  expect(
    usual([...days, day("2026-12-19", 54, 0), day("2026-12-18", 50, 0), day("2026-12-17", 54, 0)], "resting")
  ).toBe(52)
  // 21 December 2026 is a Monday.
  expect(activeThisWeek(days, new Date(2026, 11, 24))).toBe(40)
  const at = (hour: number) => new Date(2026, 11, 24, hour).getTime()
  const session = (source: "plan" | "watch", at: number) => ({ at, source, workout: null, reps: null })
  const [plan, echo, alone] = [session("plan", at(9)), session("watch", at(8)), session("watch", at(8) - 86_400_000)]
  expect(withoutEchoes([plan, echo, alone])).toStrictEqual([plan, alone])
})

it("prompts you to do German and homework, in the evening only", () => {
  const at = (hour: number) => new Date(2026, 11, 31, hour)
  const homework = [
    { what: "Page 34", due: "2026-12-30" },
    { what: "Essay", due: "2026-12-31" },
    { what: "Words", due: "2027-01-01" },
    { what: "Later", due: "2027-01-02" }
  ]
  const say = (hour: number, done: boolean, list = homework) => reminder({ homework: list, hour: 17, done }, at(hour))
  expect(say(17, false)).toBe("Time for your German. Page 34: overdue. Essay: due today. Words: due tomorrow.")
  expect(say(18, true)).toBe("Page 34: overdue. Essay: due today. Words: due tomorrow.")
  expect(say(18, false, [])).toBe("Time for your German.")
  expect([say(16, false), say(22, false), say(18, true, []), say(18, true, homework.slice(3))]).toStrictEqual([
    null,
    null,
    null,
    null
  ])
})

it("finds the day in an address, but no day to come", () => {
  const now = new Date(2027, 0, 1)
  expect(
    [undefined, "2027-01-01", "2026-12-30", "2027-01-02", "2020-01-01"].map((day) => daysAgo(now, day))
  ).toStrictEqual([0, 0, 2, 0, 0])
})

it("asks about last night until the evening, and spreads a book over a month", () => {
  expect([nightOf(0, 8), nightOf(0, 16), nightOf(0, 17), nightOf(3, 8)]).toStrictEqual([1, 1, 0, 3])
  const book = { id: "a", title: "Momo", pages: 300, read: 0, started: "2026-12-31" }
  expect(pace(book, "2026-12-31")).toStrictEqual({ pages: 10, by: "2027-01-30" })
  expect(pace({ ...book, read: 290 }, "2027-01-28")).toStrictEqual({ pages: 5, by: "2027-01-30" })
  expect(pace(book, "2027-01-30")).toBeNull()
})

const mia: Person = {
  id: "a",
  name: "Mia Muster",
  about: "",
  birthday: null,
  born: null,
  every: 30,
  since: "2026-12-01",
  last: null
}

it("says who to be in touch with, the longest late first", () => {
  const today = "2026-12-31"
  expect([
    dueIn(mia, today),
    dueIn({ ...mia, last: "2026-12-30" }, today),
    dueIn({ ...mia, every: null }, today)
  ]).toStrictEqual([0, 29, null])
  // Over the hour that spring takes away.
  expect(dueIn({ ...mia, last: "2027-03-20" }, "2027-04-01")).toBe(18)
  const late = { ...mia, id: "b", last: "2026-01-01" }
  const quiet = { ...mia, id: "c", every: null }
  const later = { ...mia, id: "d", last: today }
  expect(dueNow([mia, quiet, late, later], today).map(({ id }) => id)).toStrictEqual(["b", "a"])
  expect([ago(0), ago(1), ago(13), ago(21), ago(91), ago(800), ahead(1), ahead(7)]).toStrictEqual([
    "today",
    "yesterday",
    "13 days ago",
    "3 weeks ago",
    "3 months ago",
    "2 years ago",
    "tomorrow",
    "in 7 days"
  ])
})

it("finds the next birthday, over the end of the year too", () => {
  const born = (birthday: string, year: number | null = null) => ({ ...mia, id: birthday, birthday, born: year })
  const today = "2026-12-31"
  expect(nextBirthday(born("12-31", 1996), today)).toMatchObject({ day: today, days: 0, turns: 30 })
  expect(nextBirthday(born("01-02", 1997), today)).toMatchObject({ day: "2027-01-02", days: 2, turns: 30 })
  expect(nextBirthday(born("02-29"), today)).toMatchObject({ day: "2027-03-01", turns: null })
  expect(nextBirthday(mia, today)).toBeNull()
  expect(
    birthdays([born("02-29"), born("01-02"), mia, born("12-31")], today, 30).map(({ person }) => person.id)
  ).toStrictEqual(["12-31", "01-02"])
})

it("takes a birthday without a year, but none that cannot be", () => {
  const typed = { ...EMPTY, name: " Mia " }
  expect(detailsOf(typed, 2026)).toStrictEqual({ name: "Mia", about: "", birthday: null, born: null, every: 30 })
  expect(detailsOf({ ...typed, date: "3", month: "04", every: "" }, 2026)).toMatchObject({
    birthday: "04-03",
    born: null,
    every: null
  })
  const wrong = [
    { date: "31", month: "04" },
    { date: "3" },
    { month: "04" },
    { born: "1990" },
    { date: "3", month: "04", born: "2027" },
    { name: " " }
  ]
  expect(wrong.map((more) => detailsOf({ ...typed, ...more }, 2026))).toStrictEqual(wrong.map(() => null))
  const known = { ...mia, birthday: "02-29", born: 1996, every: null }
  expect(detailsOf(typedOf(known), 2026)).toStrictEqual({
    name: mia.name,
    about: "",
    birthday: "02-29",
    born: 1996,
    every: null
  })
})

it("asks with the day and the time where you are", () => {
  const now = new Date(2026, 11, 31, 9, 5)
  expect(question("a", "How was my week?", now)).toStrictEqual({
    id: "a",
    words: "How was my week?",
    day: "2026-12-31",
    time: "09:05",
    offset: 0 - now.getTimezoneOffset()
  })
})

it("knows the quiet hours, also past midnight", () => {
  const night = { from: 21 * 60, to: 7 * 60 + 30 }
  expect([20 * 60 + 59, 21 * 60, 0, 449, 450].map((minute) => isQuiet(night, minute))).toStrictEqual([
    false,
    true,
    true,
    true,
    false
  ])
  expect(isQuiet({ from: 600, to: 600 }, 600)).toBe(false)
  expect([479, 480, 659, 660, 840, 1080, 1259, 1260].map((minute) => timeFor(night, minute)?.name)).toStrictEqual([
    undefined,
    "morning",
    "morning",
    undefined,
    "afternoon",
    "evening",
    "evening",
    undefined
  ])
  expect(["07:30", "23:59", "", "24:00"].map(minuteOf)).toStrictEqual([450, 1439, null, null])
  expect(timeOf(450)).toBe("07:30")
})

it.effect("turns reminders on for this phone, and keeps the quiet hours", () =>
  Effect.gen(function* () {
    const nudges = { here: false, key: "key", on: ["food" as const], quiet: { from: 1260, to: 450 } }
    const device = { endpoint: "https://fcm.googleapis.com/x", p256dh: "p".repeat(87), auth: "a".repeat(22) }
    const s = yield* HtmlScene.make(RemindersPage, { initialStanding: { permission: "default", installed: true } })
    s.loaded("nudges", nudges)
      .click(button("Turn on reminders"))
      .expectExact(Subscribe.make({ key: "key" }))
      .resolve(Subscribe, device)
      .expectExact(SetNudges.make({ payload: { _tag: "TurnOn", device } }))
      .resolve(SetNudges, undefined)
      .expect(HtmlLocator.role("status"))
      .toHaveText(/Reminders are on/u)
  })
)

it.effect("has every setting on one page", () =>
  Effect.gen(function* () {
    const now = new Date(2026, 11, 31)
    const props = { now, gym, address: "example.com", initialFeel: { sound: true, buzz: true }, canBuzz: true }
    const settings = Effect.fn(function* (android: boolean, mine = gym) {
      const s = yield* HtmlScene.make(SettingsPage, { ...props, gym: mine, android })
      return s
        .loaded("food", { eaten: [], goal: null, usual: [], weights: [{ day: "2026-12-31", kg: 105 }] })
        .loaded("german", { done: false, homework: [], hour: 17 })
        .loaded("nudges", { here: true, key: "key", on: [], quiet: { from: 1260, to: 450 } })
        .loaded("link", { address: null })
        .loaded("claude", { connected: true, adds: true, added: [] })
        .loaded("screen", { connected: true, days: [], apps: [] })
    })
    const cut = { next: plan("squat", 0, maxes), maxes }
    const light = yield* settings(false, { ...gym, pullUps: 3, programme: cut })
    light
      .click(button("More: Most pull-ups in one go"))
      .expectExact(Act.make({ payload: { _tag: "SetPullUps", most: 4 } }))
      .resolve(Act, null)
      .resolve(Cheer, undefined)
    const s = yield* settings(true)
    s.click(button("More: Gym sessions a week"))
      .expectExact(Act.make({ payload: { _tag: "SetGoal", sessions: 4 } }))
      .resolve(Act, null)
      .resolve(Cheer, undefined)
      .expect(HtmlLocator.role("main"))
      .toHaveText(/Goal saved\./u)
      .click(button("Use 170 g, for your weight"))
      .expectExact(Eat.make({ payload: { _tag: "SetGoal", day: "2026-12-31", grams: 170 } }))
      .resolve(Eat, undefined)
      .resolve(Cheer, undefined)
      .click(button("Use the version for a cut"))
      .expectExact(Act.make({ payload: { _tag: "SetCut", cut: true } }))
      .resolve(Act, null)
      .resolve(Cheer, undefined)
      .click(button("Stop reminding me at my computer"))
      .expectExact(Learn.make({ payload: { _tag: "SetHour", hour: null } }))
      .resolve(Learn, undefined)
      .resolve(Cheer, undefined)
      .type(HtmlLocator.label("Your Claude project"), " https://claude.ai/code/project/chan_1 ")
      .submit(HtmlLocator.label("Your Claude project"))
      .expectExact(KeepChatLink.make({ payload: { address: "https://claude.ai/code/project/chan_1" } }))
      .resolve(KeepChatLink, undefined)
      .resolve(Cheer, undefined)
      .click(button("Open phone settings"))
      .expectExact(Leave.make({ to: PHONE_SETTINGS }))
      .resolve(Leave, undefined)
      .click(button("Disconnect the phone"))
      .expectExact(StopPhone.make())
      .resolve(StopPhone, undefined)
      .resolve(Cheer, undefined)
      .click(button("Get a code"))
      .expectExact(AddDevice.make({}))
      .resolve(AddDevice, { code: "ABCD-EFGH" })
      .click(button("Sign out here"))
      .expectExact(SignOut.make({}))
      .fail(SignOut, HttpApiError.Unauthorized.make({}))
      .expectExact(Cheer.make({ feel: { kind: "trouble", words: null } }), LookAgain.make())
      .resolve(LookAgain, undefined)
      .resolve(Cheer, undefined)
    // There is no such screen on a computer.
    const computer = yield* settings(false)
    computer.expect(button("Open phone settings")).toBeAbsent()
  })
)

it.effect("goes through the morning, and folds it once you are ready", () =>
  Effect.gen(function* () {
    const day = "2027-01-04"
    const at = Effect.fnUntraced(function* (hour: number, steps: ReadonlyArray<"shower" | "ready" | "phone">) {
      const s = yield* HtmlScene.make(TodayPage, { now: new Date(2027, 0, 4), gym, android: true, hour })
      return s
        .loaded("food", { eaten: [], goal: null, usual: [], weights: [] })
        .loaded("water", { drinks: [], food: [], watch: null })
        .loaded("sleep", { minutes: 480, week: null })
        .loaded("morning", { done: false, steps })
        .loaded("health", [])
        .loaded("german", { done: false, homework: [], hour: null })
        .loaded("lastNight", { current: null, noted: [], finished: [] })
        .loaded("people", [])
    })
    const step = (name: RegExp) => HtmlLocator.role("button", { name })
    const s = yield* at(7.1, ["shower"])
    s.expect(HtmlLocator.role("heading", { name: "Your morning, 1 of 6" }))
      .toExist()
      .expect(step(/Shower/u))
      .toHaveAttribute("aria-pressed", "true")
      .click(step(/glass of water/u))
      .resolve(NewId, "a")
      .expectExact(
        Drink.make({ payload: { _tag: "Drink", id: "a", day, ml: 500 } }),
        Cheer.make({ feel: logged("+500 ml") })
      )
      .resolve(Drink, undefined)
      .resolve(Cheer, undefined)
      .click(step(/of German/u))
      .expectExact(
        Learn.make({ payload: { _tag: "MarkDay", day, done: true } }),
        Cheer.make({ feel: logged("German done!") })
      )
      .resolve(Learn, undefined)
      .resolve(Cheer, undefined)
      .click(step(/Do the exercises/u))
      .expectExact(MarkMorning.make({ payload: { day, done: true } }), Cheer.make({ feel: logged() }))
      .resolve(MarkMorning, undefined)
      .resolve(Cheer, undefined)
      .click(step(/Get dressed/u))
      .expectExact(
        MarkMorning.make({ payload: { day, done: true, step: "ready" } }),
        Cheer.make({ feel: { kind: "goal", words: "Ready to go!" } })
      )
      .resolve(MarkMorning, undefined)
      .resolve(Cheer, undefined)
    const heading = HtmlLocator.role("heading", { name: /Your morning/u })
    const gone = yield* at(8, ["ready"])
    gone
      .expect(heading)
      .toBeAbsent()
      .click(button("Show my bus"))
      .expectExact(Leave.make({ to: SHOW_BUS }))
    gone.resolve(Leave, undefined)
    const later = yield* at(14, [])
    later.expect(heading).toBeAbsent().expect(button("Show my bus")).toBeAbsent()
    const night = HtmlLocator.role("heading", { name: "Your night, 0 of 3" })
    later.expect(night).toBeAbsent()
    const late = yield* at(21.5, [])
    late
      .expect(night)
      .toExist()
      .expect(step(/22:00.*Put your phone away/u))
      .toExist()
      .click(step(/phone away/u))
      .expectExact(
        MarkMorning.make({ payload: { day, done: true, step: "phone" } }),
        Cheer.make({ feel: { kind: "goal", words: "Good night!" } })
      )
      .resolve(MarkMorning, undefined)
      .resolve(Cheer, undefined)
    const away = yield* at(22.5, ["phone"])
    away.expect(HtmlLocator.role("heading", { name: /Your night/u })).toBeAbsent()
  })
)

it.effect("notes a weight, also for a morning that you forgot", () =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(Body, { now: new Date(2026, 11, 31) })
    s.loaded("food", { eaten: [], goal: null, usual: [], weights: [] })
      .loaded("sleep", { minutes: null, week: null })
      .type(HtmlLocator.label("Your weight, kg"), "104,6")
      .type(HtmlLocator.label("Day"), "2026-12-30")
      .click(button("Save"))
      .expectExact(
        Eat.make({ payload: { _tag: "Weigh", day: "2026-12-30", kg: 104.6 } }),
        Cheer.make({ feel: logged("104.6 kg") })
      )
      .resolve(Eat, undefined)
      .resolve(Cheer, undefined)
      .expect(HtmlLocator.role("status"))
      .toHaveText("Weight saved.")
  })
)

it("celebrates a goal once, with what takes you over it", () => {
  const drink = (before: number, after: number) => towards("+500 ml", { before, after, goal: 3500 }, "Reached!")
  expect(drink(0, 500)).toStrictEqual(logged("+500 ml"))
  expect(drink(3000, 3500)).toStrictEqual({ kind: "goal", words: "Reached!" })
  expect(drink(3500, 4000)).toStrictEqual(logged("+500 ml"))
  // The watch counted more, so this drink changes nothing.
  expect(drink(3600, 3600)).toStrictEqual(logged("+500 ml"))
})

it.effect("asks before Claude may read, and only when it is Claude", () =>
  Effect.gen(function* () {
    const back = "https://claude.ai/api/mcp/auth_callback"
    const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    const search = (to: string) =>
      `?${new URLSearchParams({ response_type: "code", client_id: "claude", redirect_uri: to, code_challenge: challenge, code_challenge_method: "S256", state: "s", scope: "read write" }).toString()}`
    const asked = {
      client: "claude" as const,
      back: back as "https://claude.ai/api/mcp/auth_callback",
      challenge,
      state: "s",
      add: true
    }
    expect(readAsked(search(back))).toStrictEqual(asked)
    expect(readAsked(search("https://example.com/"))).toBeNull()
    expect(readAsked("")).toBeNull()

    const s = yield* HtmlScene.make(ConnectPage, { asked, address: "example.com" })
    s.loaded("claude", { connected: false, adds: false, added: [] })
      .click(button("Allow reading and adding"))
      .expectExact(AllowClaude.make({ payload: asked }))
      .resolve(AllowClaude, { to: `${back}?code=c` })
      .expectExact(Leave.make({ to: `${back}?code=c` }))
      .resolve(Leave, undefined)

    const less = yield* HtmlScene.make(ConnectPage, { asked, address: "example.com" })
    less
      .loaded("claude", { connected: false, adds: false, added: [] })
      .click(button("Allow only reading"))
      .expectExact(AllowClaude.make({ payload: { ...asked, add: false } }))
      .resolve(AllowClaude, { to: back })
      .resolve(Leave, undefined)

    const look = yield* HtmlScene.make(ConnectPage, { asked: null, address: "example.com" })
    look
      .loaded("claude", {
        connected: true,
        adds: true,
        added: [{ id: "a", day: "2027-01-01", what: "500 ml of water" }]
      })
      .click(button("Take back 500 ml of water"))
      .expectExact(UndoClaude.make({ payload: { id: "a" } }))
      .resolve(UndoClaude, undefined)
      .click(button("Disconnect"))
      .expectExact(StopClaude.make())
      .resolve(StopClaude, undefined)
      .expect(HtmlLocator.role("status"))
      .toHaveText(/Disconnected/u)
  })
)

it.effect("lets the Android app in only after a tap, and goes back to that app", () =>
  Effect.gen(function* () {
    const challenge = "a".repeat(64)
    const s = yield* HtmlScene.make(PhonePage, { challenge })
    s.click(button("Connect"))
      .expectExact(AllowPhone.make({ payload: { challenge } }))
      .resolve(AllowPhone, { code: "c" })
      .expectExact(Leave.make({ to: backToApp("c") }))
      .resolve(Leave, undefined)
  })
)

it("says how long you were on your phone", () => {
  expect([45, 60, 125].map(spent)).toStrictEqual(["45 min", "1 h", "2 h 5 min"])
  const days = [
    { day: "2027-01-01", minutes: 10 },
    { day: "2026-12-31", minutes: 100 },
    { day: "2026-12-30", minutes: 201 }
  ]
  // Today is not over.
  expect(usually(days, "2027-01-01")).toBe(151)
  expect(usually([], "2027-01-01")).toBeNull()
})

it("reads goals as you type them", () => {
  expect([francs(1_234_567), francs(950), francs(0)]).toStrictEqual(["CHF 1’234’567", "CHF 950", "CHF 0"])
  const row = { id: "tax" as const, saved: "1'200", target: "6000" }
  expect(goalsOf([row, { id: "buffer", saved: "", target: "" }])).toStrictEqual([
    { id: "tax", saved: 1200, target: 6000 },
    { id: "buffer", saved: 0, target: null }
  ])
  expect(["-1", "12.5", "much"].map((target) => goalsOf([{ ...row, target }]))).toStrictEqual([null, null, null])
})

it.effect("changes what is put aside, and keeps the other goals", () =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(MoneyPage, {})
    s.loaded("goals", [{ id: "tax", saved: 100, target: 6000 }])
      .click(button("Update"))
      .click(button("Save"))
      .expectExact(
        ManageMoney.make({
          payload: [
            { id: "tax", saved: 100, target: 6000 },
            { id: "buffer", saved: 0, target: null },
            { id: "pillar", saved: 0, target: null }
          ]
        })
      )
      .resolve(ManageMoney, undefined)
      .expect(button("Update"))
      .toExist()
  })
)

const episode = {
  id: "one",
  title: "Year in review",
  at: Date.UTC(2026, 11, 22, 12),
  length: 8238,
  url: "https://example.com/a.mp3"
}

it("says how much of an episode is left, and keeps the newest spots", () => {
  expect([0, 65.9, 3725].map(clock)).toStrictEqual(["0:00", "1:05", "1:02:05"])
  expect([10, 600, 7200, 8238].map(long)).toStrictEqual(["1 min", "10 min", "2 h", "2 h 17 min"])
  const spot = { id: "one", at: 4638, done: false }
  expect(leftOf(episode, [])).toBe("2 h 17 min")
  expect(leftOf(episode, [spot])).toBe("1 h left")
  expect(leftOf(episode, [{ ...spot, done: true }])).toBe("Played")
  expect(leftOf({ ...episode, length: null }, [spot])).toBeNull()
  const many = Array.from({ length: 50 }, (_, n) => ({ id: String(n), at: n, done: false }))
  expect(withSpot(many, spot).at(-1)).toStrictEqual(spot)
  expect(withSpot(many, spot)).toHaveLength(50)
  expect(withSpot([spot], { ...spot, at: 5 })).toStrictEqual([{ ...spot, at: 5 }])
})

it.effect("plays a podcast, and lets you move in it", () =>
  Effect.gen(function* () {
    const other = { ...episode, id: "two", title: "The week ahead" }
    const now: Now = {
      episode,
      speed: 1,
      spots: [{ id: "one", at: 60, done: false }],
      on: true,
      playing: false,
      at: 60,
      length: 8238,
      trouble: false
    }
    const s = yield* HtmlScene.make(PodcastPage, { initialNow: now })
    s.loaded("episodes", [episode, other])
      .click(button("Play"))
      .expectExact(Control.make({ action: { _tag: "Toggle" } }))
      .resolve(Control, undefined)
      .click(button("Ahead 30 seconds"))
      .expectExact(Control.make({ action: { _tag: "Skip", by: 30 } }))
      .resolve(Control, undefined)
      .click(button("Speed 1"))
      .expectExact(Control.make({ action: { _tag: "SetSpeed", speed: 1.25 } }))
      .resolve(Control, undefined)
      // The one you listen to is above the others, not among them.
      .expect(button(/Year in review/u))
      .toBeAbsent()
      .click(button(/The week ahead/u))
      .expectExact(Control.make({ action: { _tag: "Play", episode: other } }))
      .resolve(Control, undefined)
  })
)
