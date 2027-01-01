import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Allow } from "../src/api.ts"
import { ChatPage } from "./ChatPage.ts"
import { live, LookAgain, ReadGym } from "./client.ts"
import { ConnectPage } from "./ConnectPage.ts"
import { Draft, SaveDraft } from "./draft.ts"
import { canBuzz, Cheer, readChoice, SaveChoice } from "./feel.ts"
import { FoodPage } from "./FoodPage.ts"
import { GermanPage } from "./GermanPage.ts"
import { GymPage } from "./GymPage.ts"
import { HealthPage } from "./HealthPage.ts"
import { Icon } from "./icons.ts"
import { Leave } from "./leave.ts"
import { MorePage } from "./MorePage.ts"
import { daysAgo } from "./parts.ts"
import { PeoplePage } from "./PeoplePage.ts"
import { PersonPage } from "./PersonPage.ts"
import { PhonePage } from "./PhonePage.ts"
import { Subscribe, readStanding } from "./push.ts"
import { ReadingPage } from "./ReadingPage.ts"
import { RemindersPage } from "./RemindersPage.ts"
import { AppRoute } from "./routes.ts"
import { SettingsPage } from "./SettingsPage.ts"
import { SignInPage } from "./SignInPage.ts"
import { readSwaps, SaveSwaps } from "./swaps.ts"
import { TodayPage } from "./TodayPage.ts"

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ClickedTryAgain: {}
})

/** An address that does not exist shows today. */
const pageOf = (route: AppRoute) =>
  route._tag === "NotFound" ? "Today" : route._tag === "Today" && route.search.day !== undefined ? "Gym" : route._tag
/** The ones in the menu. More leads to all others, and is marked while you are on one of them. */
const PAGES = ["Today", "Food", "Gym", "German", "More"] as const
const MORE: ReadonlyArray<string> = ["Health", "Reading", "People", "Chat"]
const SETTINGS: ReadonlyArray<string> = ["Reminders", "Connect"]
/** Marks the way to the page that you are on, or to one behind it. */
const mark = (route: AppRoute, to: string, behind: ReadonlyArray<string>) =>
  pageOf(route) === to ? "page" : behind.includes(pageOf(route)) ? "true" : undefined

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    initialCode: Schema.String,
    address: Schema.String,
    asked: Schema.NullOr(Allow),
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
  head: ({ model }) => [Head.title(`${pageOf(model.route)}: Headrise`)],
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    ClickedTryAgain: ($) => $.run(LookAgain.make().pipe(Command.asNoop))
  },
  view: (h, { route }) => {
    // Midnight, so that the pages change only when the day does.
    const today = new Date(new Date().toDateString())
    const ago = "search" in route && "day" in route.search ? daysAgo(today, route.search.day) : 0
    return AsyncResult.matchWithError(h.queries.gym, {
      onInitial: () => h.main.attr("aria-busy", "true").children(h.p.class("soft").children("Loading…")),
      onSuccess: ({ value }) =>
        h.div(
          h.nav.attr("aria-label", "Pages").children(
            PAGES.map((page) =>
              h.a
                .key(page)
                .attrs({
                  href: AppRoute[page].href(),
                  "aria-current": mark(route, page, page === "More" ? MORE : [])
                })
                .children(Icon(h, page), h.span(page))
            )
          ),
          h.a
            .class("cog")
            .attrs({
              href: AppRoute.Settings.href(),
              "aria-label": "Settings",
              "aria-current": mark(route, "Settings", SETTINGS)
            })
            .children(Icon(h, "Settings")),
          pageOf(route) === "Today"
            ? TodayPage(h, { key: "today", props: { now: today, gym: value } })
            : route._tag === "Food"
              ? FoodPage(h, { key: `food ${ago}`, props: { now: today, ago, initialSwaps: readSwaps() } })
              : route._tag === "Health"
                ? HealthPage(h, { key: "health", props: { now: today } })
                : route._tag === "German"
                  ? GermanPage(h, { key: `german ${ago}`, props: { now: today, ago } })
                  : route._tag === "Reading"
                    ? ReadingPage(h, { key: `reading ${ago}`, props: { now: today, ago } })
                    : route._tag === "Chat"
                      ? ChatPage(h, { key: "chat", props: {} })
                      : route._tag === "More"
                        ? MorePage(h)
                        : route._tag === "Settings"
                          ? SettingsPage(h, {
                              key: "settings",
                              props: {
                                now: today,
                                gym: value,
                                address: h.props.address,
                                initialFeel: readChoice(),
                                canBuzz: canBuzz(),
                                android: navigator.userAgent.includes("Android")
                              }
                            })
                          : route._tag === "Reminders"
                            ? RemindersPage(h, { key: "reminders", props: { initialStanding: readStanding() } })
                            : route._tag === "Connect"
                              ? ConnectPage(h, {
                                  key: "connect",
                                  props: { asked: h.props.asked, address: h.props.address }
                                })
                              : route._tag === "Phone"
                                ? PhonePage(h, { key: "phone", props: { challenge: route.search.challenge ?? null } })
                                : route._tag === "People"
                                  ? route.search.who === undefined
                                    ? PeoplePage(h, { key: "people", props: { now: today } })
                                    : PersonPage(h, {
                                        key: `person ${route.search.who}`,
                                        props: { now: today, id: route.search.who }
                                      })
                                  : GymPage(h, {
                                      key: `gym ${ago}`,
                                      props: {
                                        now: today,
                                        ago,
                                        gym: value,
                                        initialDraft: h.props.initialDraft
                                      }
                                    })
        ),
      onError: (error) =>
        error._tag === "Unauthorized"
          ? SignInPage(h, { key: "door", props: { initialCode: h.props.initialCode } })
          : h.main(
              h.h1("There is no connection"),
              h.button
                .class("main")
                .attr("type", "button")
                .on("click", AppMessage.ClickedTryAgain())
                .children("Try again")
            ),
      onDefect: () => h.main(h.h1("Something went wrong"), h.p("Load the page again."))
    })
  }
})

export const App = AppNoDeps.pipe(
  Component.provide(live),
  Component.provide(SaveDraft.layer),
  Component.provide(SaveSwaps.layer),
  Component.provide(Subscribe.layer),
  Component.provide(Leave.layer),
  Component.provide(Cheer.layer),
  Component.provide(SaveChoice.layer)
)
