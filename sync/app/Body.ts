import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { FOOD_LIMITS } from "../src/api.ts"
import { Eat, LookAgain, ReadFood, ReadSleep } from "./client.ts"
import { cheer, logged, oops } from "./feel.ts"
import { amount, byClaude, dayName, short, shown } from "./parts.ts"
import { AppRoute } from "./routes.ts"
import { hours, SLEEP } from "./today.ts"

export const BodyMessage = UiSchema.TaggedEnum({
  TypedWeight: { value: Schema.String },
  PickedDay: { value: Schema.String },
  SubmittedWeight: {},
  Saved: {},
  Failed: { behind: Schema.Boolean }
})

/** What you weigh, and how you slept. */
export const Body = Html.component({
  name: "Body",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({
    weight: Schema.String,
    /** Another day than today, for a morning that you forgot to note. */
    day: Schema.NullOr(Schema.String),
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: BodyMessage,
  queries: {
    food: { query: ReadFood, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    sleep: { query: ReadSleep, args: ({ props }) => ({ query: { day: dayName(props.now) } }) }
  }
}).make({
  init: () => ({ weight: "", day: null, said: null, trouble: null }),
  update: {
    TypedWeight: ($, { value }) => $.evolve({ weight: value }),
    PickedDay: ($, { value }) => $.evolve({ day: value === "" ? null : value }),
    SubmittedWeight: ($) => {
      const today = dayName($.props.now)
      const day = $.model.day ?? today
      const kg = amount($.model.weight, ...FOOD_LIMITS.kg)
      return kg === null || day > today
        ? $.model
        : $.evolve({ said: null, trouble: null })
            .run(
              Eat.make({ payload: { _tag: "Weigh", day, kg } }).pipe(
                Command.match({
                  onSuccess: () => BodyMessage.Saved(),
                  onFailure: (error) => BodyMessage.Failed({ behind: error._tag === "Unauthorized" })
                })
              )
            )
            .run(cheer(logged(`${short(kg)} kg`)))
    },
    Saved: ($) => $.evolve({ said: "Weight saved.", weight: "", day: null }),
    Failed: ($, { behind }) => {
      const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
      return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
    }
  },
  view: (h, model) => {
    const today = dayName(h.props.now)
    const day = model.day ?? today
    return h.div.class("page").children(
      h.section(
        h.h2("Weight"),
        h.form
          .attr("novalidate", "")
          .on("submit", BodyMessage.SubmittedWeight())
          .children(
            h.div.class("choices").children(
              h.label.class("field").children(
                h.span("Your weight, kg"),
                h.input
                  .attrs({ inputmode: "decimal", autocomplete: "off" })
                  .value(model.weight)
                  .on("input", ({ value }) => BodyMessage.TypedWeight({ value }))
              ),
              h.label.class("field").children(
                h.span("Day"),
                h.input
                  .attrs({ type: "date", max: today })
                  .value(day)
                  .on("input", ({ value }) => BodyMessage.PickedDay({ value }))
              )
            ),
            h.button
              .attr("type", "submit")
              .disabled(h.isRunning(Eat) || day > today || amount(model.weight, ...FOOD_LIMITS.kg) === null)
              .children("Save")
          ),
        h.div
          .class("news")
          .attr("role", "status")
          .children(model.said !== null && h.p(model.said)),
        model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
        AsyncResult.match(h.queries.food, {
          onInitial: () => h.p.class("soft").children("Loading…"),
          onFailure: () => h.p.class("trouble").children("Your weights could not be loaded."),
          onSuccess: ({ value: { weights } }) =>
            h.ul
              .class("sessions")
              .children(
                weights.map(({ day, kg, claude }) =>
                  h.li.key(day).children(h.span(shown(day)), h.span(`${short(kg)} kg`, claude === true && byClaude(h)))
                )
              )
        })
      ),
      h.section(
        h.h2("Sleep"),
        AsyncResult.match(h.queries.sleep, {
          onInitial: () => h.p.class("soft").children("Loading…"),
          onFailure: () => h.p.class("trouble").children("Your sleep could not be loaded."),
          onSuccess: ({ value: { minutes, week } }) =>
            h.p(
              minutes === null
                ? "Last night is not noted yet. "
                : `${hours(minutes)} last night, of ${SLEEP[0] / 60} to ${SLEEP[1] / 60} h. `,
              week !== null && week.nights > 1 && `${hours(week.average)} on average this past week. `,
              h.a
                .attr("href", AppRoute.Today.href())
                .children(minutes === null ? "Note it on Today" : "Change it on Today")
            )
        })
      )
    )
  }
})
