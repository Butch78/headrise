// When it is time to be in touch again, and whose birthday is near.
import type { Person } from "../src/api.ts"
import { dayName } from "./day.ts"

const noon = (day: string) => new Date(`${day}T12:00:00`)
/** Rounded, since a day in spring is an hour short. */
export const between = (from: string, to: string) =>
  Math.round((noon(to).getTime() - noon(from).getTime()) / 86_400_000)

/** In how many days it is time again. Below zero if it is late, null without a reminder. */
export const dueIn = ({ every, last, since }: Person, today: string): number | null =>
  every === null ? null : every - between(last ?? since, today)

/** Who to be in touch with now, the longest late first. */
export const dueNow = (people: ReadonlyArray<Person>, today: string): ReadonlyArray<Person> =>
  people
    .flatMap((person) => {
      const days = dueIn(person, today)
      return days !== null && days <= 0 ? [{ person, days }] : []
    })
    .toSorted((a, b) => a.days - b.days)
    .map(({ person }) => person)

export interface Birthday {
  readonly person: Person
  readonly day: string
  readonly days: number
  /** How old they get, if you know the year. */
  readonly turns: number | null
}

/** The next one. For someone born on 29 February it is 1 March in most years. */
export const nextBirthday = (person: Person, today: string): Birthday | null => {
  if (person.birthday === null) {
    return null
  }
  const [month = 1, date = 1] = person.birthday.split("-").map(Number)
  const year = Number(today.slice(0, 4))
  for (const y of [year, year + 1]) {
    const day = dayName(new Date(y, month - 1, date))
    if (day >= today) {
      return { person, day, days: between(today, day), turns: person.born === null ? null : y - person.born }
    }
  }
  return null
}

/** Those within so many days, the nearest first. */
export const birthdays = (people: ReadonlyArray<Person>, today: string, within: number): ReadonlyArray<Birthday> =>
  people
    .flatMap((person) => {
      const next = nextBirthday(person, today)
      return next !== null && next.days <= within ? [next] : []
    })
    .toSorted((a, b) => a.days - b.days)

const some = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`
/** A stretch of days as people say it. */
export const span = (days: number): string =>
  days < 14
    ? some(days, "day")
    : days < 60
      ? some(Math.round(days / 7), "week")
      : days < 700
        ? some(Math.round(days / 30.4), "month")
        : some(Math.round(days / 365), "year")

export const ago = (days: number) => (days <= 0 ? "today" : days === 1 ? "yesterday" : `${span(days)} ago`)
export const ahead = (days: number) => (days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${span(days)}`)
