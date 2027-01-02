import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { ClaudeAddress, FOOD_LIMITS, Gym, HOURS, MINUTES } from "../src/api.ts"
import type { Action, ChatLink, Food } from "../src/api.ts"
import { LIFTS, Maxes } from "../src/nsuns.ts"
import {
  Act,
  AddDevice,
  Eat,
  KeepChatLink,
  Learn,
  LookAgain,
  ReadChatLink,
  ReadClaude,
  ReadFood,
  ReadGerman,
  ReadNudges,
  ReadScreen,
  SignOut,
  StopPhone
} from "./client.ts"
import { cheer, Choice, logged, oops } from "./feel.ts"
import { FeelSwitches } from "./FeelSwitches.ts"
import { Leave } from "./leave.ts"
import { amount, dayName, Stepper } from "./parts.ts"
import { AppRoute } from "./routes.ts"
import { Weights, WeightsEvents } from "./Weights.ts"

/** The hour to begin with. */
const EVENING = 17

/** Grams of protein per kg you weigh. Studies of people who lift found little gain beyond it. */
const PER_KG = 1.6
const [LEAST, MOST] = FOOD_LIMITS.goal

/** A goal that fits a weight, in steps of five grams. */
export const goalFor = (kg: number) => Math.min(Math.max(Math.round((kg * PER_KG) / 5) * 5, LEAST), MOST)

/** The Android app's own screen, for what a page cannot do. It is the way back from pairing, without a code. */
export const PHONE_SETTINGS = "intent://paired#Intent;scheme=headrise;package=cards.fruit.headrise;end"

export const SettingsMessage = UiSchema.TaggedEnum({
  ChangedSessions: { sessions: Schema.Int },
  TypedProtein: { value: Schema.String },
  SubmittedProtein: {},
  ChoseProtein: { grams: Schema.Int },
  ChoseCut: { cut: Schema.Boolean },
  ChangedPullUps: { most: Schema.Int },
  ChoseWeights: { maxes: Maxes },
  ChangedHour: { hour: Schema.NullOr(Schema.Int) },
  TypedLink: { value: Schema.String },
  SubmittedLink: {},
  ClickedForgetLink: {},
  ClickedPhoneSettings: {},
  ClickedStopPhone: {},
  ClickedAddDevice: {},
  GotCode: { code: Schema.String },
  ClickedSignOut: {},
  Saved: { said: Schema.NullOr(Schema.String) },
  Failed: { behind: Schema.Boolean }
})

const isClaude = Schema.is(ClaudeAddress)
const LINKED = "Saved. The chat icon opens it from now on."

const failed = (error: { readonly _tag: string }) =>
  SettingsMessage.Failed({ behind: error._tag === "Unauthorized" || error._tag === "Conflict" })
const saved = (said: string | null) => ({ onSuccess: () => SettingsMessage.Saved({ said }), onFailure: failed })
const act = (action: Action, said: string) => Act.make({ payload: action }).pipe(Command.match(saved(said)))

/** Everything that you set once, in one place. What you note each day is on the other pages. */
export const SettingsPage = Html.component({
  name: "SettingsPage",
  props: Schema.Struct({
    now: Schema.Date,
    gym: Gym,
    address: Schema.String,
    initialFeel: Choice,
    canBuzz: Schema.Boolean,
    /** Whether this is an Android phone, where the app may have a screen of its own. */
    android: Schema.Boolean
  }),
  model: Schema.Struct({
    protein: Schema.String,
    link: Schema.String,
    code: Schema.NullOr(Schema.String),
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: SettingsMessage,
  queries: {
    food: { query: ReadFood, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    german: { query: ReadGerman, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    nudges: { query: ReadNudges, args: () => ({}) },
    link: { query: ReadChatLink, args: () => ({}) },
    claude: { query: ReadClaude, args: () => ({}) },
    screen: { query: ReadScreen, args: ({ props }) => ({ query: { day: dayName(props.now) } }) }
  }
}).make({
  init: () => ({ protein: "", link: "", code: null, said: null, trouble: null }),
  update: ($, message) => {
    const quiet = $.evolve({ said: null, trouble: null })
    const aim = (grams: number) =>
      quiet.run(
        Eat.make({ payload: { _tag: "SetGoal", day: dayName($.props.now), grams } }).pipe(
          Command.match(saved("Protein goal saved."))
        )
      )
    return SettingsMessage.match(message, {
      ChangedSessions: ({ sessions }) => quiet.run(act({ _tag: "SetGoal", sessions }, "Goal saved.")),
      TypedProtein: ({ value }) => $.evolve({ protein: value }),
      SubmittedProtein: () => {
        const grams = amount($.model.protein, LEAST, MOST)
        return grams === null ? $.model : aim(Math.round(grams))
      },
      ChoseProtein: ({ grams }) => aim(grams),
      ChoseCut: ({ cut }) =>
        quiet.run(act({ _tag: "SetCut", cut }, cut ? "This is the lighter version now." : "Back to the full version.")),
      ChangedPullUps: ({ most }) => quiet.run(act({ _tag: "SetPullUps", most }, "Pull-ups saved.")),
      ChoseWeights: ({ maxes }) => quiet.run(act({ _tag: "SetMaxes", maxes }, "Weights saved.")),
      ChangedHour: ({ hour }) =>
        quiet.run(Learn.make({ payload: { _tag: "SetHour", hour } }).pipe(Command.match(saved(null)))),
      TypedLink: ({ value }) => $.evolve({ link: value }),
      SubmittedLink: () => {
        const address = $.model.link.trim()
        return isClaude(address)
          ? quiet.run(KeepChatLink.make({ payload: { address } }).pipe(Command.match(saved(LINKED))))
          : $.model
      },
      ClickedForgetLink: () =>
        quiet.run(
          KeepChatLink.make({ payload: { address: null } }).pipe(
            Command.match(saved("The chat icon opens the chat in this app again."))
          )
        ),
      ClickedPhoneSettings: () => $.run(Leave.make({ to: PHONE_SETTINGS }).pipe(Command.asNoop)),
      ClickedStopPhone: () =>
        quiet.run(
          StopPhone.make().pipe(
            Command.match(saved("Disconnected. Your phone sends nothing more, and its widgets stop."))
          )
        ),
      ClickedAddDevice: () =>
        quiet.run(
          AddDevice.make({}).pipe(
            Command.match({ onSuccess: ({ code }) => SettingsMessage.GotCode({ code }), onFailure: failed })
          )
        ),
      GotCode: ({ code }) => $.evolve({ code }),
      ClickedSignOut: () => quiet.run(SignOut.make({}).pipe(Command.match(saved(null)))),
      Saved: ({ said }) =>
        $.evolve({
          said,
          ...(said === "Protein goal saved." ? { protein: "" } : {}),
          ...(said === LINKED ? { link: "" } : {})
        }).run(cheer(logged())),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const { gym, address, initialFeel, canBuzz, android } = h.props
    const { programme } = gym
    const { food, german, nudges, link, claude, screen } = h.queries
    const busy =
      h.isRunning(Act) || h.isRunning(Eat) || h.isRunning(Learn) || h.isRunning(KeepChatLink) || h.isRunning(StopPhone)
    /** One part that does not load leaves the others as they are. */
    const loaded = <A, E, B>(result: AsyncResult.AsyncResult<A, E>, show: (value: A) => B) =>
      AsyncResult.match(result, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () => h.p.class("trouble").children("This could not be loaded."),
        onSuccess: ({ value }) => show(value)
      })
    /** What a row says beside its name. */
    const state = <A, E>(result: AsyncResult.AsyncResult<A, E>, say: (value: A) => string) =>
      AsyncResult.match(result, {
        onInitial: () => "Loading…",
        onFailure: () => "Could not be loaded",
        onSuccess: ({ value }) => say(value)
      })
    const row = (page: "Reminders" | "Connect", name: string, says: string) =>
      h.ul
        .class("rows")
        .children(
          h.li.children(
            h.a.attr("href", AppRoute[page].href()).children(h.strong(name), h.span.class("soft").children(says))
          )
        )

    const protein = ({ goal, weights }: Food) => {
      const newest = weights[0]
      return h.div.class("part").children(
        h.form
          .class("inline")
          .attr("novalidate", "")
          .on("submit", SettingsMessage.SubmittedProtein())
          .children(
            h.label.class("field").children(
              h.span(goal === null ? "Protein a day, g" : `Protein a day, g (now ${goal})`),
              h.input
                .attrs({ inputmode: "decimal", autocomplete: "off" })
                .value(model.protein)
                .on("input", ({ value }) => SettingsMessage.TypedProtein({ value }))
            ),
            h.button
              .attr("type", "submit")
              .disabled(busy || amount(model.protein, LEAST, MOST) === null)
              .children("Save")
          ),
        newest !== undefined &&
          goal === null &&
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", SettingsMessage.ChoseProtein({ grams: goalFor(newest.kg) }))
            .children(`Use ${goalFor(newest.kg)} g, for your weight`),
        h.p
          .class("soft")
          .children(
            "For people who lift, ",
            h.a
              .attrs({ href: "https://doi.org/10.1136/bjsports-2017-097608", rel: "noreferrer" })
              .children("a review of 49 studies"),
            " found little extra gain above 1.6 g for each kg you weigh. With kidney disease, ask your doctor first."
          )
      )
    }

    const training = (programme: NonNullable<Gym["programme"]>) => {
      const { cut } = programme.next
      return h.section(
        h.h2("Training"),
        h.p(
          cut
            ? "You are on the version for a cut: fewer heavy sets, and more for shoulders, back and arms."
            : "Eating less for a while? The version for a cut has fewer heavy sets, and more for shoulders, back and arms. Your weights stay."
        ),
        h.button
          .attr("type", "button")
          .disabled(busy)
          .on("click", SettingsMessage.ChoseCut({ cut: !cut }))
          .children(cut ? "Go back to full nSuns" : "Use the version for a cut"),
        cut &&
          Stepper(h, {
            label: "Most pull-ups in one go",
            value: gym.pullUps ?? 0,
            min: 0,
            max: 50,
            change: (most) => SettingsMessage.ChangedPullUps({ most })
          }),
        cut &&
          h.p
            .class("soft")
            .children("Your sets are about two thirds of it. Below 8, lat pulldowns make up for the rest."),
        h.details(
          h.summary("Training maxes"),
          h.p
            .class("soft")
            .children(
              cut
                ? "About 90% of what you can lift once. In this version only the bench goes up by itself. If a lift stalls, take a tenth off."
                : "About 90% of what you can lift once. They go up by themselves after a good set. If a lift stalls, take a tenth off."
            ),
          Weights(h, {
            key: LIFTS.map((lift) => programme.maxes[lift]).join(" "),
            props: { initial: programme.maxes, beginning: false, busy },
            onEmit: WeightsEvents.match({ Chosen: ({ maxes }) => SettingsMessage.ChoseWeights({ maxes }) })
          })
        )
      )
    }

    const computer = (hour: number | null) =>
      h.div.class("part").children(
        hour === null
          ? h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", SettingsMessage.ChangedHour({ hour: EVENING }))
              .children("Remind me of German at my computer")
          : Stepper(h, {
              label: "German at my computer (hour)",
              value: hour,
              min: HOURS[0],
              max: HOURS[1],
              change: (hour) => SettingsMessage.ChangedHour({ hour })
            }),
        h.p
          .class("soft")
          .children("Once a day, when you are at the desk, it asks for your German and homework due by tomorrow."),
        hour !== null &&
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", SettingsMessage.ChangedHour({ hour: null }))
            .children("Stop reminding me at my computer")
      )

    const chat = ({ address }: ChatLink) =>
      h.div.class("part").children(
        h.form
          .class("inline")
          .attr("novalidate", "")
          .on("submit", SettingsMessage.SubmittedLink())
          .children(
            h.label.class("field").children(
              h.span("Your Claude project"),
              h.input
                .attrs({
                  type: "url",
                  inputmode: "url",
                  autocomplete: "off",
                  maxlength: "300",
                  placeholder: "https://claude.ai/…"
                })
                .value(model.link)
                .on("input", ({ value }) => SettingsMessage.TypedLink({ value }))
            ),
            h.button
              .attr("type", "submit")
              .disabled(busy || !isClaude(model.link.trim()))
              .children("Save")
          ),
        h.p
          .class("soft")
          .children(
            address === null
              ? "Paste its link, and the chat icon at the top opens it. Now it opens the chat in this app."
              : "The chat icon at the top opens your project in Claude. Paste another link to change it."
          ),
        address !== null && h.p(h.a.attr("href", AppRoute.Chat.href()).children("Open the chat in this app")),
        address !== null &&
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", SettingsMessage.ClickedForgetLink())
            .children("Forget the link")
      )

    const phone = (connected: boolean) =>
      connected
        ? h.div
            .class("part")
            .children(
              h.p(h.strong("Android app"), h.br, "Connected"),
              android &&
                h.button
                  .attr("type", "button")
                  .on("click", SettingsMessage.ClickedPhoneSettings())
                  .children("Open phone settings"),
              h.p
                .class("soft")
                .children(
                  "Permissions, your Wi-Fi, bus stops, gym addresses, the widget and updates stay on the phone."
                ),
              h.button
                .attr("type", "button")
                .disabled(busy)
                .on("click", SettingsMessage.ClickedStopPhone())
                .children("Disconnect the phone")
            )
        : h.p(h.strong("Android app"), h.br, "No phone is connected. Open the Headrise app on it and choose Connect.")

    return h.main(
      h.header(h.h1("Settings")),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      h.section(
        h.h2("Goals"),
        Stepper(h, {
          label: "Gym sessions a week",
          value: gym.goal,
          min: 1,
          max: 7,
          change: (sessions) => SettingsMessage.ChangedSessions({ sessions })
        }),
        loaded(food, protein)
      ),
      programme !== null && training(programme),
      h.section(
        h.h2("Reminders"),
        row(
          "Reminders",
          "Notifications",
          state(nudges, ({ here }) => (here ? "On for this device" : "Off on this device"))
        ),
        loaded(german, ({ hour }) => computer(hour))
      ),
      h.section(
        h.h2(canBuzz ? "Sounds and vibration" : "Sounds"),
        FeelSwitches(h, { key: "feel", props: { initial: initialFeel, canBuzz } })
      ),
      h.section(
        h.h2("Connections"),
        row(
          "Connect",
          "Claude in your chats",
          state(claude, ({ connected }) => (connected ? "Connected" : "Not connected"))
        ),
        loaded(link, chat),
        loaded(screen, ({ connected }) => phone(connected))
      ),
      h.section(
        h.h2("Devices"),
        h.p
          .class("soft")
          .children("To use this on your phone or another computer, get a code here and type it in there."),
        model.code === null
          ? h.button
              .attr("type", "button")
              .disabled(h.isRunning(AddDevice))
              .on("click", SettingsMessage.ClickedAddDevice())
              .children("Get a code")
          : h.div
              .class("code")
              .attr("role", "status")
              .children(
                h.p("Open ", h.strong(address)),
                h.p.class("big").children(model.code),
                h.p.class("soft").children(`It works once, within ${MINUTES} minutes.`)
              ),
        h.button.attr("type", "button").on("click", SettingsMessage.ClickedSignOut()).children("Sign out here")
      )
    )
  }
})
