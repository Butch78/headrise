import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Act, LookAgain, SignIn } from "../app/client.ts"
import { SaveDraft } from "../app/draft.ts"
import { GymPage } from "../app/GymPage.ts"
import { goalFor } from "../app/FoodPage.ts"
import { dayName, daysThisWeek, kg } from "../app/parts.ts"
import { SignInPage } from "../app/SignInPage.ts"
import { Workout, WorkoutEvents } from "../app/Workout.ts"
import type { Gym } from "../src/api.ts"
import { outline } from "../src/garmin.ts"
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
