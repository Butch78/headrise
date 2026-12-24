import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Act, LookAgain, SignIn } from "../app/client.ts"
import { SaveDraft } from "../app/draft.ts"
import { GymPage } from "../app/GymPage.ts"
import { goalFor } from "../app/FoodPage.ts"
import { activeThisWeek, usual } from "../app/HealthPage.ts"
import { dayName, daysThisWeek, kg, withoutEchoes } from "../app/parts.ts"
import { SignInPage } from "../app/SignInPage.ts"
import { Workout, WorkoutEvents } from "../app/Workout.ts"
import type { German, Gym } from "../src/api.ts"
import { DECK } from "../src/deck.ts"
import { isRight, next, readWords, solved } from "../app/exercise.ts"
import { reminder } from "../src/remind.ts"
import { outline, understand } from "../src/garmin.ts"
import { plan } from "../src/nsuns.ts"

const maxes = { bench: 90, squat: 107.5, deadlift: 135, press: 55 }
const gym: Gym = {
  programme: { next: plan("volume", 4, maxes), maxes },
  goal: 3,
  sessions: [{ at: 10, source: "plan", workout: "volume", reps: 0 }],
  last: 10
}
const page = (gym: Gym) => HtmlScene.make(GymPage, { gym, address: "example.com", initialDraft: null })
const button = (name: string) => HtmlLocator.role("button", { name })
const top = button("Set 3: 102.5 kg, 1 or more repeats")

describe("the app", () => {
  it.effect("ticks off sets and hands over the repeats", () =>
    Effect.gen(function*() {
      const next = plan("volume", 4, maxes)
      const props = { plan: next, session: "a", busy: false, initialDraft: { session: "a", ticked: ["0-0"], reps: 3 } }
      const s = yield* HtmlScene.make(Workout, props)
      s.expect(button("Set 1: 80 kg, 5 repeats")).toHaveAttribute("aria-pressed", "true")
        .click(top)
        .expect(top).toHaveAttribute("aria-pressed", "true")
        .expectExact(SaveDraft.make({ draft: { session: "a", ticked: ["0-0", "0-2"], reps: 3 } }))
        .resolve(SaveDraft, undefined)
        .click(button("More: How many with 102.5 kg?"))
        .resolve(SaveDraft, undefined)
        .click(button("I did this"))
        .emitted(WorkoutEvents.Finished({ reps: 4 }))
      // Ticks from another session do not count for this one.
      const other = yield* HtmlScene.make(Workout, { ...props, session: "b" })
      other.expect(button("Set 1: 80 kg, 5 repeats")).toHaveAttribute("aria-pressed", "false")
    }))

  it.effect("takes a session back, and looks again when another device was first", () =>
    Effect.gen(function*() {
      const s = yield* page(gym)
      const undo = HtmlLocator.role("button", { name: /Take back/ })
      s.click(undo)
        .expectExact(Act.make({ payload: { _tag: "Undo", last: 10 } }))
        .resolve(Act, null)
        .expect(HtmlLocator.role("status")).toHaveText("Taken back.")
        .click(undo)
        .fail(Act, new HttpApiError.Conflict({}))
        .expect(HtmlLocator.role("alert")).toHaveText(/already saved/)
        .resolve(LookAgain, undefined)
    }))

  it.effect("signs in with the code from the address, and says when it is no good", () =>
    Effect.gen(function*() {
      const s = yield* HtmlScene.make(SignInPage, { initialCode: "ABCD-EFGH" })
      s.expectExact(SignIn.make({ payload: { code: "ABCD-EFGH" } }))
        .fail(SignIn, new HttpApiError.Forbidden({}))
        .expect(HtmlLocator.role("alert")).toHaveText(/Get a new one/)
    }))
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
  expect([" 82,5", "82.5", "19", "", "ten", "501"].map(kg)).toEqual([82.5, 82.5, null, null, null, null])
})

it("names the day where you are, and picks a goal for your weight", () => {
  expect(dayName(new Date(2027, 0, 1, 0, 5))).toBe("2027-01-01")
  expect(dayName(new Date(2027, 0, 1, 23, 55), 1)).toBe("2026-12-31")
  expect([80, 82.4, 40, 250].map(goalFor)).toEqual([130, 130, 65, 300])
})

it("names Garmin's fields without telling what is in them", () => {
  const said = outline([
    { day: "2026-12-24", steps: 8123, vo2Max: {}, name: "Morning Walk", at: "2026-12-24 07:00:00", "2026-12-24": { hr: [[1, 62], [2, null]] } },
    { day: "2026-12-23", steps: null }
  ])
  expect(said).toEqual([
    "[].day: date", "[].steps: number or nothing", "[].vo2Max: empty", "[].name: text", "[].at: date and time",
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
  Effect.gen(function*() {
    const day = "2026-12-23"
    const { days, workouts } = yield* understand({
      data: [
        {
          calendarDate: day,
          source: "watch",
          movement: { steps: { value: 8123, goal: 7500 }, pushes: {} },
          heartRate: { restingValue: 54 },
          stress: { avgLevel: 31 },
          bodyBattery: { latestValue: 40, maxValue: 88 },
          intensityMinutes: { goal: 150, moderate: 20, vigorous: 10 }
        },
        { calendarDate: day, movement: { steps: { value: 12, goal: 7500 } } },
        { calendarDate: "2026-12-24", movement: { steps: { goal: 7500 } }, heartRate: {}, bodyBattery: {}, stress: { avgLevel: -1 } }
      ]
    }, [
      activity(1, "walking", `${day} 08:00:00`, 1500),
      activity(2, "casual_walking", `${day} 12:00:00`, 60),
      activity(3, "strength_training", `${day} 18:00:00`, 3600),
      activity(4, "strength_training", `${day} 19:30:00`, 20)
    ])
    expect(days).toEqual([
      { day, steps: 8123, goal: 7500, walks: 1, active: 40, resting: 54, stress: 31, battery: 40, charged: 88 },
      { day: "2026-12-24", steps: null, goal: 7500, walks: 0, active: null, resting: null, stress: null, battery: null, charged: null }
    ])
    expect(workouts).toEqual([{ id: 3, at: 3000 }])
    expect(yield* understand({ data: [] }, null)).toEqual({ days: [], workouts: [] })
    expect((yield* Effect.flip(understand({ days: [] }, []))).message).toContain("does not know")
  }))

it("compares with your usual, and counts one session a day", () => {
  const day = (day: string, resting: number | null, active: number | null) =>
    ({ day, resting, active, steps: null, goal: null, walks: 0, stress: null, battery: null, charged: null })
  const days = [day("2026-12-24", 70, 10), day("2026-12-21", 50, 30), day("2026-12-20", 52, 99)]
  expect(usual(days, "resting")).toBeNull()
  expect(usual([...days, day("2026-12-19", 54, 0), day("2026-12-18", 50, 0), day("2026-12-17", 54, 0)], "resting")).toBe(52)
  // 21 December 2026 is a Monday.
  expect(activeThisWeek(days, new Date(2026, 11, 24))).toBe(40)
  const at = (hour: number) => new Date(2026, 11, 24, hour).getTime()
  const session = (source: "plan" | "watch", at: number) => ({ at, source, workout: null, reps: null })
  const [plan, echo, alone] = [session("plan", at(9)), session("watch", at(8)), session("watch", at(8) - 86_400_000)]
  expect(withoutEchoes([plan, echo, alone])).toEqual([plan, alone])
})

it("has a deck without slips", () => {
  expect(new Set(DECK.map((card) => card.id)).size).toBe(DECK.length)
  for (const { ask, answers, hint } of DECK) {
    expect(answers.every((answer) => answer !== "" && answer === answer.trim()), ask).toBe(true)
    expect(ask.split("___").length, ask).toBeLessThan(3)
    if (ask.includes("___")) expect(hint, ask).not.toBeNull()
    // A noun is learned with its article.
    if (ask.startsWith("the ") && !ask.startsWith("the day")) expect(answers[0]).toMatch(/^(der|die|das) [A-ZÄÖÜ]/)
  }
})

it("judges answers by the word, not by how it is typed", () => {
  const back = { ask: "the back", answers: ["der Rücken"] }
  const decomposed = "der Rücken".normalize("NFD")
  for (const typed of ["der Rücken", " der ruecken ", "Der Rücken.", decomposed]) expect(isRight(typed, back), typed).toBe(true)
  for (const typed of ["", "die Rücken", "Rücken", "der Rucken"]) expect(isRight(typed, back), typed).toBe(false)
  expect(isRight("strasse", { answers: ["Straße"] })).toBe(true)
  expect(solved({ ask: "Er ___ heute arbeiten.", answers: ["muss"] })).toBe("Er muss heute arbeiten.")
})

it("asks what is due before something new, and nothing twice in a row", () => {
  const german: German = { answers: 0, learned: [], words: [{ id: "w", de: "der Kurs | der Lehrgang", en: "the course" }], homework: [], hour: 17 }
  const day = "2026-12-24"
  expect(next(german, day, [])).toMatchObject({ id: "w", box: 0, answers: ["der Kurs", "der Lehrgang"] })
  expect(next(german, day, ["w"])?.id).toBe(DECK[0]!.id)
  const learned = [{ card: "w", box: 2, due: "2026-12-27" }, { card: DECK[5]!.id, box: 1, due: day }]
  expect(next({ ...german, learned }, day, [])).toMatchObject({ id: DECK[5]!.id, box: 1 })
  expect(next({ ...german, learned }, day, [DECK[5]!.id])?.id).toBe(DECK[0]!.id)
  const all = ["w", ...DECK.map((card) => card.id)].map((card) => ({ card, box: 3, due: "2027-01-01" }))
  expect(next({ ...german, learned: all }, day, [])).toBeNull()
})

it("reads word lists the way they are pasted", () => {
  expect(readWords([
    "Here are your words:",
    "der Kurs = the course",
    "* **die Hausaufgabe** = homework",
    "2. das Heft - the exercise book",
    "die E-Mail\tthe e-mail",
    "der Kurs = the class",
    "sich freuen – to be glad",
    "="
  ].join("\n"))).toEqual([
    { de: "der Kurs", en: "the class" },
    { de: "die Hausaufgabe", en: "homework" },
    { de: "das Heft", en: "the exercise book" },
    { de: "die E-Mail", en: "the e-mail" },
    { de: "sich freuen", en: "to be glad" }
  ])
})

it("reminds you of homework and practice, in the evening only", () => {
  const at = (hour: number) => new Date(2026, 11, 31, hour)
  const homework = [
    { what: "Page 34", due: "2026-12-30" },
    { what: "Essay", due: "2026-12-31" },
    { what: "Words", due: "2027-01-01" },
    { what: "Later", due: "2027-01-02" }
  ]
  const say = (hour: number, answers: number, list = homework) => reminder({ homework: list, hour: 17, answers }, at(hour))
  expect(say(17, 9)).toBe("Page 34: overdue. Essay: due today. Words: due tomorrow. 1 exercise left today.")
  expect([say(16, 0), say(22, 0), say(18, 10, []), say(18, 12, homework.slice(3))]).toEqual([null, null, null, null])
  expect(say(18, 0, [])).toBe("10 exercises left today.")
})
