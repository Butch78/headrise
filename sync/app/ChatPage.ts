import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { type Asked, type Chat, CHAT_LIMIT, type ChatAction, Question } from "../src/api.ts"
import { Ask, LookAgain, NewId, ReadChat, TidyChat } from "./client.ts"
import { dayName } from "./parts.ts"

const IDEAS = ["How was my week?", "What should I still eat today?", "Am I on track with my weight?"]

const SAID: Record<Exclude<Asked["said"], "answered">, string> = {
  off: "The chat has no key yet, so it cannot answer.",
  limit: `This month's limit of $${CHAT_LIMIT} leaves too little for an answer. It starts again next month.`,
  key: "The key was refused. Check it in Cloudflare.",
  trouble: "No answer came. Try again."
}

export const ChatMessage = UiSchema.TaggedEnum({
  Typed: { value: Schema.String },
  Submitted: {},
  ClickedIdea: { words: Schema.String },
  Prepared: { question: Question },
  Answered: { said: Schema.String },
  ClickedForget: { id: Schema.String },
  ClickedClear: {},
  Tidied: {},
  Failed: { behind: Schema.Boolean }
})

/** The clock is read when you ask, not when the page was opened. */
export const question = (id: string, words: string, now = new Date()): Question => ({
  id,
  words,
  day: dayName(now),
  time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
  offset: 0 - now.getTimezoneOffset()
})

const failed = (error: { readonly _tag: string }) => ChatMessage.Failed({ behind: error._tag === "Unauthorized" })
const prepare = (words: string) =>
  NewId.make().pipe(Command.map((id) => ChatMessage.Prepared({ question: question(id, words) })))
const tidy = (action: ChatAction) =>
  TidyChat.make({ payload: action }).pipe(Command.match({ onSuccess: () => ChatMessage.Tidied(), onFailure: failed }))

export const ChatPage = Html.component({
  name: "ChatPage",
  props: Schema.Struct({}),
  model: Schema.Struct({
    typed: Schema.String,
    /** What you asked, until its answer is here. */
    waiting: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: ChatMessage,
  queries: { chat: { query: ReadChat, args: () => ({}) } }
}).make({
  init: () => ({ typed: "", waiting: null, trouble: null }),
  update: ($, message) =>
    ChatMessage.match(message, {
      Typed: ({ value }) => $.evolve({ typed: value }),
      Submitted: () => {
        const words = $.model.typed.trim()
        return words === "" || $.model.waiting !== null
          ? $.model
          : $.evolve({ typed: "", waiting: words, trouble: null }).run(prepare(words))
      },
      ClickedIdea: ({ words }) =>
        $.model.waiting !== null ? $.model : $.evolve({ waiting: words, trouble: null }).run(prepare(words)),
      Prepared: ({ question }) =>
        $.run(
          Ask.make({ payload: question }).pipe(
            Command.match({
              onSuccess: ({ said }) => ChatMessage.Answered({ said }),
              onFailure: failed
            })
          )
        ),
      Answered: ({ said }) =>
        said === "answered"
          ? $.evolve({ waiting: null })
          : // Your words go back to where you typed them.
            $.evolve({
              waiting: null,
              typed: $.model.waiting ?? "",
              trouble: SAID[said as keyof typeof SAID] ?? SAID.trouble
            }),
      ClickedForget: ({ id }) => $.evolve({ trouble: null }).run(tidy({ _tag: "Forget", id })),
      ClickedClear: () => $.evolve({ trouble: null }).run(tidy({ _tag: "Clear" })),
      Tidied: () => $.model,
      Failed: ({ behind }) => {
        const told = $.evolve({
          waiting: null,
          typed: $.model.waiting ?? $.model.typed,
          trouble: "That did not work. Check your connection and try again."
        })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    }),
  view: (h, model) => {
    const busy = model.waiting !== null || h.isRunning(TidyChat)
    const said = (who: "you" | "claude", words: string, key: string) =>
      h.li
        .key(key)
        .class(who)
        .children(h.strong.class("who").children(who === "you" ? "You" : "Claude"), h.p.class("words").children(words))

    const form = () =>
      h.form.on("submit", ChatMessage.Submitted()).children(
        h.label.class("field").children(
          h.span("Your question"),
          h.textarea
            .attrs({ maxlength: "2000", rows: "3" })
            .value(model.typed)
            .on("input", ({ value }) => ChatMessage.Typed({ value }))
        ),
        h.button
          .class("main")
          .attr("type", "submit")
          .disabled(busy || model.typed.trim() === "")
          .children(busy ? "Thinking…" : "Ask")
      )

    const talk = ({ messages }: Chat) =>
      messages.length === 0 && model.waiting === null
        ? h.section(
            h.h2("Ask about your days"),
            h.div
              .class("ideas")
              .children(
                IDEAS.map((words) =>
                  h.button
                    .key(words)
                    .attr("type", "button")
                    .on("click", ChatMessage.ClickedIdea({ words }))
                    .children(words)
                )
              )
          )
        : h.ul
            .class("chat")
            .attrs({ role: "log", "aria-label": "Conversation" })
            .children(
              ...messages
                .filter(
                  ({ who, words }, n) =>
                    // While it is thinking, the page may already know your question from the database.
                    !(model.waiting !== null && n === messages.length - 1 && who === "you" && words === model.waiting)
                )
                .map(({ id, who, words }) => said(who, words, id)),
              ...(model.waiting === null
                ? []
                : [
                    said("you", model.waiting, "waiting"),
                    h.li.key("thinking").class("claude soft").children("Thinking…")
                  ])
            )

    const memory = ({ remembered }: Chat) =>
      h.details(
        h.summary(`What it remembers (${remembered.length})`),
        remembered.length === 0
          ? h.p.class("soft").children("Nothing yet. Tell it something about you, such as a food you avoid.")
          : h.ul.class("sessions noted").children(
              remembered.map(({ id, fact }) =>
                h.li.key(id).children(
                  h.span.class("words").children(fact),
                  h.button
                    .attrs({ type: "button", "aria-label": `Forget: ${fact}` })
                    .disabled(busy)
                    .on("click", ChatMessage.ClickedForget({ id }))
                    .children("×")
                )
              )
            )
      )

    return h.main(
      h.header(h.h1("Chat")),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.chat, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) =>
          h.div
            .class("page")
            .children(
              ...(value.on
                ? [talk(value), form()]
                : [
                    h.section(
                      h.h2("The chat is not switched on"),
                      h.p(
                        "Add a Claude API key to the Worker in Cloudflare, as a secret named ",
                        h.code("HEADRISE_CLAUDE_KEY"),
                        "."
                      )
                    )
                  ]),
              memory(value),
              value.messages.length > 0 &&
                h.button
                  .attr("type", "button")
                  .disabled(busy)
                  .on("click", ChatMessage.ClickedClear())
                  .children("Delete this conversation"),
              h.p
                .class("soft")
                .children(
                  `$${value.spent.toFixed(2)} of $${CHAT_LIMIT} used this month. Your questions, and what it looks up to answer them, go to Anthropic. It can only read, and it cannot see money. It looks at People when you ask about someone.`
                )
            )
      })
    )
  }
})
