import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"

import type { HealthDay } from "../src/api.ts"
import { Body } from "./Body.ts"
import { ReadHealth } from "./client.ts"
import { dayName, shown } from "./parts.ts"
import { ScreenTime } from "./ScreenTime.ts"

/** Minutes of movement a week that the World Health Organization advises at least. */
const ACTIVE = 150

/** Days needed before it makes sense to speak of your usual. */
const ENOUGH = 5

/** What you usually have, from the days before the newest one. Null while there are too few. */
export const usual = (days: ReadonlyArray<HealthDay>, of: "resting" | "stress"): number | null => {
  const known = days
    .slice(1)
    .map((day) => day[of])
    .filter((n) => n !== null)
  return known.length < ENOUGH ? null : Math.round(known.reduce((sum, n) => sum + n, 0) / known.length)
}

/** Active minutes this week from Monday. */
export const activeThisWeek = (days: ReadonlyArray<HealthDay>, now: Date): number => {
  const monday = dayName(now, (now.getDay() + 6) % 7)
  return days.filter(({ day }) => day >= monday).reduce((sum, { active }) => sum + (active ?? 0), 0)
}

const number = (n: number) => n.toLocaleString("en-GB")

export const HealthPage = Html.component({
  name: "HealthPage",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { health: { query: ReadHealth, args: () => ({}) } }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const today = dayName(h.props.now)
    const bar = (label: string, value: number, max: number) =>
      h.progress
        .class(value >= max && "full")
        .attrs({ max: String(max), value: String(Math.min(value, max)), "aria-label": label })
    const fact = (label: string, value: string, about: string | null) =>
      h.li.key(label).children(h.span(label), h.strong(value), about !== null && h.span.class("soft").children(about))
    const yours = (n: number | null) => (n === null ? null : `usually ${n}`)

    const page = (days: ReadonlyArray<HealthDay>) => {
      const newest = days[0]
      if (newest === undefined) {
        return h.p(
          "Nothing from your watch in the last weeks. Wear it, and let it sync with Garmin Connect on your phone. To connect a Garmin, see the README."
        )
      }
      const { steps, goal, resting, stress, battery, charged, walks } = newest
      const week = activeThisWeek(days, h.props.now)
      return h.div.class("page").children(
        newest.day !== today &&
          h.p
            .class("news")
            .children(`The newest day from your watch is ${shown(newest.day)}. Wear it and let it sync to see today.`),
        h.section(
          h.h2(newest.day === today ? "Your watch today" : "Your watch"),
          h.p
            .class("total")
            .children(
              h.strong(steps === null ? "No" : number(steps)),
              goal === null || goal === 0 ? " steps" : ` of ${number(goal)} steps`
            ),
          steps !== null && goal !== null && goal > 0 && bar("Steps", steps, goal),
          walks > 0 &&
            h.p
              .class("soft")
              .children(walks === 1 ? "With one walk that you recorded." : `With ${walks} walks that you recorded.`)
        ),
        h.section(
          h.ul
            .class("facts")
            .children(
              battery !== null &&
                fact("Body Battery", String(battery), charged === null ? null : `up to ${charged} that day`),
              resting !== null && fact("Resting heart rate", String(resting), yours(usual(days, "resting"))),
              stress !== null && fact("Stress", String(stress), yours(usual(days, "stress")))
            )
        ),
        h.section(
          h.h2("This week"),
          h.p(`${week} of ${ACTIVE} active minutes`),
          bar("Active minutes this week", week, ACTIVE),
          h.p.class("soft").children(
            "Hard minutes count twice. ",
            h.a
              .attrs({
                href: "https://www.who.int/news-room/fact-sheets/detail/physical-activity",
                rel: "noreferrer"
              })
              .children("The World Health Organization"),
            " advises at least 150."
          )
        ),
        h.section(
          h.h2("Days before"),
          h.ul
            .class("sessions")
            .children(
              days
                .slice(1, 15)
                .map((day) =>
                  h.li
                    .key(day.day)
                    .children(
                      h.span(shown(day.day)),
                      h.span(
                        [
                          day.steps === null ? null : `${number(day.steps)} steps`,
                          day.resting === null ? null : `resting ${day.resting}`
                        ]
                          .filter((part) => part !== null)
                          .join(", ")
                      )
                    )
                )
            )
        ),
        h.p.class("soft").children("From your watch, every hour. It gives an idea, and is not a medical device.")
      )
    }

    return h.main(
      h.header(h.h1("Health")),
      Body(h, { key: "body", props: { now: h.props.now } }),
      AsyncResult.match(h.queries.health, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => page(value)
      }),
      ScreenTime(h, { key: "screen", props: { now: h.props.now } })
    )
  }
})
