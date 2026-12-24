import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component } from "effect/ui"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { live, LookAgain, ReadGym } from "./client.ts"
import { Draft, SaveDraft } from "./draft.ts"
import { GymPage } from "./GymPage.ts"
import { SignInPage } from "./SignInPage.ts"

export const AppMessage = UiSchema.TaggedEnum({ ClickedTryAgain: {} })

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({
    initialCode: Schema.String,
    address: Schema.String,
    initialDraft: Schema.NullOr(Draft)
  }),
  model: Schema.Struct({}),
  message: AppMessage,
  queries: { gym: { query: ReadGym, args: () => ({}) } }
}).make({
  init: () => ({}),
  update: { ClickedTryAgain: ($) => $.run(LookAgain.make().pipe(Command.asNoop)) },
  view: (h) =>
    AsyncResult.matchWithError(h.queries.gym, {
      onInitial: () => h.main.attr("aria-busy", "true").children(h.p.class("soft").children("Loading…")),
      onSuccess: ({ value }) =>
        GymPage(h, {
          key: "gym",
          props: { gym: value, address: h.props.address, initialDraft: h.props.initialDraft }
        }),
      onError: (error) =>
        error._tag === "Unauthorized"
          ? SignInPage(h, { key: "door", props: { initialCode: h.props.initialCode } })
          : h.main(
            h.h1("There is no connection"),
            h.button.class("main").attr("type", "button").on("click", AppMessage.ClickedTryAgain()).children("Try again")
          ),
      onDefect: () => h.main(h.h1("Something went wrong"), h.p("Load the page again."))
    })
})

export const App = AppNoDeps.pipe(Component.provide(live), Component.provide(SaveDraft.layer))
