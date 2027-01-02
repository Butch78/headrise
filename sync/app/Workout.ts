import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Plan } from "../src/nsuns.ts"
import { Draft, SaveDraft } from "./draft.ts"
import { back, cheer, logged } from "./feel.ts"
import { Stepper } from "./parts.ts"
import { credit, Pictures } from "./pictures.ts"
import { AppRoute } from "./routes.ts"

export const WorkoutMessage = UiSchema.TaggedEnum({
  ToggledSet: { set: Schema.String },
  ChangedReps: { reps: Schema.Int },
  ClickedDone: {},
  ClickedOther: {}
})

export const WorkoutEvents = UiSchema.TaggedEnum({
  Finished: { reps: Schema.Int },
  DidSomethingElse: {}
})

/** The next session, with every set to tick off. */
export const Workout = Html.component({
  name: "Workout",
  props: Schema.Struct({
    plan: Plan,
    pullUps: Schema.NullOr(Schema.Int),
    session: Schema.String,
    busy: Schema.Boolean,
    initialDraft: Schema.NullOr(Draft)
  }),
  model: Schema.Struct({ ticked: Schema.Array(Schema.String), reps: Schema.Int }),
  message: WorkoutMessage,
  events: WorkoutEvents
}).make({
  init: ($) => {
    const draft = $.props.initialDraft
    return draft?.session === $.props.session
      ? { ticked: draft.ticked, reps: draft.reps }
      : { ticked: [], reps: $.props.plan.cut ? 5 : 1 }
  },
  update: ($, message) => {
    const keep = (model: { readonly ticked: ReadonlyArray<string>; readonly reps: number }) =>
      $.set(model).run(SaveDraft.make({ draft: { session: $.props.session, ...model } }).pipe(Command.asNoop))
    return WorkoutMessage.match(message, {
      ToggledSet: ({ set }) =>
        keep({
          ...$.model,
          ticked: $.model.ticked.includes(set) ? $.model.ticked.filter((s) => s !== set) : [...$.model.ticked, set]
        }).run(cheer($.model.ticked.includes(set) ? back : logged())),
      ChangedReps: ({ reps }) => keep({ ...$.model, reps }),
      ClickedDone: () => $.emit(WorkoutEvents.Finished({ reps: $.props.plan.top === null ? 0 : $.model.reps })),
      ClickedOther: () => $.emit(WorkoutEvents.DidSomethingElse())
    })
  },
  view: (h, model) => {
    const { plan, pullUps, busy } = h.props
    return h.div.class("workout").children(
      plan.exercises.map((exercise, e) =>
        h.section.key(exercise.name).children(
          h.h2(exercise.name),
          Pictures(h, exercise.name),
          h.ol.class("sets").children(
            exercise.sets.map((set, n) => {
              const id = `${e}-${n}`
              const done = model.ticked.includes(id)
              return h.li.key(id).children(
                h.button
                  .class("set", set.orMore && "more", done && "done")
                  .attrs({
                    type: "button",
                    "aria-pressed": done ? "true" : "false",
                    "aria-label": `Set ${n + 1}: ${set.kg} kg, ${set.reps}${set.orMore ? " or more" : ""} repeats`
                  })
                  .on("click", WorkoutMessage.ToggledSet({ set: id }))
                  .children(h.strong(`${set.kg} kg`), h.span(`× ${set.reps}${set.orMore ? "+" : ""}`))
              )
            })
          )
        )
      ),
      plan.extras.map((extra, e) =>
        h.section.key(extra.name).children(
          h.h2(extra.name),
          Pictures(h, extra.name),
          // Pull-ups come first on their day, or the pulldowns that stand in for them.
          plan.cut &&
            plan.workout === "bench" &&
            e === 0 &&
            h.p
              .class("soft")
              .children(
                pullUps === null ? "How many pull-ups can you do? " : `Because the most you can do is ${pullUps}. `,
                h.a.attr("href", AppRoute.Settings.href()).children(pullUps === null ? "Set it" : "Change it")
              ),
          h.ol.class("sets").children(
            Array.from({ length: extra.sets }, (_, n) => {
              // By name, since what is before it can change halfway through a session.
              const id = `${extra.name}-${n}`
              const done = model.ticked.includes(id)
              return h.li.key(id).children(
                h.button
                  .class("set", done && "done")
                  .attrs({
                    type: "button",
                    "aria-pressed": done ? "true" : "false",
                    "aria-label": `${extra.name}, set ${n + 1}: ${extra.reps.replace("-", " to ")} ${extra.unit}`
                  })
                  .on("click", WorkoutMessage.ToggledSet({ set: id }))
                  .children(h.strong(extra.reps.replace("-", "–")), h.span(extra.unit))
              )
            })
          )
        )
      ),
      h.p
        .class("soft")
        .children(
          plan.cut
            ? [
                plan.top === null
                  ? "Tap a set when it is done, and stop each with two or three good repeats left."
                  : "Tap a set when it is done. + means as many as you can do well, but stop with two or three left. 6 or more raise the weight.",
                ...(plan.workout === "squat" || plan.workout === "deadlift"
                  ? [
                      "Squats and deadlifts do not get heavier by themselves: change them under Weights and goal once a few weeks felt good."
                    ]
                  : []),
                "Where no weight is given, add some once every set reaches the higher number."
              ].join(" ")
            : "Tap a set when it is done. + means as many as you can do well."
        ),
      plan.top !== null &&
        Stepper(h, {
          label: `How many with ${plan.top} kg?`,
          value: model.reps,
          min: 0,
          max: 20,
          change: (reps) => WorkoutMessage.ChangedReps({ reps })
        }),
      h.div.class("choices").children(
        h.button
          .class("main")
          .attr("type", "button")
          .disabled(busy)
          .on("click", WorkoutMessage.ClickedDone())
          .children(busy ? "Saving…" : "I did this"),
        h.button
          .attr("type", "button")
          .disabled(busy)
          .on("click", WorkoutMessage.ClickedOther())
          .children("I did something else")
      ),
      credit(h)
    )
  }
})
