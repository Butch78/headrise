import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { MONEY_LIMITS } from "../src/api.ts"
import type { Bill, MoneyAction } from "../src/api.ts"
import { LookAgain, ManageMoney, NewId, ReadMoney } from "./client.ts"
import { amount, dayName, shown } from "./parts.ts"

/** 5'944, and rappen only where there are some. */
export const francs = (n: number) => {
  const [whole = "", rest] = n.toFixed(Number.isInteger(n) ? 0 : 2).split(".")
  return `CHF ${whole.replaceAll(/\B(?=(\d{3})+$)/gu, "’")}${rest === undefined ? "" : `.${rest}`}`
}

const Field = Schema.Literals(["name", "sum", "due"])
type Field = typeof Field.Type
const EMPTY = { name: "", sum: "", due: "" }

export const MoneyMessage = UiSchema.TaggedEnum({
  ClickedAdd: {},
  ClickedCancel: {},
  Typed: { field: Field, value: Schema.String },
  SubmittedBill: {},
  GotId: { id: Schema.String },
  ClickedPaid: { id: Schema.String, name: Schema.String },
  ClickedUndo: { id: Schema.String },
  Added: {},
  Paid: { id: Schema.String, name: Schema.String },
  Undone: {},
  Failed: { behind: Schema.Boolean }
})

const save = (action: MoneyAction, done: typeof MoneyMessage.Type) =>
  ManageMoney.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => done,
      onFailure: (error) => MoneyMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

const typedSum = (typed: string) => amount(typed.replaceAll(/['’\s]/gu, ""), 0.05, MONEY_LIMITS.amount)

export const MoneyPage = Html.component({
  name: "MoneyPage",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({
    adding: Schema.Boolean,
    name: Schema.String,
    sum: Schema.String,
    due: Schema.String,
    /** The bill that you just paid, to take it back. */
    paid: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: MoneyMessage,
  queries: { bills: { query: ReadMoney, args: () => ({}) } }
}).make({
  init: () => ({ ...EMPTY, adding: false, paid: null, trouble: null }),
  update: ($, message) => {
    const today = dayName($.props.now)
    const quiet = $.evolve({ paid: null, trouble: null })
    return MoneyMessage.match(message, {
      ClickedAdd: () => $.evolve({ adding: true, paid: null }),
      ClickedCancel: () => $.evolve({ ...EMPTY, adding: false }),
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      SubmittedBill: () => quiet.run(NewId.make().pipe(Command.map((id) => MoneyMessage.GotId({ id })))),
      GotId: ({ id }) => {
        const { name, sum, due } = $.model
        const francsDue = typedSum(sum)
        return francsDue === null || name.trim() === "" || due === ""
          ? $.model
          : $.run(save({ _tag: "AddBill", id, name: name.trim(), amount: francsDue, due }, MoneyMessage.Added()))
      },
      ClickedPaid: ({ id, name }) =>
        quiet.run(save({ _tag: "MarkBill", id, paid: today }, MoneyMessage.Paid({ id, name }))),
      ClickedUndo: ({ id }) => quiet.run(save({ _tag: "MarkBill", id, paid: null }, MoneyMessage.Undone())),
      Added: () => $.evolve({ ...EMPTY, adding: false }),
      Paid: (paid) => $.evolve({ paid: { id: paid.id, name: paid.name } }),
      Undone: () => $.model,
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(ManageMoney) || h.isRunning(NewId)
    const today = dayName(h.props.now)
    const input = (field: Field, label: string, extra: Record<string, string> = {}) =>
      h.label.class("field").children(
        h.span(label),
        h.input
          .attrs({ autocomplete: "off", maxlength: "80", ...extra })
          .value(model[field])
          .on("input", ({ value }) => MoneyMessage.Typed({ field, value }))
      )

    const row = ({ id, name, amount: sum, due }: Bill) =>
      h.li
        .key(id)
        .children(
          h.label.children(
            h.input
              .attr("type", "checkbox")
              .checked(false)
              .disabled(busy)
              .on("change", MoneyMessage.ClickedPaid({ id, name })),
            h.span(
              name,
              h.small
                .class(due < today && "late")
                .children(due < today ? `late since ${shown(due)}` : `by ${shown(due)}`)
            )
          ),
          h.strong(francs(sum))
        )

    const add = () =>
      h.form
        .attr("novalidate", "")
        .on("submit", MoneyMessage.SubmittedBill())
        .children(
          input("name", "What for"),
          h.div
            .class("choices")
            .children(
              input("sum", "Amount in CHF", { inputmode: "decimal" }),
              input("due", "Pay by", { type: "date" })
            ),
          h.div.class("choices").children(
            h.button
              .class("main")
              .attr("type", "submit")
              .disabled(busy || model.name.trim() === "" || typedSum(model.sum) === null || model.due === "")
              .children("Add"),
            h.button.attr("type", "button").on("click", MoneyMessage.ClickedCancel()).children("Cancel")
          )
        )

    return h.main(
      h.header(h.h1("Money")),
      h.div
        .class("news")
        .attr("role", "status")
        .children(
          model.paid !== null && h.p(`${model.paid.name} is paid.`),
          model.paid !== null &&
            h.button
              .attr("type", "button")
              .disabled(busy)
              .on("click", MoneyMessage.ClickedUndo({ id: model.paid.id }))
              .children("Undo")
        ),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.bills, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) =>
          h.div
            .class("page")
            .children(
              value.length === 0
                ? h.p("Nothing to pay.")
                : h.p
                    .class("total")
                    .children(h.strong(francs(value.reduce((sum, bill) => sum + bill.amount, 0))), " to pay"),
              value.length > 0 && h.ul.class("sessions tasks bills").children(value.map(row)),
              model.adding
                ? add()
                : h.button
                    .class("main")
                    .attr("type", "button")
                    .on("click", MoneyMessage.ClickedAdd())
                    .children("Add a bill")
            )
      })
    )
  }
})
