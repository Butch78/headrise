import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import type { Screen } from "../src/api.ts"
import { LookAgain, ReadScreen, StopPhone } from "./client.ts"
import { dayName, shown } from "./parts.ts"

/** The apps that are worth a line. */
const MOST = 8

/** Such as 2 h 5 min. */
export const spent = (minutes: number): string => {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

/** What a day usually has, from the days before today. Null without any. */
export const usually = (days: Screen["days"], today: string): number | null => {
  const over = days.filter(({ day }) => day < today)
  return over.length === 0 ? null : Math.round(over.reduce((sum, { minutes }) => sum + minutes, 0) / over.length)
}

export const ScreenMessage = UiSchema.TaggedEnum({
  ClickedStop: {},
  Stopped: {},
  Failed: { behind: Schema.Boolean }
})

/** Time on your phone. Nothing at all until the Android app was connected once. */
export const ScreenTime = Html.component({
  name: "ScreenTime",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({ said: Schema.NullOr(Schema.String) }),
  message: ScreenMessage,
  queries: { screen: { query: ReadScreen, args: ({ props }) => ({ query: { day: dayName(props.now) } }) } }
}).make({
  init: () => ({ said: null }),
  update: {
    ClickedStop: ($) =>
      $.evolve({ said: null }).run(
        StopPhone.make().pipe(
          Command.match({
            onSuccess: () => ScreenMessage.Stopped(),
            onFailure: (error) => ScreenMessage.Failed({ behind: error._tag === "Unauthorized" })
          })
        )
      ),
    Stopped: ($) => $.evolve({ said: "Disconnected. Your phone sends nothing more, and its widgets stop." }),
    Failed: ($, { behind }) => {
      const told = $.evolve({ said: "That did not work. Check your connection and try again." })
      return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
    }
  },
  view: (h, model) => {
    const today = dayName(h.props.now)
    const list = ({ connected, days, apps }: Screen) => {
      const now = days.find(({ day }) => day === today)
      const usual = usually(days, today)
      return h.section(
        h.h2("On your phone"),
        h.p
          .class("total")
          .children(h.strong(now === undefined ? "Nothing yet" : spent(now.minutes)), now !== undefined && " today"),
        usual !== null && h.p.class("soft").children(`Usually ${spent(usual)} a day, over the last days.`),
        apps.length > 0 &&
          h.ul
            .class("sessions")
            .children(
              apps.slice(0, MOST).map(({ app, minutes }) => h.li.key(app).children(h.span(app), h.span(spent(minutes))))
            ),
        days.length > 1 &&
          h.details(
            h.summary("Days before"),
            h.ul
              .class("sessions")
              .children(
                days
                  .filter(({ day }) => day < today)
                  .map(({ day, minutes }) => h.li.key(day).children(h.span(shown(day)), h.span(spent(minutes))))
              )
          ),
        h.p.attr("role", "status").children(model.said ?? ""),
        connected
          ? h.button
              .attr("type", "button")
              .disabled(h.isRunning(StopPhone))
              .on("click", ScreenMessage.ClickedStop())
              .children("Disconnect the phone")
          : h.p.class("soft").children("No phone is connected. Open the Headrise app on it and choose Connect.")
      )
    }
    return AsyncResult.match(h.queries.screen, {
      onInitial: () => h.div(),
      onFailure: () =>
        h.p.class("trouble").attr("role", "alert").children("The time on your phone could not be loaded."),
      onSuccess: ({ value }) => (value.connected || value.days.length > 0 ? list(value) : h.div())
    })
  }
})
