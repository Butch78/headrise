import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { HOURS } from "../src/api.ts"
import type { German, GermanAction } from "../src/api.ts"
import { Learn, LookAgain, NewId, ReadGerman } from "./client.ts"
import { back, cheer, logged, oops } from "./feel.ts"
import { dayName, shown, Stepper } from "./parts.ts"
import { AppRoute } from "./routes.ts"

/** The hour to begin with. */
const EVENING = 17

const Field = Schema.Literals(["what", "due"])

export const GermanMessage = UiSchema.TaggedEnum({
  Typed: { field: Field, value: Schema.String },
  ClickedDone: { done: Schema.Boolean },
  SubmittedHomework: {},
  ToggledHomework: { id: Schema.String, done: Schema.Boolean },
  ClickedRemoveHomework: { id: Schema.String },
  ChangedHour: { hour: Schema.NullOr(Schema.Int) },
  GotHomeworkId: { id: Schema.String, what: Schema.String, due: Schema.String },
  Saved: { said: Schema.NullOr(Schema.String), clear: Schema.Array(Field) },
  Failed: { behind: Schema.Boolean }
})

const save = (action: GermanAction, said: string | null, clear: ReadonlyArray<typeof Field.Type> = []) =>
  Learn.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => GermanMessage.Saved({ said, clear }),
      onFailure: (error) => GermanMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

export const GermanPage = Html.component({
  name: "GermanPage",
  /** `ago` is how many days before today this is about. */
  props: Schema.Struct({ now: Schema.Date, ago: Schema.Int }),
  model: Schema.Struct({
    what: Schema.String,
    due: Schema.String,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: GermanMessage,
  queries: { german: { query: ReadGerman, args: ({ props }) => ({ query: { day: dayName(props.now, props.ago) } }) } }
}).make({
  init: () => ({ what: "", due: "", said: null, trouble: null }),
  update: ($, message) => {
    const day = dayName($.props.now, $.props.ago)
    const quiet = $.evolve({ said: null, trouble: null })
    return GermanMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      ClickedDone: ({ done }) =>
        quiet
          .run(save({ _tag: "MarkDay", day, done }, done ? "Well done." : null))
          .run(cheer(done ? { kind: "goal", words: "German done!" } : back)),
      SubmittedHomework: () => {
        const { what, due } = $.model
        return what.trim() === "" || due === ""
          ? $.model
          : quiet.run(
              NewId.make().pipe(Command.map((id) => GermanMessage.GotHomeworkId({ id, what: what.trim(), due })))
            )
      },
      GotHomeworkId: ({ id, what, due }) =>
        $.run(save({ _tag: "AddHomework", id, what, due }, "Homework added.", ["what", "due"])).run(cheer(logged())),
      ToggledHomework: ({ id, done }) =>
        quiet
          .run(save({ _tag: "MarkHomework", id, done, day }, done ? "Well done." : null))
          .run(cheer(done ? logged("Done!") : back)),
      ClickedRemoveHomework: ({ id }) => quiet.run(save({ _tag: "RemoveHomework", id }, "Removed.")),
      ChangedHour: ({ hour }) => quiet.run(save({ _tag: "SetHour", hour }, null)),
      Saved: ({ said, clear }) => $.evolve({ said, ...Object.fromEntries(clear.map((field) => [field, ""])) }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(Learn) || h.isRunning(NewId)
    const today = dayName(h.props.now)
    const { ago } = h.props

    const did = (done: boolean) => [
      done
        ? h.p(ago === 0 ? "Done for today." : "You did German that day.")
        : h.button
            .class("main")
            .attr("type", "button")
            .disabled(busy)
            .on("click", GermanMessage.ClickedDone({ done: true }))
            .children(ago === 0 ? "I did German today" : "I did German that day"),
      done &&
        h.button
          .attr("type", "button")
          .disabled(busy)
          .on("click", GermanMessage.ClickedDone({ done: false }))
          .children("Undo")
    ]

    const past = ({ done }: German) =>
      h.section(...did(done), h.a.attr("href", AppRoute.German.href()).children("Go to today"))

    const prompt = ({ done, hour }: German) =>
      h.section(
        ...did(done),
        hour === null
          ? h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", GermanMessage.ChangedHour({ hour: EVENING }))
              .children("Remind me every day")
          : Stepper(h, {
              label: "Remind me at (hour)",
              value: hour,
              min: HOURS[0],
              max: HOURS[1],
              change: (hour) => GermanMessage.ChangedHour({ hour })
            }),
        h.p
          .class("soft")
          .children(
            hour === null
              ? "Reminders are off."
              : "Your computer reminds you once a day, when you are at the desk, of German and of homework due by tomorrow."
          ),
        hour !== null &&
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", GermanMessage.ChangedHour({ hour: null }))
            .children("Stop reminding me")
      )

    const homework = (german: German) =>
      h.section(
        h.h2("Homework"),
        german.homework.length > 0 &&
          h.ul.class("sessions tasks").children(
            german.homework.map(({ id, what, due, done }) =>
              h.li.key(id).children(
                h.label.class(done && "done").children(
                  h.input
                    .attr("type", "checkbox")
                    .checked(done)
                    .disabled(busy)
                    .on("change", GermanMessage.ToggledHomework({ id, done: !done })),
                  h.span(what)
                ),
                h.span
                  .class(!done && due < today && "late")
                  .children(
                    done ? "Done" : due === today ? "Today" : due < today ? `Was due ${shown(due)}` : shown(due)
                  ),
                h.button
                  .attrs({ type: "button", "aria-label": `Remove ${what}` })
                  .disabled(busy)
                  .on("click", GermanMessage.ClickedRemoveHomework({ id }))
                  .children("×")
              )
            )
          ),
        h.form
          .attr("novalidate", "")
          .on("submit", GermanMessage.SubmittedHomework())
          .children(
            h.label.class("field").children(
              h.span("What to do"),
              h.input
                .attrs({ autocomplete: "off", maxlength: "200", placeholder: "Workbook page 34, exercise 2" })
                .value(model.what)
                .on("input", ({ value }) => GermanMessage.Typed({ field: "what", value }))
            ),
            h.label.class("field").children(
              h.span("Until"),
              h.input
                .attrs({ type: "date" })
                .value(model.due)
                .on("input", ({ value }) => GermanMessage.Typed({ field: "due", value }))
            ),
            h.button
              .attr("type", "submit")
              .disabled(busy || model.what.trim() === "" || model.due === "")
              .children("Add homework")
          )
      )

    return h.main(
      h.header(h.h1(ago === 0 ? "German" : `German, ${shown(dayName(h.props.now, ago))}`)),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.german, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) =>
          h.div.class("page").children(...(ago === 0 ? [prompt(value), homework(value)] : [past(value)]))
      })
    )
  }
})
