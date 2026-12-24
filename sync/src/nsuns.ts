// nSuns 5/3/1 LP, exactly as core/src/gym.rs reckons it. test/nsuns.json holds what that program
// says, and the tests of both sides compare themselves with it.
import { Schema } from "effect"

export const LiftId = Schema.Literals(["bench", "squat", "deadlift", "press"])
export type LiftId = typeof LiftId.Type
export const LIFTS = LiftId.literals

export const LIFT_NAMES: Record<LiftId, string> = {
  bench: "Bench press",
  squat: "Squat",
  deadlift: "Deadlift",
  press: "Overhead press"
}

export const WorkoutId = Schema.Literals(["volume", "squat", "press", "deadlift", "bench"])
export type WorkoutId = typeof WorkoutId.Type

export const Maxes = Schema.Struct({
  bench: Schema.Number,
  squat: Schema.Number,
  deadlift: Schema.Number,
  press: Schema.Number
})
export type Maxes = typeof Maxes.Type

export const Set = Schema.Struct({
  kg: Schema.Number,
  reps: Schema.Int,
  /** As many as you can do well, at least `reps`. */
  orMore: Schema.Boolean
})
export type Set = typeof Set.Type

export const Exercise = Schema.Struct({ name: Schema.String, sets: Schema.Array(Set) })
export type Exercise = typeof Exercise.Type

/** Percent of the training max, and repeats. */
type Sets = ReadonlyArray<readonly [percent: number, reps: number]>

const VOLUME: Sets = [[65, 8], [75, 6], [85, 4], [85, 4], [85, 4], [80, 5], [75, 6], [70, 7], [65, 8]]
const HEAVY: Sets = [[75, 5], [85, 3], [95, 1], [90, 3], [85, 3], [80, 3], [75, 5], [70, 5], [65, 5]]
const HEAVY_DEADLIFT: Sets = [[75, 5], [85, 3], [95, 1], [90, 3], [85, 3], [80, 3], [75, 3], [70, 3], [65, 3]]
const HEAVY_BENCH: Sets = [[75, 5], [85, 3], [95, 1], [90, 3], [85, 5], [80, 3], [75, 5], [70, 3], [65, 5]]
const SECOND: Sets = [[50, 6], [60, 5], [70, 3], [70, 5], [70, 7], [70, 4], [70, 6], [70, 8]]
const SECOND_LEGS: Sets = [[50, 5], ...SECOND.slice(1)]

/** The set that decides whether the training max goes up: as many as you can with 95%. */
const TOP = 2

interface Workout {
  readonly id: WorkoutId
  readonly main: LiftId
  readonly sets: Sets
  readonly second: string
  /** The main lift that the second one is reckoned from, and its share of that training max. */
  readonly from: readonly [LiftId, number]
  readonly secondSets: Sets
}

const WORKOUTS: ReadonlyArray<Workout> = [
  { id: "volume", main: "bench", sets: VOLUME, second: "Overhead press", from: ["press", 1], secondSets: SECOND },
  { id: "squat", main: "squat", sets: HEAVY, second: "Sumo deadlift", from: ["deadlift", 0.9], secondSets: SECOND_LEGS },
  { id: "press", main: "press", sets: HEAVY, second: "Incline bench press", from: ["bench", 0.8], secondSets: SECOND },
  { id: "deadlift", main: "deadlift", sets: HEAVY_DEADLIFT, second: "Front squat", from: ["squat", 0.8], secondSets: SECOND_LEGS },
  { id: "bench", main: "bench", sets: HEAVY_BENCH, second: "Close-grip bench press", from: ["bench", 0.85], secondSets: SECOND }
]

/** The bench is trained twice a week, and only the heavy day has a set that decides. */
const decides = (workout: Workout) => workout.id !== "volume"

/** The four-day version leaves out the press day. */
const after = (last: string | null, days: number): Workout => {
  const from = WORKOUTS.findIndex((w) => w.id === last) + 1
  const order = [...WORKOUTS.slice(from), ...WORKOUTS.slice(0, from)]
  return order.find((w) => days >= 5 || w.id !== "press")!
}

/** What the smallest pair of plates allows, and never less than the bar. */
export const onTheBar = (kg: number) => Math.max(Math.round(kg / 2.5) * 2.5, 20)

// The desktop reckons with 32 bits. Without this, a weight halfway between two could differ.
const f = Math.fround

export const Plan = Schema.Struct({
  workout: WorkoutId,
  exercises: Schema.Array(Exercise),
  /** The weight of the set whose repeats decide, if this workout has one. */
  top: Schema.NullOr(Schema.Number)
})
export type Plan = typeof Plan.Type

/** The session after `last`. */
export const plan = (last: string | null, days: number, maxes: Maxes): Plan => {
  const workout = after(last, days)
  const sets = (sets: Sets, max: number, main: boolean): ReadonlyArray<Set> =>
    sets.map(([percent, reps], n) => ({
      kg: onTheBar(f(f(max * percent) / 100)),
      reps,
      orMore: main && (n + 1 === sets.length || (n === TOP && decides(workout)))
    }))
  const main = sets(workout.sets, f(maxes[workout.main]), true)
  const [from, share] = workout.from
  return {
    workout: workout.id,
    top: decides(workout) ? main[TOP]!.kg : null,
    exercises: [
      { name: LIFT_NAMES[workout.main], sets: main },
      { name: workout.second, sets: sets(workout.secondSets, f(f(maxes[from]) * f(share)), false) }
    ]
  }
}

/** The lift that goes up after this many repeats in the set that decides, and by how many kg. */
export const raise = (id: WorkoutId, reps: number): { readonly lift: LiftId; readonly kg: number } | null => {
  const workout = WORKOUTS.find((w) => w.id === id)!
  if (!decides(workout) || reps < 2) return null
  const legs = workout.main === "squat" || workout.main === "deadlift"
  return { lift: workout.main, kg: reps < 4 || (reps < 6 && !legs) ? 2.5 : 5 }
}
