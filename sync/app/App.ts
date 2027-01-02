import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Allow } from "../src/api.ts"
import { ChatPage } from "./ChatPage.ts"
import { live, LookAgain, ReadChatLink, ReadGym } from "./client.ts"
import { ConnectPage } from "./ConnectPage.ts"
import { Draft, SaveDraft } from "./draft.ts"
import { canBuzz, Cheer, readChoice, SaveChoice, TryBuzz } from "./feel.ts"
import { FoodPage } from "./FoodPage.ts"
import { GermanPage } from "./GermanPage.ts"
import { GymPage } from "./GymPage.ts"
import { HealthPage } from "./HealthPage.ts"
import { Icon } from "./icons.ts"
import { Leave } from "./leave.ts"
import { MoneyPage } from "./MoneyPage.ts"
import { daysAgo } from "./parts.ts"
import { PeoplePage } from "./PeoplePage.ts"
import { PersonPage } from "./PersonPage.ts"
import { PhonePage } from "./PhonePage.ts"
import { Control, readNow } from "./player.ts"
import { PlayerBar, PodcastPage } from "./PodcastPage.ts"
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
/** The menu. A name with more than one page shows the first, and the others beside it at the top. */
const MENU = [
  { name: "Today", pages: ["Today"] },
  { name: "Food", pages: ["Food"] },
  { name: "Fitness", pages: ["Gym", "Health"] },
  { name: "Learning", pages: ["German", "Reading"] },
  { name: "Life", pages: ["People", "Money", "Podcast"] }
] as const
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
  queries: { gym: { query: ReadGym, args: () => ({}) }, link: { query: ReadChatLink, args: () => ({}) } }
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
    // Until you keep an address in Settings, the chat is the one of this app.
    const project = AsyncResult.getOrElse(h.queries.link, () => ({ address: null })).address
    return AsyncResult.matchWithError(h.queries.gym, {
      onInitial: () => h.main.attr("aria-busy", "true").children(h.p.class("soft").children("Loading…")),
      onSuccess: ({ value }) =>
        h.div(
          h.nav.attr("aria-label", "Pages").children(
            MENU.map(({ name, pages }) =>
              h.a
                .key(name)
                .attrs({ href: AppRoute[pages[0]].href(), "aria-current": mark(route, pages[0], pages) })
                .children(Icon(h, name), h.span(name))
            )
          ),
          h.div.class("tools").children(
            h.a
              .attrs(
                project === null
                  ? { href: AppRoute.Chat.href(), "aria-label": "Chat", "aria-current": mark(route, "Chat", []) }
                  : { href: project, target: "_blank", rel: "noreferrer", "aria-label": "Chat in Claude" }
              )
              .children(Icon(h, "Chat")),
            h.a
              .attrs({
                href: AppRoute.Settings.href(),
                "aria-label": "Settings",
                "aria-current": mark(route, "Settings", SETTINGS)
              })
              .children(Icon(h, "Settings"))
          ),
          ...MENU.filter(({ pages }) => pages.length > 1 && pages.some((page) => page === pageOf(route))).map(
            ({ name, pages }) =>
              h.div
                .key(`${name} pages`)
                .class("tabs")
                .attrs({ role: "navigation", "aria-label": name })
                .children(
                  pages.map((page) =>
                    h.a
                      .key(page)
                      .attrs({ href: AppRoute[page].href(), "aria-current": mark(route, page, []) })
                      .children(page)
                  )
                )
          ),
          route._tag !== "Podcast" && PlayerBar(h, { key: "player", props: { initialNow: readNow() } }),
          pageOf(route) === "Today"
            ? TodayPage(h, {
                key: "today",
                props: { now: today, gym: value, android: navigator.userAgent.includes("Android") }
              })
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
                      : route._tag === "Podcast"
                        ? PodcastPage(h, { key: "podcast", props: { initialNow: readNow() } })
                        : route._tag === "Money"
                          ? MoneyPage(h, { key: "money", props: {} })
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
  Component.provide(Control.layer),
  Component.provide(Leave.layer),
  Component.provide(Cheer.layer),
  Component.provide(SaveChoice.layer),
  Component.provide(TryBuzz.layer)
)
