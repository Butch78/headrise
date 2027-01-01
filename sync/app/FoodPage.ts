import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { FOOD_LIMITS, Portion } from "../src/api.ts"
import type { Food, FoodAction } from "../src/api.ts"
import { Eat, LookAgain, NewId, ReadFood } from "./client.ts"
import { COFFEE, COMMON, HOME } from "./common.ts"
import { back, cheer, logged, oops, towards } from "./feel.ts"
import { ingredients, mealFor, MEALS, outlook, portionOf, shopping, SLOTS, Swaps, swapsOf, TARGET } from "./meals.ts"
import type { Meal, Slot } from "./meals.ts"
import { amount, byClaude, dayName, short, shown, Wheel } from "./parts.ts"
import { shopFood, SHOPS } from "./shops.ts"
import { SaveSwaps } from "./swaps.ts"

/** Grams of protein per kg you weigh. Studies of people who lift found little gain beyond it. */
const PER_KG = 1.6
const [LEAST, MOST] = FOOD_LIMITS.goal

/** A goal that fits a weight, in steps of five grams. */
export const goalFor = (kg: number) => Math.min(Math.max(Math.round((kg * PER_KG) / 5) * 5, LEAST), MOST)

const Field = Schema.Literals(["name", "protein", "kcal", "weight", "goal"])

export const FoodMessage = UiSchema.TaggedEnum({
  Typed: { field: Field, value: Schema.String },
  SubmittedFood: {},
  ChosePortion: { portion: Portion },
  GotId: { id: Schema.String, day: Schema.String, portion: Portion },
  ClickedRemove: { id: Schema.String },
  SubmittedGoal: {},
  ChoseGoal: { grams: Schema.Int },
  SubmittedWeight: {},
  LostPhoto: { photo: Schema.String },
  /** To the next meal, or null to skip it. */
  MovedMeal: { slot: Schema.Literals(SLOTS), by: Schema.NullOr(Schema.Int) },
  MovedDay: { ago: Schema.Int },
  Saved: { said: Schema.String },
  Failed: { behind: Schema.Boolean }
})

const save = (action: FoodAction, said: string) =>
  Eat.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => FoodMessage.Saved({ said }),
      onFailure: (error) => FoodMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

const EMPTY = { name: "", protein: "", kcal: "" }

/** What is typed as a portion, or null while something is missing or odd. */
const typedPortion = (model: {
  readonly name: string
  readonly protein: string
  readonly kcal: string
}): Portion | null => {
  const protein = amount(model.protein, 0, FOOD_LIMITS.protein)
  const kcal = model.kcal.trim() === "" ? null : amount(model.kcal, 0, FOOD_LIMITS.kcal)
  const name = model.name.trim()
  return name === "" || protein === null || (kcal === null && model.kcal.trim() !== "") ? null : { name, protein, kcal }
}

const about = ({ protein, kcal }: Portion) =>
  `${short(protein)} g protein${kcal === null ? "" : `, ${short(kcal)} kcal`}`

export const FoodPage = Html.component({
  name: "FoodPage",
  props: Schema.Struct({ now: Schema.Date, ago: Schema.Int, initialSwaps: Schema.NullOr(Swaps) }),
  model: Schema.Struct({
    /** How many days before today this shows. */
    ago: Schema.Int,
    name: Schema.String,
    protein: Schema.String,
    kcal: Schema.String,
    weight: Schema.String,
    goal: Schema.String,
    /** Photos that a shop did not send. */
    lost: Schema.Array(Schema.String),
    swaps: Swaps,
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: FoodMessage,
  queries: {
    food: {
      query: ReadFood,
      args: ({ props, model }) => ({ query: { day: dayName(props.now, model.ago) } }),
      // Yesterday's food under today's date would mislead.
      dropPrevious: true
    }
  }
}).make({
  init: ($) => ({
    ago: $.props.ago,
    ...EMPTY,
    weight: "",
    goal: "",
    lost: [],
    swaps: swapsOf($.props.initialSwaps, dayName($.props.now)),
    said: null,
    trouble: null
  }),
  update: ($, message) => {
    const day = dayName($.props.now, $.model.ago)
    const quiet = $.evolve({ said: null, trouble: null })
    const add = (portion: Portion) =>
      quiet.run(NewId.make().pipe(Command.map((id) => FoodMessage.GotId({ id, day, portion }))))
    const aim = (grams: number) => quiet.run(save({ _tag: "SetGoal", day, grams }, "Goal saved."))
    return FoodMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      SubmittedFood: () => {
        const portion = typedPortion($.model)
        return portion === null ? $.model : add(portion)
      },
      ChosePortion: ({ portion }) => add(portion),
      GotId: ({ id, day, portion }) => {
        const food = AsyncResult.getOrElse($.queries.food, () => null)
        const before = food?.eaten.reduce((sum, { protein }) => sum + protein, 0) ?? 0
        const sum = { before, after: before + portion.protein, goal: food?.goal ?? TARGET.protein }
        return $.run(save({ _tag: "Eat", id, day, portion }, `${portion.name} added.`)).run(
          cheer(towards(`+${short(portion.protein)} g protein`, sum, "Protein goal reached!"))
        )
      },
      ClickedRemove: ({ id }) => quiet.run(save({ _tag: "Remove", id }, "Removed.")).run(cheer(back)),
      SubmittedGoal: () => {
        const grams = amount($.model.goal, LEAST, MOST)
        return grams === null ? $.model : aim(Math.round(grams))
      },
      ChoseGoal: ({ grams }) => aim(grams),
      SubmittedWeight: () => {
        const kg = amount($.model.weight, ...FOOD_LIMITS.kg)
        return kg === null
          ? $.model
          : quiet.run(save({ _tag: "Weigh", day, kg }, "Weight saved.")).run(cheer(logged(`${short(kg)} kg`)))
      },
      LostPhoto: ({ photo }) => $.evolve({ lost: [...$.model.lost, photo] }),
      MovedMeal: ({ slot, by }) => {
        const { day, moved } = $.model.swaps
        const swaps = { day, moved: { ...moved, [slot]: by } }
        return $.evolve({ swaps }).run(SaveSwaps.make({ swaps }).pipe(Command.asNoop))
      },
      MovedDay: ({ ago }) => $.evolve({ ago: Math.max(ago, 0), said: null, trouble: null }),
      Saved: ({ said }) => {
        const typed = typedPortion($.model)
        // Only what was just saved is cleared, not what you typed in the meantime.
        const mine = typed !== null && said === `${typed.name} added.`
        return $.evolve({
          said,
          ...(mine ? EMPTY : {}),
          ...(said === "Weight saved." ? { weight: "" } : {}),
          ...(said === "Goal saved." ? { goal: "" } : {})
        })
      },
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." }).run(oops)
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(Eat) || h.isRunning(NewId)
    const { ago } = model
    const input = (field: typeof Field.Type, label: string, extra: { readonly inputmode: "text" | "decimal" }) =>
      h.label.class("field").children(
        h.span(label),
        h.input
          .attrs({ ...extra, autocomplete: "off" })
          .value(model[field])
          .on("input", ({ value }) => FoodMessage.Typed({ field, value }))
      )
    /** Decoration: the name is beside it. Without a photo from the shop there is no empty frame. */
    const picture = (photo: string) =>
      !model.lost.includes(photo) &&
      h.img
        .attrs({ src: photo, alt: "", loading: "lazy", referrerpolicy: "no-referrer" })
        .on("error", FoodMessage.LostPhoto({ photo }))
    const portions = (list: ReadonlyArray<Portion>) =>
      h.ul.class("portions").children(
        list.map((portion) => {
          const sold = shopFood(portion.name)
          const photo = sold?.photo ?? null
          return h.li.key(portion.name).children(
            h.button
              .attrs({ type: "button", "aria-label": `Add ${portion.name}` })
              .disabled(busy)
              .on("click", FoodMessage.ChosePortion({ portion }))
              .children(
                photo !== null && picture(photo),
                h.strong(portion.name),
                h.span(about(portion)),
                sold !== undefined && sold.price !== null && h.span(`about CHF ${sold.price.toFixed(2)}`)
              )
          )
        })
      )

    /** The meals of today, those that are left, and what the day comes to with them. */
    const planned = (eaten: Food["eaten"]) => {
      const { swaps } = model
      const names = new Set(eaten.map(({ name }) => name))
      const today = SLOTS.map((slot) => {
        const had = MEALS[slot].find(({ name }) => names.has(name))
        return { slot, meal: had ?? mealFor(slot, swaps), done: had !== undefined }
      })
      const rest = today.flatMap(({ meal, done }) => (meal === null || done ? [] : [meal]))
      const all = [...eaten, ...rest.map(portionOf)]
      const end = {
        kcal: all.reduce((sum, food) => sum + (food.kcal ?? 0), 0),
        protein: all.reduce((sum, food) => sum + food.protein, 0)
      }
      return { today, rest, end }
    }

    /** What to eat today, and what to buy for today and the two days after. */
    const plan = ({ today, rest }: ReturnType<typeof planned>) => {
      const { swaps } = model
      const next = [-1, -2].flatMap((ago) =>
        SLOTS.flatMap((slot) => mealFor(slot, swapsOf(null, dayName(h.props.now, ago))) ?? [])
      )
      const row = ({ slot, meal, done }: { readonly slot: Slot; readonly meal: Meal | null; readonly done: boolean }) =>
        h.li
          .key(slot)
          .class(done && "done")
          .children(
            h.span.class("soft").children(done ? `${slot}, eaten` : slot),
            meal === null ? h.strong("Skipped") : h.strong(meal.name),
            meal !== null && h.span(about(portionOf(meal))),
            meal !== null &&
              !done &&
              h.div
                .class("photos")
                .children(
                  ingredients(meal).flatMap(({ product }) => (product === null ? [] : [picture(product.photo)]))
                ),
            meal !== null &&
              !done &&
              h.p(
                `${ingredients(meal)
                  .map(({ text }) => text)
                  .join(", ")}.`
              ),
            meal !== null && !done && h.p.class("soft").children(meal.how),
            !done &&
              h.div.class("choose").children(
                meal !== null &&
                  h.button
                    .class("main")
                    .attrs({ type: "button", "aria-label": `I ate this: ${meal.name}` })
                    .disabled(busy)
                    .on("click", FoodMessage.ChosePortion({ portion: portionOf(meal) }))
                    .children("I ate this"),
                meal !== null &&
                  h.button
                    .attrs({ type: "button", "aria-label": `Another ${slot.toLowerCase()}` })
                    .on("click", FoodMessage.MovedMeal({ slot, by: (swaps.moved[slot] ?? 0) + 1 }))
                    .children("Swap"),
                meal !== null &&
                  h.button
                    .attrs({ type: "button", "aria-label": `Skip ${slot.toLowerCase()}` })
                    .on("click", FoodMessage.MovedMeal({ slot, by: null }))
                    .children("Skip"),
                meal === null &&
                  h.button
                    .attrs({ type: "button", "aria-label": `Plan ${slot.toLowerCase()} again` })
                    .on("click", FoodMessage.MovedMeal({ slot, by: 0 }))
                    .children("Plan it again")
              )
          )
      return [
        h.section(h.h2("Your meals today"), h.ul.class("meals").children(today.map(row))),
        h.details(
          h.summary("Shopping for three days"),
          h.p
            .class("soft")
            .children(
              "For what is left today, tomorrow and the day after. The photos show one that fits, with its price in late 2026. Others will do too. Check what you have at home first."
            ),
          model.lost.length > 0 &&
            h.p
              .class("soft")
              .children(
                `${model.lost.length} ${model.lost.length === 1 ? "photo" : "photos"} on this page did not load from the shops. The names open the shop's page.`
              ),
          h.ul
            .class("shopping")
            .children(
              shopping([...rest, ...next]).map(({ text, product }) =>
                h.li
                  .key(text)
                  .children(
                    product !== null && picture(product.photo),
                    h.div(
                      h.strong(text),
                      product !== null &&
                        h.a
                          .attrs({ href: product.page, target: "_blank", rel: "noreferrer" })
                          .children(`${product.name}, CHF ${product.price.toFixed(2)}`)
                    )
                  )
              )
            )
        )
      ]
    }

    const page = ({ eaten, goal, usual, weights }: Food) => {
      const protein = eaten.reduce((sum, food) => sum + food.protein, 0)
      const counted = eaten.filter((food) => food.kcal !== null)
      const kcal = counted.reduce((sum, food) => sum + (food.kcal ?? 0), 0)
      const newest = weights[0]
      const aim = goal ?? TARGET.protein
      const day = ago === 0 ? planned(eaten) : null
      const news = day === null ? null : outlook({ protein, goal: aim, end: day.end, left: day.rest.length })
      return [
        h.section(
          h.div.class("wheels").children(
            Wheel(h, {
              label: "Protein",
              value: protein,
              planned: day === null ? 0 : day.end.protein - protein,
              target: aim,
              unit: "g"
            }),
            Wheel(h, {
              label: "Calories",
              value: kcal,
              planned: day === null ? 0 : day.end.kcal - kcal,
              target: TARGET.kcal,
              unit: "kcal"
            })
          ),
          news !== null && h.p.class("outlook", news.good && "good").children(news.says),
          news === null && goal !== null && protein >= goal && h.p.class("soft").children("You reached your goal."),
          day !== null &&
            day.rest.length > 0 &&
            h.p.class("soft").children("Dark is what you ate, pale is what is still planned."),
          counted.length < eaten.length &&
            h.p.class("soft").children("The calories leave out the food that has none noted."),
          goal === null &&
            ago === 0 &&
            h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", FoodMessage.ChoseGoal({ grams: TARGET.protein }))
              .children(`Make ${TARGET.protein} g my protein goal, for points`),
          eaten.length > 0 &&
            h.ul.class("sessions eaten").children(
              eaten.map((food) =>
                h.li.key(food.id).children(
                  h.span(food.name, food.claude === true && byClaude(h)),
                  h.span(about(food)),
                  h.button
                    .attrs({ type: "button", "aria-label": `Remove ${food.name}` })
                    .disabled(busy)
                    .on("click", FoodMessage.ClickedRemove({ id: food.id }))
                    .children("×")
                )
              )
            )
        ),
        ...(day === null ? [] : plan(day)),
        h.section(
          h.h2(ago === 0 ? "Something else you ate" : "Add food"),
          usual.length > 0 && portions(usual),
          h.form
            .attr("novalidate", "")
            .on("submit", FoodMessage.SubmittedFood())
            .children(
              input("name", "What", { inputmode: "text" }),
              h.div
                .class("choices")
                .children(
                  input("protein", "Protein, g", { inputmode: "decimal" }),
                  input("kcal", "kcal, if you like", { inputmode: "decimal" })
                ),
              h.button
                .class("main")
                .attr("type", "submit")
                .disabled(busy || typedPortion(model) === null)
                .children("Add")
            )
        ),
        h.details
          .attr("open", "")
          .children(
            h.summary("Cooked at home"),
            h.p
              .class("soft")
              .children("Estimates. The steak is 147 g, the potatoes 300 g together, with 2 teaspoons of oil."),
            portions(HOME)
          ),
        h.details
          .attr("open", "")
          .children(
            h.summary("Coffee"),
            h.p
              .class("soft")
              .children(
                "The iced coffee is an estimate with a glass of whole milk and no sugar. Each teaspoon of sugar adds about 15 kcal."
              ),
            portions(COFFEE)
          ),
        ...Object.entries(SHOPS).map(([shop, foods]) =>
          h.details
            .key(shop)
            .attr("open", "")
            .children(
              h.summary(`From ${shop}`),
              h.p
                .class("soft")
                .children(
                  shop === "Aldi"
                    ? "The poke bowl is an estimate, so check its label. Prices are from late 2026."
                    : "One pack each, unless it says otherwise. Prices are from late 2026."
                ),
              portions(foods.map(({ portion }) => portion))
            )
        ),
        h.details
          .attr("open", usual.length < 4 ? "" : undefined)
          .children(
            h.summary("Common food"),
            h.p.class("soft").children("Usual amounts for one portion. The label on the pack knows better."),
            portions(COMMON)
          ),
        h.details.attr("open", goal === null ? "" : undefined).children(
          h.summary("Weight and protein goal"),
          h.form
            .class("inline")
            .attr("novalidate", "")
            .on("submit", FoodMessage.SubmittedWeight())
            .children(
              input("weight", "Your weight, kg", { inputmode: "decimal" }),
              h.button
                .attr("type", "submit")
                .disabled(busy || amount(model.weight, ...FOOD_LIMITS.kg) === null)
                .children("Save")
            ),
          weights.length > 0 &&
            h.ul
              .class("sessions")
              .children(
                weights.map(({ day, kg, claude }) =>
                  h.li.key(day).children(h.span(shown(day)), h.span(`${short(kg)} kg`, claude === true && byClaude(h)))
                )
              ),
          // A day that is over keeps the goal it had.
          ago === 0 &&
            h.form
              .class("inline")
              .attr("novalidate", "")
              .on("submit", FoodMessage.SubmittedGoal())
              .children(
                input("goal", goal === null ? "Protein a day, g" : `Protein a day, g (now ${goal})`, {
                  inputmode: "decimal"
                }),
                h.button
                  .attr("type", "submit")
                  .disabled(busy || amount(model.goal, LEAST, MOST) === null)
                  .children("Save")
              ),
          ago === 0 &&
            newest !== undefined &&
            goal !== goalFor(newest.kg) &&
            h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", FoodMessage.ChoseGoal({ grams: goalFor(newest.kg) }))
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
      ]
    }

    return h.main(
      h.header(
        h.h1(ago === 0 ? "Today" : ago === 1 ? "Yesterday" : shown(dayName(h.props.now, ago))),
        h.div.class("days").children(
          h.button
            .attr("type", "button")
            .on("click", FoodMessage.MovedDay({ ago: ago + 1 }))
            .children("Day before"),
          ago > 0 &&
            h.button
              .attr("type", "button")
              .on("click", FoodMessage.MovedDay({ ago: ago - 1 }))
              .children("Day after")
        )
      ),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.food, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => h.div.class("page").children(page(value))
      })
    )
  }
})
