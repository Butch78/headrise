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
  bench: Schema.Finite,
  squat: Schema.Finite,
  deadlift: Schema.Finite,
  press: Schema.Finite
})
export type Maxes = typeof Maxes.Type

export const Set = Schema.Struct({
  kg: Schema.Finite,
  reps: Schema.Int,
  /** As many as you can do well, at least `reps`. */
  orMore: Schema.Boolean
})
export type Set = typeof Set.Type

export const Exercise = Schema.Struct({ name: Schema.String, sets: Schema.Array(Set) })
export type Exercise = typeof Exercise.Type

/** Smaller work without a training max: the weight is the one you can do that many repeats with. */
export const Extra = Schema.Struct({ name: Schema.String, sets: Schema.Int, reps: Schema.String, unit: Schema.String })
export type Extra = typeof Extra.Type

/** Percent of the training max, and repeats. */
type Sets = ReadonlyArray<readonly [percent: number, reps: number]>

const VOLUME: Sets = [
  [65, 8],
  [75, 6],
  [85, 4],
  [85, 4],
  [85, 4],
  [80, 5],
  [75, 6],
  [70, 7],
  [65, 8]
]
const HEAVY: Sets = [
  [75, 5],
  [85, 3],
  [95, 1],
  [90, 3],
  [85, 3],
  [80, 3],
  [75, 5],
  [70, 5],
  [65, 5]
]
const HEAVY_DEADLIFT: Sets = [
  [75, 5],
  [85, 3],
  [95, 1],
  [90, 3],
  [85, 3],
  [80, 3],
  [75, 3],
  [70, 3],
  [65, 3]
]
const HEAVY_BENCH: Sets = [
  [75, 5],
  [85, 3],
  [95, 1],
  [90, 3],
  [85, 5],
  [80, 3],
  [75, 5],
  [70, 3],
  [65, 5]
]
const SECOND: Sets = [
  [50, 6],
  [60, 5],
  [70, 3],
  [70, 5],
  [70, 7],
  [70, 4],
  [70, 6],
  [70, 8]
]
const SECOND_LEGS: Sets = [[50, 5], ...SECOND.slice(1)]

// While you eat less: fewer heavy sets, none close to your limit, and the week starts with the incline.
const CUT_HEAVY: Sets = [
  [70, 5],
  [80, 5],
  [90, 5],
  [80, 6],
  [80, 6],
  [75, 8]
]
const CUT_DEADLIFT: Sets = [
  [60, 5],
  [70, 5],
  [75, 5],
  [75, 5]
]
const CUT_INCLINE: Sets = [
  [70, 8],
  [80, 6],
  [85, 6],
  [85, 6],
  [80, 8]
]
const CUT_ROMANIAN: Sets = [
  [50, 8],
  [55, 8],
  [55, 8]
]

/** The set that decides whether the training max goes up: as many as you can with 95%, or 90% in a cut. */
const TOP = 2

interface Part {
  readonly name: string
  /** The main lift that this one is reckoned from, and its share of that training max. */
  readonly of: readonly [LiftId, number]
  readonly sets: Sets
}

interface Workout {
  readonly id: WorkoutId
  /** The first one is what the day is about. */
  readonly parts: readonly [Part, ...Array<Part>]
  readonly extras: ReadonlyArray<Extra>
}

const main = (lift: LiftId, sets: Sets): Part => ({ name: LIFT_NAMES[lift], of: [lift, 1], sets })
const part = (name: string, lift: LiftId, share: number, sets: Sets): Part => ({ name, of: [lift, share], sets })
const extra = (name: string, sets: number, reps: string, unit = "repeats"): Extra => ({ name, sets, reps, unit })

const WORKOUTS: readonly [Workout, ...Array<Workout>] = [
  { id: "volume", parts: [main("bench", VOLUME), part("Overhead press", "press", 1, SECOND)], extras: [] },
  { id: "squat", parts: [main("squat", HEAVY), part("Sumo deadlift", "deadlift", 0.9, SECOND_LEGS)], extras: [] },
  { id: "press", parts: [main("press", HEAVY), part("Incline bench press", "bench", 0.8, SECOND)], extras: [] },
  {
    id: "deadlift",
    parts: [main("deadlift", HEAVY_DEADLIFT), part("Front squat", "squat", 0.8, SECOND_LEGS)],
    extras: []
  },
  {
    id: "bench",
    parts: [main("bench", HEAVY_BENCH), part("Close-grip bench press", "bench", 0.85, SECOND)],
    extras: []
  }
]

/** Four sessions, and the deadlift last, so that it is the one that slides in a busy week. */
const CUT_WORKOUTS: readonly [Workout, ...Array<Workout>] = [
  {
    id: "volume",
    parts: [part("Incline bench press", "bench", 0.8, CUT_INCLINE)],
    extras: [
      extra("Chest-supported row", 4, "8-10"),
      extra("Lat pulldown", 3, "10-12"),
      extra("Lateral raise", 4, "12-20"),
      extra("Triceps pushdown", 3, "10-15")
    ]
  },
  {
    id: "squat",
    parts: [main("squat", CUT_HEAVY), part("Romanian deadlift", "deadlift", 1, CUT_ROMANIAN)],
    extras: [
      extra("Lateral raise", 3, "12-20"),
      extra("Calf raise", 3, "10-15"),
      extra("Pallof press", 3, "10-12", "each side")
    ]
  },
  {
    id: "bench",
    parts: [main("bench", CUT_HEAVY)],
    extras: [
      extra("Pull-up or pulldown", 4, "6-10"),
      extra("Seated cable row", 3, "10-12"),
      extra("Lateral raise", 4, "12-20"),
      extra("Biceps curl", 3, "8-12"),
      extra("One-dumbbell carry", 2, "30-40", "m each side")
    ]
  },
  {
    id: "deadlift",
    parts: [main("deadlift", CUT_DEADLIFT)],
    extras: [
      extra("Leg press", 3, "10-12"),
      extra("Lateral raise", 4, "12-20"),
      extra("Incline curl", 3, "10-12"),
      extra("Overhead triceps extension", 3, "10-15"),
      extra("Plank", 3, "30-45", "seconds")
    ]
  }
]

/** What the setting for the number of days says in a cut. Older versions take it for four days. */
export const CUT = 0

/** The bench is trained twice a week, and only the heavy day has a set that decides. In a cut, you raise the squat and the deadlift yourself. */
const decides = (id: WorkoutId, cut: boolean) => (cut ? id === "bench" : id !== "volume")

/** The four-day version leaves out the press day. */
const after = (last: string | null, days: number): Workout => {
  const all = days === CUT ? CUT_WORKOUTS : WORKOUTS
  const [first] = all
  const from = all.findIndex((w) => w.id === last) + 1
  const order = [...all.slice(from), ...all.slice(0, from)]
  return order.find((w) => days === CUT || days >= 5 || w.id !== "press") ?? first
}

/** What the smallest pair of plates allows, and never less than the bar. */
export const onTheBar = (kg: number) => Math.max(Math.round(kg / 2.5) * 2.5, 20)

// The desktop reckons with 32 bits. Without this, a weight halfway between two could differ.
const f = Math.fround

export const Plan = Schema.Struct({
  workout: WorkoutId,
  cut: Schema.Boolean,
  exercises: Schema.Array(Exercise),
  extras: Schema.Array(Extra),
  /** The weight of the set whose repeats decide, if this workout has one. */
  top: Schema.NullOr(Schema.Finite)
})
export type Plan = typeof Plan.Type

/** The session after `last`. */
export const plan = (last: string | null, days: number, maxes: Maxes): Plan => {
  const workout = after(last, days)
  const cut = days === CUT
  const exercises = workout.parts.map(({ name, of: [lift, share], sets }, p) => {
    const max = f(f(maxes[lift]) * f(share))
    return {
      name,
      sets: sets.map(([percent, reps], n) => ({
        kg: onTheBar(f(f(max * percent) / 100)),
        reps,
        // In a cut only the set that decides is open-ended.
        orMore: p === 0 && ((!cut && n + 1 === sets.length) || (n === TOP && decides(workout.id, cut)))
      }))
    }
  })
  return {
    workout: workout.id,
    cut,
    exercises,
    extras: workout.extras,
    top: decides(workout.id, cut) ? (exercises[0]?.sets[TOP]?.kg ?? null) : null
  }
}

/** The lift that goes up after this many repeats in the set that decides, and by how many kg. */
export const raise = (
  id: WorkoutId,
  reps: number,
  cut: boolean
): { readonly lift: LiftId; readonly kg: number } | null => {
  const lift = WORKOUTS.find((w) => w.id === id)?.parts[0].of[0]
  if (lift === undefined || !decides(id, cut) || reps < (cut ? 6 : 2)) {
    return null
  }
  const legs = lift === "squat" || lift === "deadlift"
  if (cut) {
    return { lift, kg: 2.5 }
  }
  return { lift, kg: reps < 4 || (reps < 6 && !legs) ? 2.5 : 5 }
}

/** The place in the plan that is for pull-ups, before anybody said how many they can do. */
const PULL_UPS = "Pull-up or pulldown"
/** With this many in one go, pull-ups alone are enough work. */
const ENOUGH = 8

/** Sets pull-ups to about two thirds of the most you can do, and adds pulldowns while that is only a few. */
export const withPullUps = (plan: Plan, most: number | null): Plan => {
  if (most === null) {
    return plan
  }
  const pulldowns: Extra = { name: "Lat pulldown", sets: 3, reps: "8-12", unit: "repeats" }
  return {
    ...plan,
    extras: plan.extras.flatMap((extra) => {
      if (extra.name !== PULL_UPS) {
        return [extra]
      }
      if (most === 0) {
        return [{ ...pulldowns, sets: extra.sets }]
      }
      const own = { ...extra, name: "Pull-up", reps: String(Math.max(1, Math.floor(most * 0.7))) }
      return most < ENOUGH ? [own, pulldowns] : [own]
    })
  }
}
