import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { LIFT_NAMES, LiftId, LIFTS, Maxes } from "../src/nsuns.ts"
import { kg, Stepper, Weight } from "./parts.ts"

export const WeightsMessage = UiSchema.TaggedEnum({
  ChangedWeight: { lift: LiftId, typed: Schema.String },
  ChangedDays: { days: Schema.Int },
  Submitted: {}
})

export const WeightsEvents = UiSchema.TaggedEnum({
  Chosen: { maxes: Maxes, days: Schema.Int }
})

/** Four weights: what you could lift once to begin with, or your training maxes later on. */
export const Weights = Html.component({
  name: "Weights",
  props: Schema.Struct({ initial: Maxes, beginning: Schema.Boolean, busy: Schema.Boolean }),
  model: Schema.Struct({
    typed: Schema.Struct({
      bench: Schema.String,
      squat: Schema.String,
      deadlift: Schema.String,
      press: Schema.String
    }),
    days: Schema.Int
  }),
  message: WeightsMessage,
  events: WeightsEvents
}).make({
  init: ($) => {
    const { bench, squat, deadlift, press } = $.props.initial
    return {
      typed: { bench: String(bench), squat: String(squat), deadlift: String(deadlift), press: String(press) },
      days: 4
    }
  },
  update: {
    ChangedWeight: ($, { lift, typed }) => $.evolve({ typed: { ...$.model.typed, [lift]: typed } }),
    ChangedDays: ($, { days }) => $.evolve({ days }),
    Submitted: ($) => {
      const { typed, days } = $.model
      const [bench, squat, deadlift, press] = [kg(typed.bench), kg(typed.squat), kg(typed.deadlift), kg(typed.press)]
      return bench === null || squat === null || deadlift === null || press === null
        ? $.model
        : $.emit(WeightsEvents.Chosen({ maxes: { bench, squat, deadlift, press }, days }))
    }
  },
  view: (h, model) => {
    const wrong = LIFTS.some((lift) => kg(model.typed[lift]) === null)
    return h.form
      .class("weights")
      .attr("novalidate", "")
      .on("submit", WeightsMessage.Submitted())
      .children(
        LIFTS.map((lift) =>
          h.div.key(lift).children(
            Weight(h, {
              label: LIFT_NAMES[lift],
              value: model.typed[lift],
              change: (typed) => WeightsMessage.ChangedWeight({ lift, typed })
            })
          )
        ),
        h.props.beginning &&
          Stepper(h, {
            label: "Different sessions",
            value: model.days,
            min: 4,
            max: 5,
            change: (days) => WeightsMessage.ChangedDays({ days })
          }),
        h.p
          .class("trouble")
          .attr("role", "status")
          .children(wrong ? "A weight has to be between 20 and 500 kg." : null),
        h.button
          .class("main")
          .attr("type", "submit")
          .disabled(wrong || h.props.busy)
          .children(h.props.beginning ? "Start nSuns" : "Save weights")
      )
  }
})
