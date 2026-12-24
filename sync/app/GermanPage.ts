import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ENOUGH_GERMAN, type German, type GermanAction, HOURS } from "../src/api.ts"
import { Learn, LookAgain, NewIds, ReadGerman, Say } from "./client.ts"
import { isRight, next, readWords, solved } from "./exercise.ts"
import { dayName, shown, Stepper } from "./parts.ts"

/** So a word you did not know comes back after a few others. */
const REST = 3

const ASK_NOTEBOOK =
  "List all the vocabulary from my lessons, one per line, as: German = English. Give every noun its article. No headings and no other text."

const Field = Schema.Literals(["typed", "what", "due", "pasted"])

export const GermanMessage = UiSchema.TaggedEnum({
  Typed: { field: Field, value: Schema.String },
  Submitted: {},
  ClickedDontKnow: {},
  ClickedListen: { text: Schema.String },
  SubmittedHomework: {},
  ToggledHomework: { id: Schema.String, done: Schema.Boolean },
  ClickedRemoveHomework: { id: Schema.String },
  SubmittedWords: {},
  ClickedRemoveWord: { id: Schema.String },
  ChangedHour: { hour: Schema.Int },
  GotIds: { ids: Schema.Array(Schema.String), pasted: Schema.String },
  GotHomeworkId: { id: Schema.String, what: Schema.String, due: Schema.String },
  Saved: { said: Schema.NullOr(Schema.String), clear: Schema.Array(Field) },
  Failed: { behind: Schema.Boolean }
})

const save = (action: GermanAction, said: string | null, clear: ReadonlyArray<typeof Field.Type> = []) =>
  Learn.make({ payload: action }).pipe(Command.match({
    onSuccess: () => GermanMessage.Saved({ said, clear }),
    onFailure: (error) => GermanMessage.Failed({ behind: error._tag === "Unauthorized" })
  }))

const Answered = Schema.Struct({
  id: Schema.String,
  topic: Schema.String,
  ask: Schema.String,
  answers: Schema.Array(Schema.String),
  hint: Schema.NullOr(Schema.String),
  right: Schema.Boolean
})

export const GermanPage = Html.component({
  name: "GermanPage",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({
    typed: Schema.String,
    /** The exercise that was just answered, until you go on. */
    answered: Schema.NullOr(Answered),
    recent: Schema.Array(Schema.String),
    what: Schema.String,
    due: Schema.String,
    pasted: Schema.String,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: GermanMessage,
  queries: { german: { query: ReadGerman, args: ({ props }) => ({ query: { day: dayName(props.now) } }) } }
}).make({
  init: () => ({ typed: "", answered: null, recent: [], what: "", due: "", pasted: "", said: null, trouble: null }),
  update: ($, message) => {
    const day = dayName($.props.now)
    const quiet = $.evolve({ said: null, trouble: null })
    const german = AsyncResult.getOrElse($.queries.german, () => null)
    const answer = (typed: string) => {
      const task = german === null ? null : next(german, day, $.model.recent)
      if (task === null) return $.model
      const { box, ...card } = task
      const right = isRight(typed, card)
      return $.evolve({
        answered: { ...card, right },
        recent: [card.id, ...$.model.recent].slice(0, REST),
        said: null,
        trouble: null
      }).run(save({ _tag: "Answer", card: card.id, box, right, day }, null))
    }
    return GermanMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      Submitted: () =>
        $.model.answered !== null
          ? $.evolve({ answered: null, typed: "" })
          : $.model.typed.trim() === "" ? $.model : answer($.model.typed),
      ClickedDontKnow: () => answer(""),
      ClickedListen: ({ text }) => $.run(Say.make({ text }).pipe(Command.asNoop)),
      SubmittedHomework: () => {
        const { what, due } = $.model
        return what.trim() === "" || due === ""
          ? $.model
          : quiet.run(NewIds.make({ count: 1 }).pipe(
            Command.map(([id]) => GermanMessage.GotHomeworkId({ id: id!, what: what.trim(), due }))
          ))
      },
      GotHomeworkId: ({ id, what, due }) =>
        $.run(save({ _tag: "AddHomework", id, what, due }, "Homework added.", ["what", "due"])),
      ToggledHomework: ({ id, done }) => quiet.run(save({ _tag: "MarkHomework", id, done, day }, done ? "Well done." : null)),
      ClickedRemoveHomework: ({ id }) => quiet.run(save({ _tag: "RemoveHomework", id }, "Removed.")),
      SubmittedWords: () => {
        const { pasted } = $.model
        const count = readWords(pasted).length
        return count === 0
          ? $.model
          : quiet.run(NewIds.make({ count }).pipe(Command.map((ids) => GermanMessage.GotIds({ ids, pasted }))))
      },
      GotIds: ({ ids, pasted }) => {
        const words = readWords(pasted).map((word, n) => ({ id: ids[n]!, ...word }))
        return $.run(save({ _tag: "AddWords", words }, `${words.length} ${words.length === 1 ? "word" : "words"} saved.`, ["pasted"]))
      },
      ClickedRemoveWord: ({ id }) => quiet.run(save({ _tag: "RemoveWord", id }, "Removed.")),
      ChangedHour: ({ hour }) => quiet.run(save({ _tag: "SetHour", hour }, null)),
      Saved: ({ said, clear }) => $.evolve({ said, ...Object.fromEntries(clear.map((field) => [field, ""])) }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const { answered } = model
    const busy = h.isRunning(Learn) || h.isRunning(NewIds)
    const today = dayName(h.props.now)
    const listen = (text: string) =>
      h.button.attrs({ type: "button", lang: "en" }).on("click", GermanMessage.ClickedListen({ text })).children("Listen")

    const exercise = (german: German) => {
      const task = answered ?? next(german, today, model.recent)
      const { answers } = german
      return h.section(
        h.p.class("soft").children(
          answers === 0
            ? `${ENOUGH_GERMAN} exercises for today`
            : answers < ENOUGH_GERMAN
            ? `${answers} of ${ENOUGH_GERMAN} for today`
            : `${answers} today. That is enough, and you can go on if you like.`
        ),
        h.progress.class(answers >= ENOUGH_GERMAN && "full")
          .attrs({ max: String(ENOUGH_GERMAN), value: String(Math.min(answers, ENOUGH_GERMAN)), "aria-label": "Exercises today" }),
        task === null ? h.p("You know everything here for now.") : h.form.class("exercise").attr("novalidate", "")
          .on("submit", GermanMessage.Submitted()).children(
            h.p.class("soft").children(task.topic),
            h.label.class("field").children(
              h.span.class("ask").attr("lang", task.ask.includes("___") ? "de" : "en").children(task.ask),
              task.hint !== null && h.span.class("soft").children(task.hint),
              h.input.attrs({
                lang: "de",
                autocomplete: "off",
                autocapitalize: "off",
                autocorrect: "off",
                spellcheck: "false",
                enterkeyhint: "go",
                placeholder: task.ask.includes("___") ? "What goes in the gap?" : "In German, with der, die or das",
                readonly: answered === null ? undefined : ""
              }).value(model.typed).on("input", ({ value }) => GermanMessage.Typed({ field: "typed", value }))
            ),
            h.div.class("verdict").attr("role", "status").children(
              answered !== null && h.p.class(answered.right ? "right" : "wrong").children(
                answered.right ? "Right: " : "It is: ",
                h.strong.attr("lang", "de").children(solved(answered)),
                !answered.right && ". It comes back in a moment."
              )
            ),
            h.div.class("choices").children(
              answered === null
                ? h.button.attr("type", "button").disabled(busy).on("click", GermanMessage.ClickedDontKnow()).children("I don't know")
                : listen(solved(answered)),
              h.button.class("main").attr("type", "submit")
                .disabled(answered === null && (busy || model.typed.trim() === ""))
                .children(answered === null ? "Check" : "Next")
            )
          )
      )
    }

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
        ),
        Stepper(h, {
          label: "Remind me at (hour)",
          value: german.hour,
          min: HOURS[0],
          max: HOURS[1],
          change: (hour) => GermanMessage.ChangedHour({ hour })
        }),
        h.p.class("soft").children(
          "Your computer reminds you once a day, when you are at the desk: about homework due by tomorrow, and exercises that are left."
        )
      )

    const words = (german: German) => {
      const found = readWords(model.pasted).length
      return h.details(
        h.summary(german.words.length === 0 ? "Words from your course" : `Words from your course (${german.words.length})`),
        h.p("To bring in the words from your notebook, open its chat in NotebookLM, and ask:"),
        h.p.class("code").children(ASK_NOTEBOOK),
        h.p("Then copy the answer and paste it here. They come before the built-in ones."),
        h.form.attr("novalidate", "").on("submit", GermanMessage.SubmittedWords()).children(
          h.label.class("field").children(
            h.span("German = English, one on each line"),
            h.textarea.attrs({ rows: "6", autocomplete: "off", spellcheck: "false", placeholder: "der Kurs = the course" })
              .value(model.pasted).on("input", ({ value }) => GermanMessage.Typed({ field: "pasted", value }))
          ),
          h.button.attr("type", "submit").disabled(busy || found === 0)
            .children(found === 0 ? "Save the words" : `Save ${found} ${found === 1 ? "word" : "words"}`)
        ),
        german.words.length > 0 && h.ul.class("sessions eaten").children(
          german.words.map(({ id, de, en }) =>
            h.li.key(id).children(
              h.span.attr("lang", "de").children(de),
              h.span(en),
              h.button.attrs({ type: "button", "aria-label": `Remove ${de}` }).disabled(busy)
                .on("click", GermanMessage.ClickedRemoveWord({ id })).children("×")
            )
          )
        )
      )
    }

    return h.main(
      h.header(h.h1("German")),
      h.div.class("news").attr("role", "status").children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.german, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () => h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => h.div.class("page").children(exercise(value), homework(value), words(value))
      })
    )
  }
})
