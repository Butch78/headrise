import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Device, Nudge, NUDGES, Tried } from "../src/api.ts"
import type { NudgeAction, Nudges } from "../src/api.ts"
import { LookAgain, ReadNudges, SetNudges, TryNudge } from "./client.ts"
import { toSettings } from "./parts.ts"
import { readStanding, Standing, Subscribe } from "./push.ts"

const ABOUT: Record<Nudge, { readonly name: string; readonly when: string }> = {
  reading: { name: "Last night's pages", when: "in the morning, if you have not noted them" },
  weight: { name: "Weigh yourself", when: "in the morning, after a week without a weight" },
  food: { name: "Water and protein", when: "in the afternoon and evening, if you are behind" },
  german: { name: "German and homework", when: "in the evening, if there is some to do" },
  people: { name: "Birthdays and keeping in touch", when: "in the afternoon, without names" }
}

export const timeOf = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
/** Null for a field that is empty. */
export const minuteOf = (time: string): number | null => {
  const [, hour, minute] = /^([01]\d|2[0-3]):([0-5]\d)/u.exec(time) ?? []
  return hour === undefined ? null : Number(hour) * 60 + Number(minute)
}

const Edge = Schema.Literals(["from", "to"])

export const RemindersMessage = UiSchema.TaggedEnum({
  ClickedTurnOn: { key: Schema.String },
  Subscribed: { device: Schema.NullOr(Device) },
  ClickedTurnOff: {},
  ClickedTry: {},
  Tried: { said: Tried.fields.said },
  Toggled: { nudge: Nudge, on: Schema.Boolean },
  ChangedQuiet: { edge: Edge, value: Schema.String, from: Schema.Int, to: Schema.Int },
  Saved: { said: Schema.NullOr(Schema.String) },
  Refused: {},
  Failed: { behind: Schema.Boolean }
})

const failed = (error: { readonly _tag: string }) => RemindersMessage.Failed({ behind: error._tag === "Unauthorized" })
const save = (action: NudgeAction, said: string | null) =>
  SetNudges.make({ payload: action }).pipe(
    Command.match({ onSuccess: () => RemindersMessage.Saved({ said }), onFailure: failed })
  )

export const RemindersPage = Html.component({
  name: "RemindersPage",
  props: Schema.Struct({ initialStanding: Standing }),
  model: Schema.Struct({
    standing: Standing,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: RemindersMessage,
  queries: { nudges: { query: ReadNudges, args: () => ({}) } }
}).make({
  init: ($) => ({ standing: $.props.initialStanding, said: null, trouble: null }),
  update: ($, message) => {
    const quiet = $.evolve({ said: null, trouble: null })
    return RemindersMessage.match(message, {
      ClickedTurnOn: ({ key }) =>
        quiet.run(
          Subscribe.make({ key }).pipe(
            Command.match({
              onSuccess: (device) => RemindersMessage.Subscribed({ device }),
              onFailure: () => RemindersMessage.Refused()
            })
          )
        ),
      Subscribed: ({ device }) =>
        device === null
          ? $.evolve({ standing: readStanding(), trouble: "Notifications were not allowed, so none will come." })
          : $.evolve({ standing: { ...$.model.standing, permission: "granted" } }).run(
              save({ _tag: "TurnOn", device }, "Reminders are on. Send a test to see one.")
            ),
      ClickedTurnOff: () => quiet.run(save({ _tag: "TurnOff" }, "Reminders are off on this device.")),
      ClickedTry: () =>
        quiet.run(
          TryNudge.make().pipe(
            Command.match({
              onSuccess: ({ said }) => RemindersMessage.Tried({ said }),
              onFailure: failed
            })
          )
        ),
      Tried: ({ said }) =>
        said === "sent"
          ? $.evolve({ said: "Sent. It should arrive within a few seconds." })
          : $.evolve({
              trouble:
                said === "gone"
                  ? "This device no longer takes notifications. Turn reminders on again."
                  : "The notification service did not take it. Try again in a minute."
            }),
      Toggled: ({ nudge, on }) => quiet.run(save({ _tag: "Choose", nudge, on }, null)),
      ChangedQuiet: ({ edge, value, from, to }) => {
        const minute = minuteOf(value)
        return minute === null
          ? $.model
          : quiet.run(save({ _tag: "KeepQuiet", quiet: { from, to, [edge]: minute } }, "Quiet hours saved."))
      },
      Saved: ({ said }) => $.evolve({ said }),
      Refused: () =>
        $.evolve({ trouble: "This browser could not set up notifications. Check your connection and try again." }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(SetNudges) || h.isRunning(TryNudge) || h.isRunning(Subscribe)
    const { permission, installed } = model.standing

    const here = ({ here, key }: Nudges) =>
      h.section(
        h.h2("This device"),
        ...(permission === "none"
          ? [h.p("This browser cannot show notifications. On an Android phone, use Chrome.")]
          : permission === "denied"
            ? [
                h.p(
                  "Notifications are blocked. In Chrome, open the settings of this site, allow notifications, and load the page again."
                )
              ]
            : here && permission === "granted"
              ? [
                  h.p("Reminders are on."),
                  h.button
                    .class("main")
                    .attr("type", "button")
                    .disabled(busy)
                    .on("click", RemindersMessage.ClickedTry())
                    .children("Send a test"),
                  h.button
                    .attr("type", "button")
                    .disabled(busy)
                    .on("click", RemindersMessage.ClickedTurnOff())
                    .children("Turn off on this device")
                ]
              : [
                  !installed &&
                    h.p(
                      "First add Headrise to your home screen: in Chrome's menu, choose ",
                      h.strong("Add to home screen"),
                      " and then ",
                      h.strong("Install"),
                      ". Open it from there and come back to this page."
                    ),
                  h.button
                    .class("main")
                    .attr("type", "button")
                    .disabled(busy)
                    .on("click", RemindersMessage.ClickedTurnOn({ key }))
                    .children("Turn on reminders")
                ])
      )

    const choices = ({ on }: Nudges) =>
      h.section(
        h.h2("What about"),
        h.ul.class("sessions tasks").children(
          NUDGES.map((nudge) =>
            h.li.key(nudge).children(
              h.label.children(
                h.input
                  .attr("type", "checkbox")
                  .checked(on.includes(nudge))
                  .disabled(busy)
                  .on("change", RemindersMessage.Toggled({ nudge, on: !on.includes(nudge) })),
                h.span(h.strong(ABOUT[nudge].name), h.br, ABOUT[nudge].when)
              )
            )
          )
        ),
        h.p
          .class("soft")
          .children(
            "At most three a day, around 8:00, 14:00 and 18:00 Swiss time, and none when there is nothing to do. Names, homework, weights and money are never in them, because others may see your locked screen."
          )
      )

    const hours = ({ quiet: { from, to } }: Nudges) => {
      const field = (edge: typeof Edge.Type, label: string, minute: number) =>
        h.label.class("field").children(
          h.span(label),
          h.input
            .attrs({ type: "time", required: "" })
            .value(timeOf(minute))
            .disabled(busy)
            .on("change", ({ value }) => RemindersMessage.ChangedQuiet({ edge, value, from, to }))
        )
      return h.section(
        h.h2("Quiet hours"),
        h.div.class("choices").children(field("from", "From", from), field("to", "Until", to)),
        h.p
          .class("soft")
          .children(
            "Nothing comes between these times. A reminder waits until they end, or is left out if that is more than three hours."
          )
      )
    }

    return h.main(
      h.header(toSettings(h), h.h1("Reminders")),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.nudges, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => h.div.class("page").children(here(value), choices(value), hours(value))
      })
    )
  }
})
