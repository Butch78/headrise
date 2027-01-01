import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Choice, SaveChoice, TryBuzz } from "./feel.ts"

export const FeelMessage = UiSchema.TaggedEnum({
  Chose: { choice: Choice },
  ClickedTry: {}
})

/** Turns the sounds and the buzz on or off, in this browser only. */
export const FeelSwitches = Html.component({
  name: "FeelSwitches",
  props: Schema.Struct({ initial: Choice, canBuzz: Schema.Boolean }),
  model: Choice,
  message: FeelMessage
}).make({
  init: ($) => $.props.initial,
  update: ($, message) =>
    FeelMessage.match(message, {
      Chose: ({ choice }) => $.set(choice).run(SaveChoice.make({ choice }).pipe(Command.asNoop)),
      ClickedTry: () => $.run(TryBuzz.make().pipe(Command.asNoop))
    }),
  view: (h, model) => {
    const one = (key: keyof Choice, name: string) =>
      h.label.class("switch").children(
        h.span(name),
        h.input
          .attrs({ type: "checkbox", role: "switch" })
          .checked(model[key])
          .on("change", FeelMessage.Chose({ choice: { ...model, [key]: !model[key] } }))
      )
    return h.div
      .class("switches")
      .children(
        one("sound", "Sounds"),
        h.props.canBuzz && one("buzz", "Vibration"),
        h.props.canBuzz &&
          model.buzz &&
          h.button.attr("type", "button").on("click", FeelMessage.ClickedTry()).children("Try a long vibration"),
        h.props.canBuzz &&
          model.buzz &&
          h.p
            .class("soft")
            .children(
              "Nothing? Your phone holds it back. Take it off silent, and in its settings, under Sound and vibration, Vibration and haptics, turn on vibration and Media vibration."
            )
      )
  }
})
