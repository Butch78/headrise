// How far the day is, and what is behind. By the time of day, so a morning is not a failure.
import type { Water } from "../src/api.ts"
import type { AppRoute } from "./routes.ts"

/** For a day of the cut: ml, steps, and the most calories. The protein goal is on the food page. */
export const AIM = { water: 3500, steps: 8000, kcal: 2600 } as const
/** Minutes of sleep to aim for, from and to. */
export const SLEEP = [450, 510] as const

/** The hours between which something adds up, more or less evenly. */
const SPREAD = { protein: [8, 20], water: [7, 21], steps: [8, 21] } as const
/** How much of the goal you can be late before it is worth a word. */
const SLACK = 0.15
/** The hour from which the evening's habits are due. */
const EVENING = 17
/** After this, a lot of water only costs sleep. */
const LATE = 21
/** Until when a missing weight is worth a word: once a day is enough. */
const MORNING = 11

/** What part of the day's goal you would have by now, at an even pace. */
export const pace = (what: keyof typeof SPREAD, hour: number): number => {
  const [from, to] = SPREAD[what]
  return Math.min(Math.max((hour - from) / (to - from), 0), 1)
}

export const number = (n: number) => Math.round(n).toLocaleString("en-GB")
/** Minutes as people say them, such as 7.5 h. */
export const hours = (minutes: number) => `${Math.round(minutes / 6) / 10} h`
export const litres = (ml: number) => `${(ml / 1000).toFixed(ml % 1000 === 0 || ml % 100 === 0 ? 1 : 2)} l`

const sum = (list: ReadonlyArray<{ readonly ml: number }>) => list.reduce((all, { ml }) => all + ml, 0)
/** What you noted here, as water and as food. */
export const noted = ({ drinks, food }: Pick<Water, "drinks" | "food">): number => sum(drinks) + sum(food)
/** The larger count, since a drink that is in both should not count twice. */
export const drunk = (water: Water): number => Math.max(noted(water), water.watch ?? 0)

/** Whether a day is within the past week. The scales may be at the gym, so a weight is not asked for daily. */
export const thisPastWeek = (day: string | undefined, today: string): boolean =>
  day !== undefined && Date.parse(today) - Date.parse(day) < 7 * 24 * 3600 * 1000

/** Null where nothing is known, which is not the same as nothing done. */
export interface Day {
  /** Such as 14.5 for half past two. */
  readonly hour: number
  readonly protein: { readonly value: number; readonly goal: number } | null
  readonly kcal: number | null
  readonly water: number | null
  /** Minutes slept last night, once noted. */
  readonly slept: number | null
  /** `synced` is false while the watch has not sent anything today. */
  readonly steps: { readonly value: number; readonly synced: boolean } | null
  readonly german: { readonly done: boolean; readonly hour: number | null; readonly due: ReadonlyArray<string> } | null
  /** Whether last night's pages are noted. Null without a book. */
  readonly read: boolean | null
  /** `left` is how many days this week still has, today included unless you went already. */
  readonly gym: { readonly week: number; readonly goal: number; readonly left: number }
  /** Whether a weight was noted in the past week. */
  readonly weighed: boolean | null
  /** Names: whose birthday is today, unless you were in touch, and who it is time to be in touch with. */
  readonly people: { readonly birthdays: ReadonlyArray<string>; readonly due: ReadonlyArray<string> } | null
}

type Page = Exclude<AppRoute["_tag"], "NotFound">
export interface Behind {
  readonly what: string
  readonly says: string
  /** Where to do something about it. Null if that is here, under its own name. */
  readonly page: Page | null
}

export const behind = (day: Day): ReadonlyArray<Behind> => {
  const { hour, protein, kcal, water, steps, german, gym } = day
  const list: Array<Behind> = []
  const add = (what: string, says: string, page: Page | null) => list.push({ what, says, page })
  const late = (what: keyof typeof SPREAD, value: number, goal: number) => value < goal * (pace(what, hour) - SLACK)

  if (day.people !== null && day.people.birthdays.length > 0) {
    add("Birthday", `Wish ${day.people.birthdays.join(" and ")} a happy birthday.`, "People")
  }
  const [homework] = german?.due ?? []
  if (german !== null && homework !== undefined) {
    add("Homework", german.due.length === 1 ? homework : `${homework}, and ${german.due.length - 1} more`, "German")
  }
  if (day.slept !== null && day.slept < SLEEP[0]) {
    add(
      "Sleep",
      `${hours(day.slept)} last night, ${hours(SLEEP[0] - day.slept)} short. Go to bed earlier tonight.`,
      null
    )
  }
  if (water !== null && late("water", water, AIM.water)) {
    add(
      "Water",
      hour >= LATE
        ? `${litres(water)} of ${litres(AIM.water)}. Do not make up for it right before bed.`
        : `${litres(water)} so far. On pace is about ${litres(Math.round((AIM.water * pace("water", hour)) / 100) * 100)}.`,
      null
    )
  }
  if (protein !== null && late("protein", protein.value, protein.goal)) {
    add(
      "Protein",
      `${number(protein.value)} g so far. On pace is about ${number(protein.goal * pace("protein", hour))} g.`,
      "Food"
    )
  }
  if (kcal !== null && kcal > AIM.kcal) {
    add("Calories", `${number(kcal)} kcal, which is ${number(kcal - AIM.kcal)} over your most for a day.`, "Food")
  }
  if (steps !== null && steps.synced && late("steps", steps.value, AIM.steps)) {
    const missing = AIM.steps - steps.value
    // About 100 steps a minute.
    add(
      "Steps",
      `${number(steps.value)} so far. ${number(missing)} more is about ${Math.ceil(missing / 1000) * 10} minutes of walking.`,
      "Health"
    )
  }
  if (gym.week < gym.goal && gym.goal - gym.week >= gym.left) {
    const missing = gym.goal - gym.week
    add(
      "Gym",
      missing > gym.left
        ? `${gym.week} of ${gym.goal} sessions, and the week is nearly over.`
        : `${gym.week} of ${gym.goal} sessions. ${missing === 1 ? "Today is the last day for it." : "You need every day that is left this week."}`,
      "Gym"
    )
  }
  if (german !== null && !german.done && hour >= (german.hour ?? EVENING)) {
    add("German", "Nothing yet today.", "German")
  }
  if (day.read === false) {
    add("Reading", "Note last night's pages.", "Reading")
  }
  if (day.weighed === false && hour < MORNING) {
    add("Weight", "None noted for a week. Weigh yourself at the gym, before you train.", "Health")
  }
  if (day.people !== null && day.people.due.length > 0) {
    const [first, ...more] = day.people.due
    add(
      "Keep in touch",
      more.length === 0 ? `It is time to write to ${first}.` : `${first}, and ${more.length} more.`,
      "People"
    )
  }
  return list
}
