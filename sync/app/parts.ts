import type { Html } from "effect/ui/html"
import type { Session } from "../src/api.ts"
import type { WorkoutId } from "../src/nsuns.ts"

export const WORKOUT_NAMES: Record<WorkoutId, string> = {
  volume: "Bench press, volume",
  squat: "Squat",
  press: "Overhead press",
  deadlift: "Deadlift",
  bench: "Bench press, heavy"
}

/** Days with a session, this week from Monday. Two on one day are one. */
export const daysThisWeek = (sessions: ReadonlyArray<Session>, now: Date): number => {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7)
  const days = sessions
    .filter(({ at }) => at >= monday.getTime() && at <= now.getTime())
    .map(({ at }) => new Date(at).toDateString())
  return new Set(days).size
}

/** A number with a button on either side, large enough for a thumb. */
export const Stepper = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly change: (value: number) => M
}) => {
  const step = (by: number, sign: string, name: string) => {
    const next = options.value + by
    return h.button.attrs({ type: "button", "aria-label": `${name}: ${options.label}` })
      .disabled(next < options.min || next > options.max)
      .on("click", options.change(next))
      .children(sign)
  }
  return h.div.class("stepper").children(
    h.span(options.label),
    h.div(step(-1, "−", "Less"), h.output(String(options.value)), step(1, "+", "More"))
  )
}

/** A weight that is typed. */
export const Weight = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly value: string
  readonly change: (value: string) => M
}) =>
  h.label.class("weight").children(
    h.span(options.label),
    h.input.attrs({ inputmode: "decimal", autocomplete: "off", "aria-invalid": kg(options.value) === null ? "true" : undefined })
      .value(options.value)
      .on("input", ({ value }) => options.change(value)),
    h.span("kg")
  )

/** Reads a typed weight, with a comma or a point. Null unless a person could have it on a bar. */
export const kg = (typed: string): number | null => {
  const text = typed.trim().replace(",", ".")
  const value = Number(text)
  return text !== "" && value >= 20 && value <= 500 ? value : null
}
