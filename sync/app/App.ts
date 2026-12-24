import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { live, LookAgain, ReadGym } from "./client.ts"
import { Draft, SaveDraft } from "./draft.ts"
import { FoodPage } from "./FoodPage.ts"
import { GymPage } from "./GymPage.ts"
import { AppRoute } from "./routes.ts"
import { SignInPage } from "./SignInPage.ts"

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ClickedTryAgain: {}
})

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    initialCode: Schema.String,
    address: Schema.String,
    initialDraft: Schema.NullOr(Draft)
  }),
  model: Schema.Struct({ route: AppRoute }),
  message: AppMessage,
  queries: { gym: { query: ReadGym, args: () => ({}) } }
}).make({
  init: ($) => ({ route: $.props.route }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route }))
  ],
  head: ({ model }) => [Head.title(model.route._tag === "Food" ? "Food: Headrise" : "Gym: Headrise")],
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    ClickedTryAgain: ($) => $.run(LookAgain.make().pipe(Command.asNoop))
  },
  view: (h, { route }) =>
    AsyncResult.matchWithError(h.queries.gym, {
      onInitial: () => h.main.attr("aria-busy", "true").children(h.p.class("soft").children("Loading…")),
      onSuccess: ({ value }) =>
        h.div(
          h.nav.attr("aria-label", "Pages").children(
            h.a.attrs({ href: AppRoute.Gym.href(), "aria-current": route._tag === "Food" ? undefined : "page" }).children("Gym"),
            h.a.attrs({ href: AppRoute.Food.href(), "aria-current": route._tag === "Food" ? "page" : undefined }).children("Food")
          ),
          route._tag === "Food"
            ? FoodPage(h, { key: "food", props: { now: new Date(new Date().toDateString()) } })
            : GymPage(h, {
              key: "gym",
              props: { gym: value, address: h.props.address, initialDraft: h.props.initialDraft }
            })
        ),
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
