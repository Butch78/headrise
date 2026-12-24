import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { type German, type GermanAction, HOURS } from "../src/api.ts"
import { Learn, LookAgain, NewId, ReadGerman } from "./client.ts"
import { dayName, shown, Stepper } from "./parts.ts"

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
  Learn.make({ payload: action }).pipe(Command.match({
    onSuccess: () => GermanMessage.Saved({ said, clear }),
    onFailure: (error) => GermanMessage.Failed({ behind: error._tag === "Unauthorized" })
  }))

export const GermanPage = Html.component({
  name: "GermanPage",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({
    what: Schema.String,
    due: Schema.String,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: GermanMessage,
  queries: { german: { query: ReadGerman, args: ({ props }) => ({ query: { day: dayName(props.now) } }) } }
}).make({
  init: () => ({ what: "", due: "", said: null, trouble: null }),
  update: ($, message) => {
    const day = dayName($.props.now)
    const quiet = $.evolve({ said: null, trouble: null })
    return GermanMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      ClickedDone: ({ done }) => quiet.run(save({ _tag: "MarkDay", day, done }, done ? "Well done." : null)),
      SubmittedHomework: () => {
        const { what, due } = $.model
        return what.trim() === "" || due === ""
          ? $.model
          : quiet.run(NewId.make().pipe(
            Command.map((id) => GermanMessage.GotHomeworkId({ id, what: what.trim(), due }))
          ))
      },
      GotHomeworkId: ({ id, what, due }) =>
        $.run(save({ _tag: "AddHomework", id, what, due }, "Homework added.", ["what", "due"])),
      ToggledHomework: ({ id, done }) => quiet.run(save({ _tag: "MarkHomework", id, done, day }, done ? "Well done." : null)),
      ClickedRemoveHomework: ({ id }) => quiet.run(save({ _tag: "RemoveHomework", id }, "Removed.")),
      ChangedHour: ({ hour }) => quiet.run(save({ _tag: "SetHour", hour }, null)),
      Saved: ({ said, clear }) => $.evolve({ said, ...Object.fromEntries(clear.map((field) => [field, ""])) }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(Learn) || h.isRunning(NewId)
    const today = dayName(h.props.now)

    const prompt = ({ done, hour }: German) =>
      h.section(
        done
          ? h.p("Done for today.")
          : h.button.class("main").attr("type", "button").disabled(busy)
            .on("click", GermanMessage.ClickedDone({ done: true })).children("I did German today"),
        done && h.button.attr("type", "button").disabled(busy)
          .on("click", GermanMessage.ClickedDone({ done: false })).children("Undo"),
        hour === null
          ? h.button.attr("type", "button").disabled(busy)
            .on("click", GermanMessage.ChangedHour({ hour: EVENING })).children("Remind me every day")
          : Stepper(h, {
            label: "Remind me at (hour)",
            value: hour,
            min: HOURS[0],
            max: HOURS[1],
            change: (hour) => GermanMessage.ChangedHour({ hour })
          }),
        h.p.class("soft").children(
          hour === null
            ? "Reminders are off."
            : "Your computer reminds you once a day, when you are at the desk, of German and of homework due by tomorrow."
        ),
        hour !== null && h.button.attr("type", "button").disabled(busy)
          .on("click", GermanMessage.ChangedHour({ hour: null })).children("Stop reminding me")
      )

    const homework = (german: German) =>
      h.section(
        h.h2("Homework"),
        german.homework.length > 0 && h.ul.class("sessions tasks").children(
          german.homework.map(({ id, what, due, done }) =>
            h.li.key(id).children(
              h.label.class(done && "done").children(
                h.input.attr("type", "checkbox").checked(done).disabled(busy)
                  .on("change", GermanMessage.ToggledHomework({ id, done: !done })),
                h.span(what)
              ),
              h.span.class(!done && due < today && "late").children(
                done ? "Done" : due === today ? "Today" : due < today ? `Was due ${shown(due)}` : shown(due)
              ),
              h.button.attrs({ type: "button", "aria-label": `Remove ${what}` }).disabled(busy)
                .on("click", GermanMessage.ClickedRemoveHomework({ id })).children("×")
            )
          )
        ),
        h.form.attr("novalidate", "").on("submit", GermanMessage.SubmittedHomework()).children(
          h.label.class("field").children(
            h.span("What to do"),
            h.input.attrs({ autocomplete: "off", maxlength: "200", placeholder: "Workbook page 34, exercise 2" }).value(model.what)
              .on("input", ({ value }) => GermanMessage.Typed({ field: "what", value }))
          ),
          h.label.class("field").children(
            h.span("Until"),
            h.input.attrs({ type: "date" }).value(model.due)
              .on("input", ({ value }) => GermanMessage.Typed({ field: "due", value }))
          ),
          h.button.attr("type", "submit").disabled(busy || model.what.trim() === "" || model.due === "").children("Add homework")
        )
      )

    return h.main(
      h.header(h.h1("German")),
      h.div.class("news").attr("role", "status").children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.german, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () => h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => h.div.class("page").children(prompt(value), homework(value))
      })
    )
  }
})
