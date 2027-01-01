import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { PersonDetails } from "../src/api.ts"
import type { PeopleAction, Person } from "../src/api.ts"
import { LookAgain, NewId, NotePeople, ReadPeople } from "./client.ts"
import { DetailFields, detailsOf, EMPTY, Typed, TypedField } from "./details.ts"
import { dayName, shown } from "./parts.ts"
import { ago, ahead, between, birthdays, dueIn, dueNow } from "./people.ts"
import { AppRoute } from "./routes.ts"

/** Days to look ahead for birthdays. */
const SOON = 30

export const PeopleMessage = UiSchema.TaggedEnum({
  Typed: { field: TypedField, value: Schema.String },
  TypedLast: { value: Schema.String },
  Searched: { value: Schema.String },
  SubmittedPerson: {},
  GotPersonId: { id: Schema.String, last: Schema.NullOr(Schema.String), details: PersonDetails },
  ClickedInTouch: { person: Schema.String, name: Schema.String },
  GotContactId: { id: Schema.String, person: Schema.String, name: Schema.String },
  Saved: { said: Schema.String, clear: Schema.Boolean },
  Failed: { behind: Schema.Boolean }
})

const save = (action: PeopleAction, said: string, clear = false) =>
  NotePeople.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => PeopleMessage.Saved({ said, clear }),
      onFailure: (error) => PeopleMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

export const PeoplePage = Html.component({
  name: "PeoplePage",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({
    typed: Typed,
    last: Schema.String,
    search: Schema.String,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: PeopleMessage,
  queries: { people: { query: ReadPeople, args: () => ({}) } }
}).make({
  init: () => ({ typed: EMPTY, last: "", search: "", said: null, trouble: null }),
  update: ($, message) => {
    const today = dayName($.props.now)
    const quiet = $.evolve({ said: null, trouble: null })
    return PeopleMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ typed: { ...$.model.typed, [field]: value } }),
      TypedLast: ({ value }) => $.evolve({ last: value }),
      Searched: ({ value }) => $.evolve({ search: value }),
      SubmittedPerson: () => {
        const details = detailsOf($.model.typed, $.props.now.getFullYear())
        const last = $.model.last === "" ? null : $.model.last
        return details === null || (last !== null && last > today)
          ? $.model
          : quiet.run(NewId.make().pipe(Command.map((id) => PeopleMessage.GotPersonId({ id, last, details }))))
      },
      GotPersonId: ({ id, last, details }) =>
        $.run(save({ _tag: "Add", id, day: today, last, ...details }, `${details.name} added.`, true)),
      ClickedInTouch: ({ person, name }) =>
        quiet.run(NewId.make().pipe(Command.map((id) => PeopleMessage.GotContactId({ id, person, name })))),
      GotContactId: ({ id, person, name }) =>
        $.run(
          save(
            { _tag: "Contact", id, person, day: today, note: "" },
            `Noted that you were in touch with ${name} today.`
          )
        ),
      Saved: ({ said, clear }) => (clear ? $.evolve({ said, typed: EMPTY, last: "" }) : $.evolve({ said })),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(NotePeople) || h.isRunning(NewId)
    const today = dayName(h.props.now)
    const page = (id: string) => AppRoute.People.href({ search: { who: id } })

    const due = (people: ReadonlyArray<Person>) => {
      const list = dueNow(people, today)
      return h.section(
        h.h2("Time to get in touch"),
        list.length === 0
          ? h.p.class("outlook good").children("Nobody is waiting to hear from you.")
          : h.ul.class("meals").children(
              list.map(({ id, name, about, last }) =>
                h.li.key(id).children(
                  h.strong(h.a.attr("href", page(id)).children(name)),
                  h.span(
                    last === null
                      ? "You have not noted any contact yet."
                      : `Last in touch ${ago(between(last, today))}.`
                  ),
                  about !== "" && h.span.class("soft words").children(about.split("\n")[0] ?? ""),
                  h.div.class("choose").children(
                    h.button
                      .attrs({ type: "button", "aria-label": `I was in touch with ${name}` })
                      .disabled(busy)
                      .on("click", PeopleMessage.ClickedInTouch({ person: id, name }))
                      .children("I was in touch today")
                  )
                )
              )
            )
      )
    }

    const near = (people: ReadonlyArray<Person>) => {
      const list = birthdays(people, today, SOON)
      return (
        list.length > 0 &&
        h.section(
          h.h2("Birthdays"),
          h.ul
            .class("people")
            .children(
              list.map(({ person, day, days, turns }) =>
                h.li
                  .key(person.id)
                  .children(
                    h.a
                      .attr("href", page(person.id))
                      .children(
                        h.strong(turns === null ? person.name : `${person.name} turns ${turns}`),
                        h.span(days < 2 ? ahead(days) : shown(day))
                      )
                  )
              )
            )
        )
      )
    }

    const everyone = (people: ReadonlyArray<Person>) => {
      const wanted = model.search.trim().toLowerCase()
      const found = people.filter(({ name, about }) => `${name}\n${about}`.toLowerCase().includes(wanted))
      return h.section(
        h.h2("Everyone"),
        h.label.class("field").children(
          h.span("Search names and notes"),
          h.input
            .attrs({ type: "search", autocomplete: "off" })
            .value(model.search)
            .on("input", ({ value }) => PeopleMessage.Searched({ value }))
        ),
        found.length === 0
          ? h.p.class("soft").children("Nobody matches.")
          : h.ul.class("people").children(
              found.map((person) => {
                const days = dueIn(person, today)
                return h.li
                  .key(person.id)
                  .children(
                    h.a
                      .attr("href", page(person.id))
                      .children(
                        h.strong(person.name),
                        h.span
                          .class(days !== null && days <= 0 && "late")
                          .children(days === null ? "No reminder" : days <= 0 ? "Now" : ahead(days))
                      )
                  )
              })
            )
      )
    }

    const add = () =>
      h.form
        .attr("novalidate", "")
        .on("submit", PeopleMessage.SubmittedPerson())
        .children(
          ...DetailFields(h, model.typed, (field, value) => PeopleMessage.Typed({ field, value })),
          h.label.class("field").children(
            h.span("Last in touch, if you know"),
            h.input
              .attrs({ type: "date", max: today })
              .value(model.last)
              .on("input", ({ value }) => PeopleMessage.TypedLast({ value }))
          ),
          h.button
            .class("main")
            .attr("type", "submit")
            .disabled(busy || detailsOf(model.typed, h.props.now.getFullYear()) === null || model.last > today)
            .children("Add")
        )

    return h.main(
      h.header(h.h1("People")),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.people, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) =>
          h.div
            .class("page")
            .children(
              ...(value.length === 0
                ? [h.section(h.h2("Who do you want to stay in touch with?"), add())]
                : [due(value), near(value), everyone(value), h.details(h.summary("Add someone"), add())]),
              h.p
                .class("soft")
                .children("Anyone who can open this app in a browser where you are signed in can read this page.")
            )
      })
    )
  }
})
