import type { Html } from "effect/ui/html"
import { Meter } from "effect/ui/kit"

import type { Session } from "../src/api.ts"
import type { WorkoutId } from "../src/nsuns.ts"
import { dayName } from "./day.ts"
import { AppRoute } from "./routes.ts"

export { dayName } from "./day.ts"

export const WORKOUT_NAMES: Record<WorkoutId, string> = {
  volume: "Chest, volume",
  squat: "Squat",
  press: "Overhead press",
  deadlift: "Deadlift",
  bench: "Bench press, heavy"
}

/** Days with a session, this week from Monday. Two on one day are one. */
export const daysThisWeek = (sessions: ReadonlyArray<Session>, now: Date): number => {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  const days = sessions
    .filter(({ at }) => at >= monday.getTime() && at <= now.getTime())
    .map(({ at }) => new Date(at).toDateString())
  return new Set(days).size
}

/** Leaves out what the watch saw on a day that you noted a session yourself: it is the same one. */
export const withoutEchoes = (sessions: ReadonlyArray<Session>): ReadonlyArray<Session> => {
  const day = (at: number) => new Date(at).toDateString()
  const noted = new Set(sessions.filter(({ source }) => source !== "watch").map(({ at }) => day(at)))
  return sessions.filter(({ at, source }) => source !== "watch" || !noted.has(day(at)))
}

/** Beside what Claude added from a chat, so that you can tell it from your own. */
export const byClaude = <M>(h: Html.H<M>) => h.span.class("by").children(" by Claude")

/** Back from a page that Settings leads to. */
export const toSettings = <M>(h: Html.H<M>) =>
  h.a.class("back").attr("href", AppRoute.Settings.href()).children("Back to Settings")

/** A number with a button on either side, large enough for a thumb. */
export const Stepper = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string
    readonly value: number
    readonly min: number
    readonly max: number
    readonly change: (value: number) => M
  }
) => {
  const step = (by: number, sign: string, name: string) => {
    const next = options.value + by
    return h.button
      .attrs({ type: "button", "aria-label": `${name}: ${options.label}` })
      .disabled(next < options.min || next > options.max)
      .on("click", options.change(next))
      .children(sign)
  }
  return h.div
    .class("stepper")
    .children(
      h.span(options.label),
      h.div(step(-1, "−", "Less"), h.output(String(options.value)), step(1, "+", "More"))
    )
}

/** A wheel that fills up to a target. The pale part is what is still planned. */
export const Wheel = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string
    readonly value: number
    readonly planned: number
    readonly target: number
    readonly unit: string
  }
) => {
  const { label, value, planned, target, unit } = options
  const arc = (kind: string, share: number) =>
    share > 0 &&
    h.circle.class(kind).attrs({
      cx: "60",
      cy: "60",
      r: "50",
      pathLength: "100",
      "stroke-dasharray": `${Math.min(share * 100, 100).toFixed(1)} 100`,
      transform: "rotate(-90 60 60)"
    })
  return Meter(h, {
    key: label,
    props: { value, max: target, valueText: `${Math.round(value)} of ${target} ${unit}` },
    view: (meter) =>
      meter.root(h.div.class("wheel")).children(
        h.svg.attrs({ viewBox: "0 0 120 120", "aria-hidden": "true" }).children(
          h.circle.class("rim").attrs({ cx: "60", cy: "60", r: "50" }),
          arc("planned", (value + planned) / target),
          arc(value >= target ? "eaten full" : "eaten", meter.percentage / 100),
          h.svgText
            .key(`now ${Math.round(value)}`)
            .class("now")
            .attrs({ x: "60", y: "62", "text-anchor": "middle" })
            .children(String(Math.round(value))),
          h.svgText.class("of").attrs({ x: "60", y: "79", "text-anchor": "middle" }).children(`of ${target} ${unit}`)
        ),
        meter.label(h.span).children(label)
      )
  })
}

/** A weight that is typed. */
export const Weight = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string
    readonly value: string
    readonly change: (value: string) => M
  }
) =>
  h.label.class("weight").children(
    h.span(options.label),
    h.input
      .attrs({
        inputmode: "decimal",
        autocomplete: "off",
        "aria-invalid": kg(options.value) === null ? "true" : undefined
      })
      .value(options.value)
      .on("input", ({ value }) => options.change(value)),
    h.span("kg")
  )

/** Reads a typed number, with a comma or a point. Null if it is not one, or outside the limits. */
export const amount = (typed: string, min: number, max: number): number | null => {
  const text = typed.trim().replace(",", ".")
  const value = Number(text)
  return text !== "" && value >= min && value <= max ? value : null
}

/** A weight that a person could have on a bar. */
export const kg = (typed: string) => amount(typed, 20, 500)

/** One number without needless digits. */
export const short = (n: number) => String(Math.round(n * 10) / 10)

/** A date as people say it. At noon, so no time zone moves it. */
export const shown = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })

/** How many days ago a date was. 0 for today, and for what is no day in the past two months. */
export const daysAgo = (now: Date, day: string | undefined): number => {
  if (day === undefined) {
    return 0
  }
  const ago = Array.from({ length: 60 }, (_, n) => n).find((n) => dayName(now, n) === day)
  return ago ?? 0
}
