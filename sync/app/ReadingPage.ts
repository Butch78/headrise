import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { BOOK_LIMITS } from "../src/api.ts"
import type { Book, Reading, ReadingAction } from "../src/api.ts"
import { LookAgain, NewId, NoteReading, ReadReading } from "./client.ts"
import { back, cheer, logged, oops } from "./feel.ts"
import { amount, byClaude, dayName, shown } from "./parts.ts"

/** Days to finish a book in, for one a month. */
const MONTH = 30
/** From this hour on, "today" is the night to come. Before it, you note last night. */
const EVENING = 17

/** Which night a page opened for today is about. */
export const nightOf = (ago: number, hour: number) => (ago === 0 && hour < EVENING ? 1 : ago)

const noon = (day: string) => new Date(`${day}T12:00:00`)

/** Pages a night that finish a book within a month of its start. Null once that month is over. */
export const pace = (
  { pages, read, started }: Book,
  today: string
): { readonly pages: number; readonly by: string } | null => {
  const start = noon(started)
  const by = dayName(new Date(start.getFullYear(), start.getMonth(), start.getDate() + MONTH))
  const nights = Math.round((noon(by).getTime() - noon(today).getTime()) / 86_400_000)
  return nights < 1 ? null : { pages: Math.ceil(Math.max(pages - read, 0) / nights), by }
}

const count = (n: number) => (n === 1 ? "1 page" : `${n} pages`)
const whole = (typed: string, min: number, max: number) => {
  const n = amount(typed, min, max)
  return n !== null && Number.isInteger(n) ? n : null
}

const Field = Schema.Literals(["night", "title", "pages", "before"])

export const ReadingMessage = UiSchema.TaggedEnum({
  Typed: { field: Field, value: Schema.String },
  SubmittedNight: { book: Schema.String },
  ClickedRemove: { book: Schema.String },
  SubmittedBook: {},
  GotBookId: { id: Schema.String, title: Schema.String, pages: Schema.Int, before: Schema.Int },
  SubmittedChange: { book: Schema.String, title: Schema.String, pages: Schema.Int },
  ClickedEnd: { book: Schema.String, finished: Schema.Boolean },
  ClickedReopen: { book: Schema.String },
  MovedNight: { ago: Schema.Int },
  Saved: { said: Schema.String, clear: Schema.Array(Field) },
  Failed: { behind: Schema.Boolean }
})

const save = (action: ReadingAction, said: string, clear: ReadonlyArray<typeof Field.Type> = []) =>
  NoteReading.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => ReadingMessage.Saved({ said, clear }),
      onFailure: (error) => ReadingMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

export const ReadingPage = Html.component({
  name: "ReadingPage",
  props: Schema.Struct({ now: Schema.Date, ago: Schema.Int }),
  model: Schema.Struct({
    /** How many days before today the night began that this shows. */
    ago: Schema.Int,
    night: Schema.String,
    title: Schema.String,
    pages: Schema.String,
    before: Schema.String,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: ReadingMessage,
  queries: {
    reading: {
      query: ReadReading,
      args: ({ props, model }) => ({ query: { day: dayName(props.now, model.ago) } }),
      dropPrevious: true
    }
  }
}).make({
  init: ($) => ({
    ago: nightOf($.props.ago, new Date().getHours()),
    night: "",
    title: "",
    pages: "",
    before: "",
    said: null,
    trouble: null
  }),
  update: ($, message) => {
    const day = dayName($.props.now, $.model.ago)
    const quiet = $.evolve({ said: null, trouble: null })
    return ReadingMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      SubmittedNight: ({ book }) => {
        const pages = whole($.model.night, 1, BOOK_LIMITS.night)
        return pages === null
          ? $.model
          : quiet
              .run(save({ _tag: "Note", day, book, pages }, `${count(pages)} saved.`, ["night"]))
              .run(cheer(logged(count(pages))))
      },
      ClickedRemove: ({ book }) => quiet.run(save({ _tag: "Note", day, book, pages: 0 }, "Removed.")).run(cheer(back)),
      SubmittedBook: () => {
        const title = $.model.title.trim()
        const pages = whole($.model.pages, 1, BOOK_LIMITS.pages)
        const before = $.model.before.trim() === "" ? 0 : whole($.model.before, 0, BOOK_LIMITS.pages)
        return title === "" || pages === null || before === null
          ? $.model
          : quiet.run(NewId.make().pipe(Command.map((id) => ReadingMessage.GotBookId({ id, title, pages, before }))))
      },
      GotBookId: ({ id, title, pages, before }) =>
        $.run(
          save({ _tag: "Start", id, title, pages, before, day }, "Enjoy your book.", ["title", "pages", "before"])
        ).run(cheer(logged())),
      SubmittedChange: ({ book, title, pages }) =>
        quiet.run(save({ _tag: "Change", book, title, pages }, "Changed.", ["title", "pages"])),
      ClickedEnd: ({ book, finished }) =>
        quiet
          .run(
            save({ _tag: "End", book, day, finished }, finished ? "Well done, you finished a book." : "Put aside.", [
              "night",
              "title",
              "pages"
            ])
          )
          .run(cheer(finished ? { kind: "goal", words: "Book finished!" } : back)),
      ClickedReopen: ({ book }) => quiet.run(save({ _tag: "Reopen", book }, "It is your current book again.")),
      MovedNight: ({ ago }) => $.evolve({ ago: Math.max(ago, 0), night: "", said: null, trouble: null }),
      Saved: ({ said, clear }) => $.evolve({ said, ...Object.fromEntries(clear.map((field) => [field, ""])) }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(NoteReading) || h.isRunning(NewId)
    const today = dayName(h.props.now)
    const { ago } = model
    const input = (
      field: typeof Field.Type,
      label: string,
      extra: { readonly inputmode: "text" | "numeric"; readonly placeholder?: string }
    ) =>
      h.label.class("field").children(
        h.span(label),
        h.input
          .attrs({ ...extra, autocomplete: "off", maxlength: "200" })
          .value(model[field])
          .on("input", ({ value }) => ReadingMessage.Typed({ field, value }))
      )

    const night = ({ current, noted }: Reading) => {
      const again = current !== null && noted.some(({ book }) => book === current.id)
      return h.section(
        noted.length > 0 &&
          h.ul.class("sessions eaten").children(
            noted.map(({ book, title, pages, claude }) =>
              h.li.key(book).children(
                h.span(title, claude === true && byClaude(h)),
                h.span(count(pages)),
                h.button
                  .attrs({ type: "button", "aria-label": `Remove ${count(pages)} of ${title}` })
                  .disabled(busy)
                  .on("click", ReadingMessage.ClickedRemove({ book }))
                  .children("×")
              )
            )
          ),
        current !== null &&
          h.form
            .class("inline")
            .attr("novalidate", "")
            .on("submit", ReadingMessage.SubmittedNight({ book: current.id }))
            .children(
              input(
                "night",
                again
                  ? "Correct the pages"
                  : ago === 0
                    ? "Pages tonight"
                    : ago === 1
                      ? "Pages last night"
                      : "Pages that night",
                { inputmode: "numeric" }
              ),
              h.button
                .class("main")
                .attr("type", "submit")
                .disabled(busy || whole(model.night, 1, BOOK_LIMITS.night) === null)
                .children("Save")
            )
      )
    }

    const book = (current: Book) => {
      const { id, title, pages, read } = current
      const over = read >= pages
      const plan = pace(current, today)
      const newTitle = model.title.trim() === "" ? title : model.title.trim()
      const newPages = model.pages.trim() === "" ? pages : whole(model.pages, 1, BOOK_LIMITS.pages)
      return h.section(
        h.h2(title),
        h.p.class("total").children(h.strong(String(Math.min(read, pages))), ` of ${count(pages)}`),
        h.progress
          .class(over && "full")
          .attrs({ max: String(pages), value: String(Math.min(read, pages)), "aria-label": "Pages read" }),
        h.p
          .class("soft")
          .children(
            over
              ? "You are at the end."
              : plan === null
                ? `${count(pages - read)} to go.`
                : `About ${count(plan.pages)} a night finishes it by ${shown(plan.by)}, a month after you began.`
          ),
        h.button
          .class(over && "main")
          .attr("type", "button")
          .disabled(busy)
          .on("click", ReadingMessage.ClickedEnd({ book: id, finished: true }))
          .children("I finished it"),
        h.details(
          h.summary("Change this book"),
          h.form
            .attr("novalidate", "")
            .on("submit", ReadingMessage.SubmittedChange({ book: id, title: newTitle, pages: newPages ?? pages }))
            .children(
              input("title", "Title", { inputmode: "text", placeholder: title }),
              input("pages", "Pages in the book", { inputmode: "numeric", placeholder: String(pages) }),
              h.button
                .attr("type", "submit")
                .disabled(busy || newPages === null || (newTitle === title && newPages === pages))
                .children("Save changes")
            ),
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", ReadingMessage.ClickedEnd({ book: id, finished: false }))
            .children("Stop without finishing")
        )
      )
    }

    const begin = () =>
      h.section(
        h.h2("Which book are you reading?"),
        h.form
          .attr("novalidate", "")
          .on("submit", ReadingMessage.SubmittedBook())
          .children(
            input("title", "Title", { inputmode: "text" }),
            h.div
              .class("choices")
              .children(
                input("pages", "Pages in the book", { inputmode: "numeric" }),
                input("before", "Already read", { inputmode: "numeric" })
              ),
            h.button
              .class("main")
              .attr("type", "submit")
              .disabled(
                busy ||
                  model.title.trim() === "" ||
                  whole(model.pages, 1, BOOK_LIMITS.pages) === null ||
                  (model.before.trim() !== "" && whole(model.before, 0, BOOK_LIMITS.pages) === null)
              )
              .children("Start this book")
          )
      )

    const finished = ({ current, finished }: Reading) => {
      const month = finished.filter(({ day }) => day.slice(0, 7) === today.slice(0, 7)).length
      return h.section(
        h.h2("A book a month"),
        h.p(
          month === 0
            ? "None finished yet this month."
            : month === 1
              ? "One finished this month."
              : `${month} finished this month.`
        ),
        finished.length > 0 &&
          h.ul.class("sessions eaten").children(
            finished.map(({ id, title, day }, n) =>
              h.li.key(id).children(
                h.span(title),
                h.span(shown(day)),
                // The last one can be taken back, for when it was a slip.
                n === 0 &&
                  current === null &&
                  h.button
                    .attrs({ type: "button", "aria-label": `Not finished: ${title}` })
                    .disabled(busy)
                    .on("click", ReadingMessage.ClickedReopen({ book: id }))
                    .children("×")
              )
            )
          )
      )
    }

    return h.main(
      h.header(
        h.h1(ago === 0 ? "Tonight" : ago === 1 ? "Last night" : `Night of ${shown(dayName(h.props.now, ago))}`),
        h.div.class("days").children(
          h.button
            .attr("type", "button")
            .on("click", ReadingMessage.MovedNight({ ago: ago + 1 }))
            .children("Night before"),
          ago > 0 &&
            h.button
              .attr("type", "button")
              .on("click", ReadingMessage.MovedNight({ ago: ago - 1 }))
              .children("Night after")
        )
      ),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.reading, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) =>
          h.div
            .class("page")
            .children(
              (value.current !== null || value.noted.length > 0) && night(value),
              value.current === null ? begin() : book(value.current),
              finished(value)
            )
      })
    )
  }
})
