import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { GoalId, MONEY_LIMITS } from "../src/api.ts"
import type { MoneyGoal } from "../src/api.ts"
import { LookAgain, ManageMoney, ReadMoney } from "./client.ts"
import { amount } from "./parts.ts"

const NAMES: Record<GoalId, string> = { tax: "Tax", buffer: "Safety buffer", pillar: "Pillar 3a" }

/** 5'944 */
export const francs = (n: number) => `CHF ${String(n).replaceAll(/\B(?=(\d{3})+$)/gu, "’")}`

/** Whole francs. Nothing typed is null, and undefined is wrong. */
const typedFrancs = (typed: string) => {
  const text = typed.replaceAll(/['’\s]/gu, "")
  if (text === "") {
    return null
  }
  const n = amount(text, 0, MONEY_LIMITS.amount)
  return n !== null && Number.isInteger(n) ? n : undefined
}

const Typed = Schema.Struct({ id: GoalId, saved: Schema.String, target: Schema.String })
type Typed = typeof Typed.Type

/** All three, as you would type them. */
const typedOf = (goals: ReadonlyArray<MoneyGoal>): ReadonlyArray<Typed> =>
  GoalId.literals.map((id) => {
    const goal = goals.find((known) => known.id === id)
    return { id, saved: String(goal?.saved ?? ""), target: String(goal?.target ?? "") }
  })

/** Null if something typed is no amount. */
export const goalsOf = (typed: ReadonlyArray<Typed>): ReadonlyArray<MoneyGoal> | null => {
  const goals = typed.flatMap(({ id, saved, target }) => {
    const [now, goal] = [typedFrancs(saved), typedFrancs(target)]
    return now === undefined || goal === undefined ? [] : [{ id, saved: now ?? 0, target: goal === 0 ? null : goal }]
  })
  return goals.length === typed.length ? goals : null
}

export const MoneyMessage = UiSchema.TaggedEnum({
  ClickedUpdate: { typed: Schema.Array(Typed) },
  ClickedCancel: {},
  TypedAmount: { id: GoalId, field: Schema.Literals(["saved", "target"]), value: Schema.String },
  Submitted: {},
  Saved: {},
  Failed: { behind: Schema.Boolean }
})

export const MoneyPage = Html.component({
  name: "MoneyPage",
  model: Schema.Struct({
    /** What you are changing. Null shows the goals. */
    typed: Schema.NullOr(Schema.Array(Typed)),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: MoneyMessage,
  queries: { goals: { query: ReadMoney, args: () => ({}) } }
}).make({
  init: () => ({ typed: null, trouble: null }),
  update: ($, message) =>
    MoneyMessage.match(message, {
      ClickedUpdate: ({ typed }) => $.evolve({ typed }),
      ClickedCancel: () => $.evolve({ typed: null, trouble: null }),
      TypedAmount: ({ id, field, value }) =>
        $.evolve({
          typed: $.model.typed?.map((goal) => (goal.id === id ? { ...goal, [field]: value } : goal)) ?? null
        }),
      Submitted: () => {
        const goals = goalsOf($.model.typed ?? [])
        return goals === null || goals.length === 0
          ? $.model
          : $.evolve({ trouble: null }).run(
              ManageMoney.make({ payload: goals }).pipe(
                Command.match({
                  onSuccess: () => MoneyMessage.Saved(),
                  onFailure: (error) => MoneyMessage.Failed({ behind: error._tag === "Unauthorized" })
                })
              )
            )
      },
      Saved: () => $.evolve({ typed: null }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    }),
  view: (h, { typed, trouble }) => {
    const busy = h.isRunning(ManageMoney)

    const shownGoals = (goals: ReadonlyArray<MoneyGoal>) => [
      h.ul.class("goals").children(
        GoalId.literals.map((id) => {
          const { saved, target } = goals.find((goal) => goal.id === id) ?? { saved: 0, target: null }
          return h.li.key(id).children(
            h.strong(NAMES[id]),
            h.span(
              target === null ? (saved === 0 ? "No goal yet" : francs(saved)) : `${francs(saved)} of ${francs(target)}`
            ),
            h.progress.class("full").attrs({
              max: String(target ?? 1),
              value: String(target === null ? 0 : Math.min(saved, target)),
              "aria-label": NAMES[id]
            })
          )
        })
      ),
      h.button
        .class("main")
        .attr("type", "button")
        .on("click", MoneyMessage.ClickedUpdate({ typed: typedOf(goals) }))
        .children("Update")
    ]

    const form = (rows: ReadonlyArray<Typed>) => {
      const input = (row: Typed, field: "saved" | "target", label: string) =>
        h.label.class("field").children(
          h.span(label),
          h.input
            .attrs({ inputmode: "numeric", autocomplete: "off", maxlength: "12" })
            .value(row[field])
            .on("input", ({ value }) => MoneyMessage.TypedAmount({ id: row.id, field, value }))
        )
      return h.form
        .attr("novalidate", "")
        .on("submit", MoneyMessage.Submitted())
        .children(
          ...rows.map((row) =>
            h.fieldset
              .key(row.id)
              .class("goal")
              .children(
                h.legend(NAMES[row.id]),
                h.div.class("choices").children(input(row, "saved", "CHF so far"), input(row, "target", "Goal in CHF"))
              )
          ),
          h.div.class("choices").children(
            h.button
              .class("main")
              .attr("type", "submit")
              .disabled(busy || goalsOf(rows) === null)
              .children("Save"),
            h.button.attr("type", "button").on("click", MoneyMessage.ClickedCancel()).children("Cancel")
          )
        )
    }

    return h.main(
      h.header(h.h1("Money")),
      trouble !== null && h.p.class("trouble").attr("role", "alert").children(trouble),
      AsyncResult.match(h.queries.goals, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => h.div.class("page").children(...(typed === null ? shownGoals(value) : [form(typed)]))
      })
    )
  }
})
