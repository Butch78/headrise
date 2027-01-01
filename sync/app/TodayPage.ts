import { Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Gym, MorningStep as MorningSteps } from "../src/api.ts"
import type { MorningStep, WaterAction } from "../src/api.ts"
import {
  Drink,
  Learn,
  LookAgain,
  NewId,
  NoteSleep,
  ReadFood,
  ReadGerman,
  ReadHealth,
  ReadPeople,
  ReadReading,
  ReadSleep,
  ReadWater,
  MarkMorning,
  ReadMorning
} from "./client.ts"
import { back, cheer, logged, oops, towards } from "./feel.ts"
import { Leave } from "./leave.ts"
import { TARGET } from "./meals.ts"
import { GLASS, isOpen, NIGHT, NIGHT_FROM, nightTime, STEPS, timeOf } from "./morning.ts"
import type { Step } from "./morning.ts"
import { byClaude, dayName, daysThisWeek, short, shown, Wheel } from "./parts.ts"
import { birthdays, dueNow } from "./people.ts"
import { credit, Pictures } from "./pictures.ts"
import { AppRoute } from "./routes.ts"
import { AIM, behind, drunk, hours, litres, noted, SLEEP, thisPastWeek } from "./today.ts"
import type { Day } from "./today.ts"

/** The Android app answers with a notification: which stop to walk to, and when. It alone knows where you live. */
export const SHOW_BUS = "intent://bus#Intent;scheme=headrise;package=cards.fruit.headrise;end"

/** The last step of a list, and what it says then. */
const LAST: Partial<Record<MorningStep, string>> = { ready: "Ready to go!", phone: "Good night!" }

/** A glass, a can, a small bottle and a large one, in ml. */
const SIZES = [250, 330, 500, 750] as const

/** Hours slept, to note with one tap. */
const NIGHTS = [4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const
/** Easy on purpose: it must not cost the heavy lifts anything. */
export const MORNING = [
  ["Curl-up", "One knee bent, hands under your lower back. Lift only your head and shoulders, a little."],
  ["Side plank", "On your knees if that is steadier."],
  ["Bird dog", "Opposite arm and leg long, hips level."],
  ["Push-ups", "10, well before it gets hard. None on a day with bench press."],
  ["Squats", "10, slow and easy."]
] as const

export const TodayMessage = UiSchema.TaggedEnum({
  ClickedDrink: { ml: Schema.Int },
  GotId: { id: Schema.String, day: Schema.String, ml: Schema.Int },
  ClickedRemove: { id: Schema.String, ml: Schema.Int },
  ChoseSleep: { minutes: Schema.Int },
  ClickedChangeSleep: {},
  /** Null is the exercises. */
  MarkedMorning: { step: Schema.NullOr(MorningSteps), done: Schema.Boolean },
  ClickedBus: {},
  MarkedGerman: { done: Schema.Boolean },
  Saved: { said: Schema.NullOr(Schema.String) },
  Failed: { behind: Schema.Boolean },
  Ticked: {}
})

const save = (action: WaterAction, said: string) =>
  Drink.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => TodayMessage.Saved({ said }),
      onFailure: (error) => TodayMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

const praise = (step: MorningStep | null) => {
  const words = step === null ? undefined : LAST[step]
  return words === undefined ? logged() : { kind: "goal" as const, words }
}

const hourOf = (time: Date) => time.getHours() + time.getMinutes() / 60

export const TodayPage = Html.component({
  name: "TodayPage",
  props: Schema.Struct({
    now: Schema.Date,
    gym: Gym,
    /** Whether this is an Android phone, where the app can show the bus. */ android: Schema.Boolean,
    /** For the tests. */ hour: Schema.optionalKey(Schema.Finite)
  }),
  model: Schema.Struct({
    hour: Schema.Finite,
    /** Shows the hours to choose from again. */
    changing: Schema.Boolean,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: TodayMessage,
  queries: {
    food: { query: ReadFood, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    water: { query: ReadWater, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    sleep: { query: ReadSleep, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    morning: { query: ReadMorning, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    health: { query: ReadHealth, args: () => ({}) },
    german: { query: ReadGerman, args: ({ props }) => ({ query: { day: dayName(props.now) } }) },
    lastNight: { query: ReadReading, args: ({ props }) => ({ query: { day: dayName(props.now, 1) } }) },
    people: { query: ReadPeople, args: () => ({}) }
  }
}).make({
  init: ($) => ({ hour: $.props.hour ?? hourOf(new Date()), changing: false, said: null, trouble: null }),
  subscriptions: () => [Subscription.make("clock", Stream.tick("1 minute").pipe(Stream.as(TodayMessage.Ticked())))],
  update: ($, message) => {
    const day = dayName($.props.now)
    const quiet = $.evolve({ said: null, trouble: null })
    return TodayMessage.match(message, {
      ClickedDrink: ({ ml }) => quiet.run(NewId.make().pipe(Command.map((id) => TodayMessage.GotId({ id, day, ml })))),
      GotId: ({ id, day, ml }) => {
        const water = AsyncResult.getOrElse($.queries.water, () => ({ drinks: [], food: [], watch: null }))
        const sum = {
          before: drunk(water),
          after: drunk({ ...water, drinks: [...water.drinks, { id, ml }] }),
          goal: AIM.water
        }
        return $.run(save({ _tag: "Drink", id, day, ml }, `${ml} ml added.`)).run(
          cheer(towards(`+${ml} ml`, sum, "Water goal reached!"))
        )
      },
      ClickedRemove: ({ id, ml }) => quiet.run(save({ _tag: "Remove", id }, `${ml} ml taken back.`)).run(cheer(back)),
      ChoseSleep: ({ minutes }) =>
        $.evolve({ said: null, trouble: null, changing: false })
          .run(
            NoteSleep.make({ payload: { day, minutes } }).pipe(
              Command.match({
                onSuccess: () => TodayMessage.Saved({ said: `${hours(minutes)} of sleep noted.` }),
                onFailure: (error) => TodayMessage.Failed({ behind: error._tag === "Unauthorized" })
              })
            )
          )
          .run(
            cheer(
              towards(hours(minutes), { before: 0, after: minutes, goal: SLEEP[0] }, `${hours(minutes)}, well slept!`)
            )
          ),
      ClickedChangeSleep: () => $.evolve({ changing: !$.model.changing }),
      MarkedMorning: ({ step, done }) =>
        quiet
          .run(
            MarkMorning.make({ payload: { day, done, ...(step === null ? {} : { step }) } }).pipe(
              Command.match({
                onSuccess: () => TodayMessage.Saved({ said: done ? null : "Taken back." }),
                onFailure: (error) => TodayMessage.Failed({ behind: error._tag === "Unauthorized" })
              })
            )
          )
          .run(cheer(done ? praise(step) : back)),
      ClickedBus: () => $.run(Leave.make({ to: SHOW_BUS }).pipe(Command.asNoop)),
      MarkedGerman: ({ done }) =>
        quiet
          .run(
            Learn.make({ payload: { _tag: "MarkDay", day, done } }).pipe(
              Command.match({
                onSuccess: () => TodayMessage.Saved({ said: done ? null : "Taken back." }),
                onFailure: (error) => TodayMessage.Failed({ behind: error._tag === "Unauthorized" })
              })
            )
          )
          .run(cheer(done ? logged("German done!") : back)),
      Saved: ({ said }) => $.evolve({ said }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      },
      Ticked: () => $.evolve({ hour: $.props.hour ?? hourOf(new Date()) })
    })
  },
  view: (h, model) => {
    const { now, gym, android } = h.props
    const busy = h.isRunning(Drink) || h.isRunning(NewId)
    const today = dayName(now)
    const { food, water, morning, sleep, health, german, lastNight, people } = h.queries
    const all = [food, water, morning, sleep, health, german, lastNight, people]
    const known = <A, E>(result: AsyncResult.AsyncResult<A, E>): A | null =>
      AsyncResult.match(result, {
        onInitial: () => null,
        onFailure: () => null,
        onSuccess: ({ value }) => value as A | null
      })

    const page = () => {
      const [eaten, drinks, days, learning, night] = [
        known(food),
        known(water),
        known(health),
        known(german),
        known(lastNight)
      ]
      const everyone = known(people)
      const slept = known(sleep)
      const routine = known(morning)
      const watch = days?.find(({ day }) => day === today)
      const week = daysThisWeek(gym.sessions, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1))
      const went = gym.sessions.some(({ at }) => dayName(new Date(at)) === today)
      const protein =
        eaten === null
          ? null
          : { value: eaten.eaten.reduce((sum, { protein }) => sum + protein, 0), goal: eaten.goal ?? TARGET.protein }
      const kcal = eaten === null ? null : eaten.eaten.reduce((sum, { kcal }) => sum + (kcal ?? 0), 0)
      const weight = eaten?.weights[0]
      const open = learning?.homework.filter(({ done }) => !done) ?? []
      const [next] = open
      const newest = drinks?.drinks.at(-1)
      const pages = night?.noted.reduce((sum, { pages }) => sum + pages, 0) ?? 0
      const day: Day = {
        hour: model.hour,
        protein,
        kcal,
        water: drinks === null ? null : drunk(drinks),
        slept: slept?.minutes ?? null,
        // Without any day from a watch there is none to speak of.
        steps:
          days === null || days.length === 0
            ? null
            : { value: watch?.steps ?? 0, synced: typeof watch?.steps === "number" },
        german:
          learning === null
            ? null
            : {
                done: learning.done,
                hour: learning.hour,
                due: open.filter(({ due }) => due <= today).map(({ what }) => what)
              },
        read: night === null || (night.current === null && night.noted.length === 0) ? null : night.noted.length > 0,
        gym: { week, goal: gym.goal, left: 7 - ((now.getDay() + 6) % 7) - (went ? 1 : 0) },
        weighed: eaten === null ? null : thisPastWeek(weight?.day, today),
        people:
          everyone === null
            ? null
            : {
                birthdays: birthdays(everyone, today, 0)
                  .filter(({ person }) => person.last !== today)
                  .map(({ person }) => person.name),
                due: dueNow(everyone, today).map(({ name }) => name)
              }
      }
      const ready = routine?.steps.includes("ready") === true
      // In the morning it comes first, and stays there once you are ready. Later it is folded further down.
      const first = routine !== null && isOpen(model.hour)
      const list = behind(day)
      const ticked = (step: MorningStep) => routine?.steps.includes(step) === true
      const did: Record<Step, boolean> = {
        water: (day.water ?? 0) > 0,
        exercises: routine?.done === true,
        shower: ticked("shower"),
        breakfast: ticked("breakfast"),
        german: learning?.done === true,
        ready
      }
      const tap = (step: Exclude<Step, "water">) => {
        const done = !did[step]
        return step === "german"
          ? TodayMessage.MarkedGerman({ done })
          : TodayMessage.MarkedMorning({ step: step === "exercises" ? null : step, done })
      }
      const wordsOf = (time: string, what: string, how: string | null, done: boolean) => [
        h.span.class("time").children(time),
        h.span.class("what").children(h.strong(what), how !== null && !done && h.span(how)),
        h.span
          .class("tick")
          .attr("aria-hidden", "true")
          .children(done ? "✓" : "")
      ]
      const row = ({ step, after, what, how }: (typeof STEPS)[number]) => {
        const words = wordsOf(timeOf(after), what, how, did[step])
        const button = h.button.attr("type", "button")
        // Water is taken back where it is noted.
        if (step === "water") {
          return did.water
            ? h.div.class("step done").children(...words, h.span.class("hidden").children("Done"))
            : button
                .class("step")
                .disabled(busy)
                .on("click", TodayMessage.ClickedDrink({ ml: GLASS }))
                .children(...words)
        }
        return button
          .class(did[step] ? "step done" : "step")
          .attr("aria-pressed", did[step] ? "true" : "false")
          .disabled(step === "german" ? h.isRunning(Learn) : h.isRunning(MarkMorning))
          .on("click", tap(step))
          .children(...words)
      }
      const count = `${STEPS.filter(({ step }) => did[step]).length} of ${STEPS.length}`
      const steps = [
        h.ul.class("steps").children(STEPS.map((one) => h.li.key(one.step).children(row(one)))),
        h.p.class("soft").children(`For getting up at ${timeOf(0)}. On a later day, just keep the order.`),
        h.details(
          h.summary("Show the exercises"),
          h.ul
            .class("moves")
            .children(
              MORNING.map(([name, much]) => h.li.key(name).children(Pictures(h, name), h.strong(name), h.span(much)))
            ),
          h.p
            .class("soft")
            .children(
              "For the first three, hold for about 10 seconds: 3 times on each side, a short rest, then 2, then 1. Then one round of the rest. Only the first three count too."
            ),
          credit(h)
        )
      ]
      const morningList =
        routine !== null &&
        h.section
          .key("morning")
          .children(
            first && !ready
              ? [h.h2(`Your morning, ${count}`), ...steps]
              : [h.details.key("folded").children(h.summary(`Your morning, ${count}`), ...steps)]
          )
      const asleep = ticked("phone")
      const nightCount = `Your night, ${NIGHT.filter(({ step }) => ticked(step)).length} of ${NIGHT.length}`
      const nightSteps = [
        h.ul.class("steps").children(
          NIGHT.map(({ step, before, what, how }) =>
            h.li.key(step).children(
              h.button
                .attrs({ type: "button", "aria-pressed": ticked(step) ? "true" : "false" })
                .class(ticked(step) ? "step done" : "step")
                .disabled(h.isRunning(MarkMorning))
                .on("click", TodayMessage.MarkedMorning({ step, done: !ticked(step) }))
                .children(...wordsOf(nightTime(before), what, how, ticked(step)))
            )
          )
        ),
        h.p.class("soft").children(`Lights out at ${nightTime(0)}, for 8 hours until ${timeOf(0)}.`)
      ]
      const nightList =
        routine !== null &&
        model.hour >= NIGHT_FROM &&
        h.section
          .key("night")
          .children(
            asleep
              ? [h.details.key("folded").children(h.summary(nightCount), ...nightSteps)]
              : [h.h2(nightCount), ...nightSteps]
          )
      const wheel = (label: string, value: number, target: number, unit: string) =>
        Wheel(h, { label, value, planned: 0, target, unit })
      const fact = (page: Exclude<AppRoute["_tag"], "NotFound">, label: string, value: string, about: string | null) =>
        h.li
          .key(label)
          .children(
            h.a
              .attr("href", AppRoute[page].href())
              .children(h.span(label), h.strong(value), about !== null && h.span.class("soft").children(about))
          )

      return h.div.class("page").children(
        all.some(({ _tag }) => _tag === "Failure") &&
          h.p
            .class("trouble")
            .attr("role", "alert")
            .children("Some of this could not be loaded. Check your connection and load the page again."),
        first &&
          ready &&
          android &&
          h.button
            .key("bus")
            .class("main")
            .attr("type", "button")
            .on("click", TodayMessage.ClickedBus())
            .children("Show my bus"),
        first && morningList,
        nightList,
        h.section(
          h.h2(list.length === 0 ? "Nothing is behind" : "Behind right now"),
          list.length === 0
            ? h.p.class("outlook good").children("You are on pace for this time of day.")
            : h.ul.class("behind").children(
                list.map(({ what, says, page }) => {
                  const words = [h.strong(what), h.span(says)]
                  return h.li
                    .key(what)
                    .children(
                      h.a
                        .attr("href", page === null ? `#${what.toLowerCase()}` : AppRoute[page].href())
                        .children(...words)
                    )
                })
              )
        ),
        slept !== null &&
          h.section.attr("id", "sleep").children(
            h.h2(slept.minutes === null ? "How long did you sleep?" : "Last night's sleep"),
            slept.minutes !== null &&
              h.p
                .class("total")
                .children(
                  h.strong(hours(slept.minutes)),
                  ` of ${SLEEP[0] / 60} to ${SLEEP[1] / 60} h`,
                  slept.claude === true && byClaude(h)
                ),
            slept.week !== null &&
              slept.week.nights > 1 &&
              h.p
                .class("soft")
                .children(
                  `${hours(slept.week.average)} on average, over the ${slept.week.nights} nights noted this past week.`
                ),
            (slept.minutes === null || model.changing) &&
              h.div.class("sizes").children(
                NIGHTS.map((night) =>
                  h.button
                    .key(String(night))
                    .attrs({
                      type: "button",
                      "aria-label": `${night} hours of sleep`,
                      "aria-pressed": slept.minutes === night * 60 ? "true" : "false"
                    })
                    .disabled(h.isRunning(NoteSleep))
                    .on("click", TodayMessage.ChoseSleep({ minutes: night * 60 }))
                    .children(h.strong(String(night)), h.span("h"))
                )
              ),
            slept.minutes !== null &&
              h.button
                .attr("type", "button")
                .on("click", TodayMessage.ClickedChangeSleep())
                .children(model.changing ? "Keep it" : "Change it")
          ),
        !first && morningList,
        drinks !== null &&
          h.section.attr("id", "water").children(
            h.h2("Add water"),
            h.div.class("sizes").children(
              SIZES.map((ml) =>
                h.button
                  .key(String(ml))
                  .attrs({ type: "button", "aria-label": `Add ${ml} ml` })
                  .disabled(busy)
                  .on("click", TodayMessage.ClickedDrink({ ml }))
                  .children(h.strong(String(ml)), h.span("ml"))
              )
            ),
            drinks.food.length > 0 &&
              h.p
                .class("soft")
                .children(
                  `Already counted from your food: ${drinks.food
                    .map(({ name, ml }) => (name.includes(`${ml} ml`) ? name : `${name}, ${ml} ml`))
                    .join("; ")}. Do not add these here again.`
                ),
            drinks.watch !== null &&
              drinks.watch > 0 &&
              h.p
                .class("soft")
                .children(
                  `Your watch says ${litres(drinks.watch)}, and here you noted ${litres(noted(drinks))}. The larger one counts, so no drink counts twice.`
                ),
            newest !== undefined &&
              h.button
                .attr("type", "button")
                .disabled(busy)
                .on("click", TodayMessage.ClickedRemove(newest))
                .children(`Take back the last ${newest.ml} ml`)
          ),
        h.section(
          h.h2("Today so far"),
          h.div
            .class("wheels")
            .children(
              protein !== null && wheel("Protein", protein.value, protein.goal, "g"),
              kcal !== null && wheel("Calories", kcal, TARGET.kcal, "kcal"),
              day.water !== null && wheel("Water", day.water, AIM.water, "ml"),
              day.steps !== null && wheel("Steps", day.steps.value, AIM.steps, "steps")
            ),
          day.steps?.synced === false &&
            h.p
              .class("soft")
              .children(
                "No steps from your watch yet today. They arrive about once an hour, from your phone or while your computer is on."
              )
        ),
        h.section(
          h.h2("Habits"),
          h.ul
            .class("facts")
            .children(
              fact("Gym", "Gym this week", `${week} of ${gym.goal}`, went ? "you went today" : null),
              learning !== null &&
                fact(
                  "German",
                  "German",
                  learning.done ? "Done" : "Not yet",
                  next === undefined
                    ? null
                    : `${open.length} homework open, next ${next.due === today ? "today" : shown(next.due)}`
                ),
              night !== null &&
                fact(
                  "Reading",
                  "Read last night",
                  night.noted.length > 0 ? `${pages} ${pages === 1 ? "page" : "pages"}` : "Not noted",
                  night.current?.title ?? null
                ),
              eaten !== null &&
                fact(
                  "Health",
                  "Weight",
                  weight === undefined ? "None yet" : `${short(weight.kg)} kg`,
                  weight === undefined ? null : weight.day === today ? "this morning" : shown(weight.day)
                )
            )
        )
      )
    }

    return h.main(
      h.header(h.h1("Today"), h.p.class("soft").children(shown(today))),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      all.some(({ _tag }) => _tag === "Initial") ? h.p.class("soft").children("Loading…") : page()
    )
  }
})
