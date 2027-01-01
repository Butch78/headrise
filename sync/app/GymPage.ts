import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Gym, MINUTES, Raise } from "../src/api.ts"
import type { Action } from "../src/api.ts"
import { LIFT_NAMES, LIFTS, Maxes } from "../src/nsuns.ts"
import { Act, AddDevice, LookAgain, SignOut } from "./client.ts"
import { Draft } from "./draft.ts"
import { back, cheer, oops } from "./feel.ts"
import { dayName, daysThisWeek, shown, Stepper, withoutEchoes, WORKOUT_NAMES } from "./parts.ts"
import { AppRoute } from "./routes.ts"
import { Weights, WeightsEvents } from "./Weights.ts"
import { Workout, WorkoutEvents } from "./Workout.ts"

export const GymMessage = UiSchema.TaggedEnum({
  FinishedWorkout: { reps: Schema.Int },
  WentToTheGym: {},
  ClickedTakeBack: { at: Schema.Int },
  ClickedUndo: { last: Schema.Int },
  ChoseWeights: { maxes: Maxes, days: Schema.Int },
  ChoseCut: { cut: Schema.Boolean },
  ChangedGoal: { sessions: Schema.Int },
  ClickedAddDevice: {},
  ClickedSignOut: {},
  SucceededSession: { raise: Raise },
  SucceededChange: { said: Schema.String },
  SucceededAddDevice: { code: Schema.String },
  SucceededSignOut: {},
  Failed: { reason: Schema.String, behind: Schema.Boolean }
})

const failed = (error: { readonly _tag: string }) => {
  switch (error._tag) {
    case "Conflict": {
      return GymMessage.Failed({
        reason: "Something was already saved, here or on another device. This is how it looks now.",
        behind: true
      })
    }
    case "Unauthorized": {
      return GymMessage.Failed({ reason: "You are signed out.", behind: true })
    }
    default: {
      return GymMessage.Failed({ reason: "That was not saved. Check your connection and try again.", behind: false })
    }
  }
}

const change = (action: Action, said: string) =>
  Act.make({ payload: action }).pipe(
    Command.match({ onSuccess: () => GymMessage.SucceededChange({ said }), onFailure: failed })
  )

const note = (action: Action) =>
  Act.make({ payload: action }).pipe(
    Command.match({ onSuccess: (raise) => GymMessage.SucceededSession({ raise }), onFailure: failed })
  )

/** A careful beginning, for someone who has never tried. */
const FIRST: Maxes = { bench: 60, squat: 80, deadlift: 100, press: 40 }

const day = (at: number) =>
  new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })

const FROM = {
  plan: "Your own session",
  own: "Your own session",
  calendar: "From your calendar",
  watch: "From your watch"
}

export const GymPage = Html.component({
  name: "GymPage",
  /** `ago` is how many days before today this is about. */
  props: Schema.Struct({
    now: Schema.Date,
    ago: Schema.Int,
    gym: Gym,
    address: Schema.String,
    initialDraft: Schema.NullOr(Draft)
  }),
  model: Schema.Struct({
    said: Schema.NullOr(Schema.String),
    /** Offers to take back the session that was just saved. */
    fresh: Schema.Boolean,
    trouble: Schema.NullOr(Schema.String),
    code: Schema.NullOr(Schema.String)
  }),
  message: GymMessage
}).make({
  init: () => ({ said: null, fresh: false, trouble: null, code: null }),
  update: ($, message) => {
    const { gym } = $.props
    const quiet = $.evolve({ said: null, fresh: false, trouble: null })
    return GymMessage.match(message, {
      FinishedWorkout: ({ reps }) =>
        gym.programme === null
          ? $.model
          : quiet.run(note({ _tag: "Done", workout: gym.programme.next.workout, reps, last: gym.last })),
      WentToTheGym: () => {
        const { now, ago } = $.props
        if (ago === 0) {
          return quiet.run(note({ _tag: "Own", last: gym.last }))
        }
        // Around noon is safely on that day. Not always the same moment, since one that was taken back stays so.
        const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 12).getTime()
        return quiet
          .run(change({ _tag: "OwnBefore", at: noon + (Date.now() % 3_600_000) }, "Saved."))
          .run(cheer({ kind: "goal", words: "Session noted!" }))
      },
      ClickedTakeBack: ({ at }) => quiet.run(change({ _tag: "TakeBack", at }, "Taken back.")).run(cheer(back)),
      ClickedUndo: ({ last }) => quiet.run(change({ _tag: "Undo", last }, "Taken back.")).run(cheer(back)),
      ChoseWeights: ({ maxes, days }) =>
        quiet.run(
          gym.programme === null
            ? change({ _tag: "Start", days, once: maxes }, "nSuns has begun.")
            : change({ _tag: "SetMaxes", maxes }, "Weights saved.")
        ),
      ChoseCut: ({ cut }) =>
        quiet.run(
          change({ _tag: "SetCut", cut }, cut ? "This is the lighter version now." : "Back to the full version.")
        ),
      ChangedGoal: ({ sessions }) => quiet.run(change({ _tag: "SetGoal", sessions }, "Goal saved.")),
      ClickedAddDevice: () =>
        quiet.run(
          AddDevice.make({}).pipe(
            Command.match({
              onSuccess: ({ code }) => GymMessage.SucceededAddDevice({ code }),
              onFailure: failed
            })
          )
        ),
      ClickedSignOut: () =>
        quiet.run(
          SignOut.make({}).pipe(Command.match({ onSuccess: () => GymMessage.SucceededSignOut(), onFailure: failed }))
        ),
      SucceededSession: ({ raise }) =>
        $.evolve({
          said: raise === null ? "Saved." : `Saved. ${LIFT_NAMES[raise.lift]} goes up ${raise.kg} kg.`,
          fresh: true
        }).run(
          cheer({
            kind: "goal",
            // The list may or may not have this session yet, and both count it once.
            words:
              daysThisWeek(
                [...gym.sessions, { at: Date.now(), source: "own", workout: null, reps: null }],
                new Date()
              ) === gym.goal
                ? "Week goal reached!"
                : "Session done!"
          })
        ),
      SucceededChange: ({ said }) => $.evolve({ said, fresh: false }),
      SucceededAddDevice: ({ code }) => $.evolve({ code }),
      SucceededSignOut: () => $.model,
      Failed: ({ reason, behind }) => {
        const told = $.evolve({ trouble: reason, said: null }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const { gym, address, initialDraft } = h.props
    const { programme, last } = gym
    const busy = h.isRunning(Act)
    const week = daysThisWeek(gym.sessions, new Date())
    if (h.props.ago > 0) {
      const that = dayName(h.props.now, h.props.ago)
      const sessions = gym.sessions.filter(({ at }) => dayName(new Date(at)) === that)
      return h.main(
        h.header(h.h1(`Gym, ${shown(that)}`)),
        h.div
          .class("news")
          .attr("role", "status")
          .children(model.said !== null && h.p(model.said)),
        model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
        h.section(
          sessions.length === 0 &&
            h.button
              .class("main")
              .attr("type", "button")
              .disabled(busy)
              .on("click", GymMessage.WentToTheGym())
              .children("I went to the gym that day"),
          sessions.length > 0 &&
            h.ul.class("sessions noted").children(
              sessions.map((s) =>
                h.li.key(`${s.at}-${s.source}`).children(
                  h.span(s.workout === null ? FROM[s.source] : WORKOUT_NAMES[s.workout]),
                  s.source === "own" &&
                    h.button
                      .attrs({ type: "button", "aria-label": "Take it back" })
                      .disabled(busy)
                      .on("click", GymMessage.ClickedTakeBack({ at: s.at }))
                      .children("×")
                )
              )
            ),
          h.a.attr("href", AppRoute.Gym.href()).children("Go to your next session")
        )
      )
    }
    return h.main(
      h.header(
        h.h1(
          programme === null
            ? "At the gym"
            : `Next: ${(programme.next.cut ? programme.next.exercises[0]?.name : undefined) ?? WORKOUT_NAMES[programme.next.workout]}`
        ),
        h.p.class("soft").children(`${week} of ${gym.goal} sessions this week`)
      ),
      h.div
        .class("news")
        .attr("role", "status")
        .children(
          model.said !== null && h.p(model.said),
          model.said !== null &&
            model.fresh &&
            last !== null &&
            h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", GymMessage.ClickedUndo({ last }))
              .children("Undo")
        ),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      programme === null
        ? h.section(
            h.button
              .class("main")
              .attr("type", "button")
              .disabled(busy)
              .on("click", GymMessage.WentToTheGym())
              .children("I went to the gym"),
            h.h2("Set up nSuns"),
            h.p
              .class("soft")
              .children(
                "What could you lift once today, with good form? If you are not sure, go lower: the weights climb by themselves. It is a lot of work for someone new to lifting."
              ),
            Weights(h, {
              key: "begin",
              props: { initial: FIRST, beginning: true, busy },
              onEmit: WeightsEvents.match({ Chosen: (chosen) => GymMessage.ChoseWeights(chosen) })
            })
          )
        : Workout(h, {
            key: `${programme.next.workout}:${last}`,
            props: { plan: programme.next, session: `${programme.next.workout}:${last}`, busy, initialDraft },
            onEmit: WorkoutEvents.match({
              Finished: ({ reps }) => GymMessage.FinishedWorkout({ reps }),
              DidSomethingElse: () => GymMessage.WentToTheGym()
            })
          }),
      gym.sessions.length > 0 &&
        h.section(
          h.h2("Last sessions"),
          h.ul.class("sessions").children(
            withoutEchoes(gym.sessions)
              .slice(0, 8)
              .map((s) =>
                h.li
                  .key(`${s.at}-${s.source}`)
                  .children(
                    h.span(day(s.at)),
                    h.span(
                      s.workout === null
                        ? FROM[s.source]
                        : WORKOUT_NAMES[s.workout] +
                            (s.workout === "volume" || s.reps === null || s.reps === 0
                              ? ""
                              : `, ${s.reps} in the top set`)
                    )
                  )
              )
          ),
          last !== null &&
            !model.fresh &&
            h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", GymMessage.ClickedUndo({ last }))
              .children(`Take back the one from ${day(last)}`)
        ),
      gym.visits.length > 0 &&
        h.section(
          h.h2("At the gym"),
          h.p.class("soft").children("Your phone noticed when you came and went."),
          h.ul
            .class("sessions")
            .children(
              gym.visits.map(({ arrived, left }) =>
                h.li.key(`${arrived}`).children(h.span(day(arrived)), h.span(`${clock(arrived)} to ${clock(left)}`))
              )
            )
        ),
      h.details(
        h.summary("Weights and goal"),
        Stepper(h, {
          label: "Sessions a week",
          value: gym.goal,
          min: 1,
          max: 7,
          change: (sessions) => GymMessage.ChangedGoal({ sessions })
        }),
        programme !== null &&
          h.p
            .class("soft")
            .children(
              programme.next.cut
                ? "You are on the version for a cut: fewer heavy sets, and more for shoulders, back and arms."
                : "Eating less for a while? The version for a cut has fewer heavy sets, and more for shoulders, back and arms. Your weights stay."
            ),
        programme !== null &&
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", GymMessage.ChoseCut({ cut: !programme.next.cut }))
            .children(programme.next.cut ? "Go back to full nSuns" : "Use the version for a cut"),
        programme !== null &&
          h.p
            .class("soft")
            .children(
              programme.next.cut
                ? "These are your training maxes, about 90% of what you can lift once. In this version only the bench goes up by itself. If a lift stalls, take a tenth off."
                : "These are your training maxes, about 90% of what you can lift once. They go up by themselves after a good set. If a lift stalls, take a tenth off."
            ),
        programme !== null &&
          Weights(h, {
            key: LIFTS.map((lift) => programme.maxes[lift]).join(" "),
            props: { initial: programme.maxes, beginning: false, busy },
            onEmit: WeightsEvents.match({ Chosen: (chosen) => GymMessage.ChoseWeights(chosen) })
          })
      ),
      h.details(
        h.summary("Devices"),
        h.p
          .class("soft")
          .children("To use this on your phone or another computer, get a code here and type it in there."),
        model.code === null
          ? h.button
              .attr("type", "button")
              .disabled(h.isRunning(AddDevice))
              .on("click", GymMessage.ClickedAddDevice())
              .children("Get a code")
          : h.div
              .class("code")
              .attr("role", "status")
              .children(
                h.p("Open ", h.strong(address)),
                h.p.class("big").children(model.code),
                h.p.class("soft").children(`It works once, within ${MINUTES} minutes.`)
              ),
        h.button.attr("type", "button").on("click", GymMessage.ClickedSignOut()).children("Sign out here")
      )
    )
  }
})
