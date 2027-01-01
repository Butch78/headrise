import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Person } from "../src/api.ts"
import type { PeopleAction, PersonNotes } from "../src/api.ts"
import { LookAgain, NewId, NotePeople, ReadPerson } from "./client.ts"
import { DetailFields, detailsOf, everyName, Typed, TypedField, typedOf } from "./details.ts"
import { back, cheer, logged, oops } from "./feel.ts"
import { dayName, shown } from "./parts.ts"
import { ago, ahead, between, dueIn, nextBirthday } from "./people.ts"
import { AppRoute } from "./routes.ts"

/** A date of any year. */
const dated = (day: string, today: string) =>
  day.slice(0, 4) === today.slice(0, 4) ? shown(day) : `${shown(day)} ${day.slice(0, 4)}`

export const PersonMessage = UiSchema.TaggedEnum({
  TypedNote: { value: Schema.String },
  TypedDay: { value: Schema.String },
  SubmittedContact: {},
  GotContactId: { id: Schema.String, day: Schema.String, note: Schema.String },
  ClickedRemoveContact: { id: Schema.String },
  ClickedChange: { person: Person },
  Typed: { field: TypedField, value: Schema.String },
  SubmittedChange: {},
  ClickedCancel: {},
  ClickedRemove: {},
  ClickedKeep: {},
  ClickedReallyRemove: {},
  Saved: { said: Schema.String, clear: Schema.Literals(["note", "typed", "sure", "nothing"]) },
  Failed: { behind: Schema.Boolean }
})

const save = (action: PeopleAction, said: string, clear: "note" | "typed" | "sure" | "nothing") =>
  NotePeople.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => PersonMessage.Saved({ said, clear }),
      onFailure: (error) => PersonMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

export const PersonPage = Html.component({
  name: "PersonPage",
  props: Schema.Struct({ now: Schema.Date, id: Schema.String }),
  model: Schema.Struct({
    note: Schema.String,
    day: Schema.String,
    /** What you are changing about them. Null while you only look. */
    typed: Schema.NullOr(Typed),
    sure: Schema.Boolean,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: PersonMessage,
  queries: { person: { query: ReadPerson, args: ({ props }) => ({ query: { id: props.id } }) } }
}).make({
  init: ($) => ({ note: "", day: dayName($.props.now), typed: null, sure: false, said: null, trouble: null }),
  update: ($, message) => {
    const today = dayName($.props.now)
    const { id: person } = $.props
    const quiet = $.evolve({ said: null, trouble: null })
    return PersonMessage.match(message, {
      TypedNote: ({ value }) => $.evolve({ note: value }),
      TypedDay: ({ value }) => $.evolve({ day: value }),
      SubmittedContact: () => {
        const { day } = $.model
        const note = $.model.note.trim()
        return day === "" || day > today
          ? $.model
          : quiet.run(NewId.make().pipe(Command.map((id) => PersonMessage.GotContactId({ id, day, note }))))
      },
      GotContactId: ({ id, day, note }) =>
        $.run(save({ _tag: "Contact", id, person, day, note }, "Noted.", "note")).run(cheer(logged("Noted!"))),
      ClickedRemoveContact: ({ id }) =>
        quiet.run(save({ _tag: "RemoveContact", id }, "Removed.", "nothing")).run(cheer(back)),
      ClickedChange: ({ person }) => $.evolve({ typed: typedOf(person), said: null, trouble: null }),
      Typed: ({ field, value }) =>
        $.model.typed === null ? $.model : $.evolve({ typed: { ...$.model.typed, [field]: value } }),
      SubmittedChange: () => {
        const details = $.model.typed === null ? null : detailsOf($.model.typed, $.props.now.getFullYear())
        return details === null
          ? $.model
          : quiet.run(save({ _tag: "Change", id: person, ...details }, "Changed.", "typed"))
      },
      ClickedCancel: () => $.evolve({ typed: null }),
      ClickedRemove: () => $.evolve({ sure: true, said: null }),
      ClickedKeep: () => $.evolve({ sure: false }),
      ClickedReallyRemove: () => quiet.run(save({ _tag: "Remove", id: person }, "Removed, with all notes.", "sure")),
      Saved: ({ said, clear }) =>
        clear === "note"
          ? $.evolve({ said, note: "", day: today })
          : clear === "typed"
            ? $.evolve({ said, typed: null })
            : clear === "sure"
              ? $.evolve({ said, sure: false })
              : $.evolve({ said }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(NotePeople) || h.isRunning(NewId)
    const today = dayName(h.props.now)
    const back = h.a.attr("href", AppRoute.People.href()).children("All people")

    const facts = (person: Person) => {
      const days = dueIn(person, today)
      const birthday = nextBirthday(person, today)
      const fact = (label: string, value: string, more: string | null) =>
        h.li.key(label).children(h.span(label), h.strong(value), more !== null && h.span.class("soft").children(more))
      return h.ul
        .class("facts about")
        .children(
          fact(
            "Last in touch",
            person.last === null ? "Not noted" : ago(between(person.last, today)),
            person.last === null ? null : dated(person.last, today)
          ),
          fact(
            "Next time",
            days === null ? "No reminder" : days <= 0 ? "Now" : ahead(days),
            person.every === null ? null : everyName(person.every)
          ),
          birthday !== null &&
            fact(
              "Birthday",
              shown(birthday.day),
              [ahead(birthday.days), birthday.turns !== null && `turns ${birthday.turns}`].filter(Boolean).join(", ")
            )
        )
    }

    const contact = () =>
      h.section(
        h.h2("Were you in touch?"),
        h.form
          .attr("novalidate", "")
          .on("submit", PersonMessage.SubmittedContact())
          .children(
            h.label.class("field").children(
              h.span("What to remember from it (optional)"),
              h.textarea
                .attr("maxlength", "2000")
                .value(model.note)
                .on("input", ({ value }) => PersonMessage.TypedNote({ value }))
            ),
            h.label.class("field").children(
              h.span("Day"),
              h.input
                .attrs({ type: "date", max: today })
                .value(model.day)
                .on("input", ({ value }) => PersonMessage.TypedDay({ value }))
            ),
            h.button
              .class("main")
              .attr("type", "submit")
              .disabled(busy || model.day === "" || model.day > today)
              .children("Save")
          )
      )

    const history = ({ contacts }: PersonNotes) =>
      contacts.length > 0 &&
      h.section(
        h.h2("Before"),
        h.ul.class("talks").children(
          contacts.map(({ id, day, note }) =>
            h.li.key(id).children(
              h.strong(dated(day, today)),
              h.button
                .attrs({ type: "button", "aria-label": `Remove ${dated(day, today)}` })
                .disabled(busy)
                .on("click", PersonMessage.ClickedRemoveContact({ id }))
                .children("×"),
              note !== "" && h.p.class("words").children(note)
            )
          )
        )
      )

    const change = (person: Person) =>
      h.section(
        model.typed === null
          ? h.button
              .attr("type", "button")
              .on("click", PersonMessage.ClickedChange({ person }))
              .children("Change details")
          : h.form
              .attr("novalidate", "")
              .on("submit", PersonMessage.SubmittedChange())
              .children(
                h.h2("Change details"),
                ...DetailFields(h, model.typed, (field, value) => PersonMessage.Typed({ field, value })),
                h.div.class("choices").children(
                  h.button.attr("type", "button").on("click", PersonMessage.ClickedCancel()).children("Cancel"),
                  h.button
                    .class("main")
                    .attr("type", "submit")
                    .disabled(busy || detailsOf(model.typed, h.props.now.getFullYear()) === null)
                    .children("Save changes")
                )
              ),
        model.sure
          ? h.div
              .class("page")
              .children(
                h.p(`Remove ${person.name} and everything you noted? This cannot be undone.`),
                h.div
                  .class("choices")
                  .children(
                    h.button.attr("type", "button").on("click", PersonMessage.ClickedKeep()).children("Keep"),
                    h.button
                      .class("main")
                      .attr("type", "button")
                      .disabled(busy)
                      .on("click", PersonMessage.ClickedReallyRemove())
                      .children("Remove for good")
                  )
              )
          : h.button.attr("type", "button").on("click", PersonMessage.ClickedRemove()).children("Remove this person")
      )

    const news = [
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble)
    ]
    return AsyncResult.match(h.queries.person, {
      onInitial: () => h.main(h.p.class("soft").children("Loading…")),
      onFailure: () =>
        h.main(
          back,
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again.")
        ),
      onSuccess: ({ value }) =>
        value === null
          ? h.main(back, h.h1("Nobody here"), ...news, h.p("This person is not on your list."))
          : h.main(
              h.header(back, h.h1(value.person.name)),
              ...news,
              h.div
                .class("page")
                .children(
                  value.person.about !== "" && h.p.class("words").children(value.person.about),
                  facts(value.person),
                  contact(),
                  history(value),
                  change(value.person)
                )
            )
    })
  }
})
