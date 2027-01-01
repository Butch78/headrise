import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { MONEY_LIMITS, PotKind } from "../src/api.ts"
import type { Bill, Money, MoneyAction, Pot } from "../src/api.ts"
import { Found, ReadBank } from "./bank.ts"
import { LookAgain, ManageMoney, NewId, ReadMoney } from "./client.ts"
import { amount, dayName, shown } from "./parts.ts"

const KINDS: Record<PotKind, string> = { living: "Everyday spending", travel: "Travel", saving: "Put aside" }

/** 5'944, and rappen only where there are some. */
export const francs = (n: number) => {
  const [whole = "", rest] = Math.abs(n)
    .toFixed(Number.isInteger(n) ? 0 : 2)
    .split(".")
  return `${n < 0 ? "−" : ""}CHF ${whole.replaceAll(/\B(?=(\d{3})+$)/gu, "’")}${rest === undefined ? "" : `.${rest}`}`
}

const monthOf = (day: string) => day.slice(0, 7)
/** A month some months later, or earlier. */
export const later = (month: string, by: number) => {
  const [year = 0, at = 1] = month.split("-").map(Number)
  return monthOf(dayName(new Date(year, at - 1 + by, 1)))
}
const named = (month: string) =>
  new Date(`${month}-01T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
/** Months since the year 0, to count with. */
const count = (month: string) => {
  const [year = 0, at = 1] = month.split("-").map(Number)
  return year * 12 + at
}
const between = (from: string, to: string) => count(to) - count(from)

/** Where saving leads. `month` is the one you are in, and `now` whether you put something aside in it. */
export const heading = (
  pot: Pot,
  month: string,
  now: boolean
): { readonly text: string; readonly good: boolean } | null => {
  if (pot.target === null) {
    return null
  }
  const left = pot.target - pot.saved
  if (left <= 0) {
    return { text: "You are there.", good: true }
  }
  // This month still counts, unless it is done.
  const first = now ? later(month, 1) : month
  const { until } = pot
  if (until !== null) {
    const months = between(first, until) + 1
    if (months < 1) {
      return { text: `${francs(left)} short of the goal for ${named(until)}.`, good: false }
    }
    const needed = Math.ceil(left / months)
    if (needed > pot.monthly) {
      return { text: `It takes ${francs(needed)} a month to get there by ${named(until)}.`, good: false }
    }
  }
  return pot.monthly === 0
    ? { text: `${francs(left)} to go.`, good: false }
    : { text: `At this pace you are there in ${named(later(first, Math.ceil(left / pot.monthly) - 1))}.`, good: true }
}

/** What a month came to for a pot that you spend from. Null if nothing was loaded for it. */
export const spentFrom = (kind: PotKind, spending: Money["spending"], month: string): number | null => {
  const rows = spending.filter((row) => row.month === month)
  if (rows.length === 0) {
    return null
  }
  return rows
    .filter((row) =>
      kind === "travel" ? row.kind === "Travel" : !["Travel", "Tax", "Put aside", "Money in"].includes(row.kind)
    )
    .reduce((sum, row) => sum + row.amount, 0)
}

/** Pay that has no purpose yet. Below zero, the plan is more than you get. */
export const free = (pay: number, pots: ReadonlyArray<Pot>) => pots.reduce((left, { monthly }) => left - monthly, pay)

const whole = (typed: string) => {
  const n = amount(typed.replaceAll(/['’\s]/gu, ""), 0, MONEY_LIMITS.amount)
  return n !== null && Number.isInteger(n) ? n : null
}
const exact = (typed: string) => amount(typed.replaceAll(/['’\s]/gu, ""), 0.05, MONEY_LIMITS.amount)
/** Nothing typed is no goal. Undefined if it is wrong. */
const maybe = (typed: string) => (typed.trim() === "" ? null : (whole(typed) ?? undefined))

const Field = Schema.Literals(["pay", "name", "monthly", "target", "until", "before", "bill", "sum", "due"])
type Field = typeof Field.Type
const POT = ["name", "monthly", "target", "until", "before"] as const

const New = Schema.TaggedUnion({
  Pot: {
    name: Schema.String,
    kind: PotKind,
    monthly: Schema.Int,
    target: Schema.NullOr(Schema.Int),
    until: Schema.NullOr(Schema.String),
    before: Schema.Int
  },
  Bill: { name: Schema.String, amount: Schema.Finite, due: Schema.String }
})

export const MoneyMessage = UiSchema.TaggedEnum({
  Typed: { field: Field, value: Schema.String },
  ChoseKind: { kind: PotKind },
  SubmittedPay: {},
  SubmittedNew: { what: New },
  GotId: { id: Schema.String, what: New },
  ClickedChange: { pot: Schema.NullOr(Schema.String) },
  SubmittedChange: {
    id: Schema.String,
    name: Schema.String,
    monthly: Schema.Int,
    target: Schema.NullOr(Schema.Int),
    until: Schema.NullOr(Schema.String)
  },
  ClickedRemovePot: { id: Schema.String },
  ClickedPutAside: { pot: Schema.String, amount: Schema.Int },
  MarkedBill: { id: Schema.String, paid: Schema.Boolean },
  ClickedRemoveBill: { id: Schema.String },
  ChoseFile: { file: Schema.instanceOf(File) },
  GotFound: { found: Schema.NullOr(Found) },
  ClickedKeep: {},
  ClickedForget: {},
  MovedMonth: { month: Schema.String },
  Saved: { said: Schema.String, clear: Schema.Array(Field) },
  Failed: { behind: Schema.Boolean }
})

const save = (action: MoneyAction, said: string, clear: ReadonlyArray<Field> = []) =>
  ManageMoney.make({ payload: action }).pipe(
    Command.match({
      onSuccess: () => MoneyMessage.Saved({ said, clear }),
      onFailure: (error) => MoneyMessage.Failed({ behind: error._tag === "Unauthorized" })
    })
  )

export const MoneyPage = Html.component({
  name: "MoneyPage",
  props: Schema.Struct({ now: Schema.Date }),
  model: Schema.Struct({
    pay: Schema.String,
    name: Schema.String,
    kind: PotKind,
    monthly: Schema.String,
    target: Schema.String,
    until: Schema.String,
    before: Schema.String,
    bill: Schema.String,
    sum: Schema.String,
    due: Schema.String,
    /** The pot that you are changing. */
    changing: Schema.NullOr(Schema.String),
    /** Which month's spending shows. Until you choose, the last one there is. */
    month: Schema.NullOr(Schema.String),
    /** What a file came to, before you keep it. */
    found: Schema.NullOr(Found),
    said: Schema.NullOr(Schema.String),
    trouble: Schema.NullOr(Schema.String)
  }),
  message: MoneyMessage,
  queries: { money: { query: ReadMoney, args: () => ({}) } }
}).make({
  init: () => ({
    pay: "",
    name: "",
    kind: "saving",
    monthly: "",
    target: "",
    until: "",
    before: "",
    bill: "",
    sum: "",
    due: "",
    changing: null,
    month: null,
    found: null,
    said: null,
    trouble: null
  }),
  update: ($, message) => {
    const today = dayName($.props.now)
    const quiet = $.evolve({ said: null, trouble: null })
    return MoneyMessage.match(message, {
      Typed: ({ field, value }) => $.evolve({ [field]: value }),
      ChoseKind: ({ kind }) => $.evolve({ kind }),
      SubmittedPay: () => {
        const pay = whole($.model.pay)
        return pay === null ? $.model : quiet.run(save({ _tag: "SetPay", amount: pay }, "Saved.", ["pay"]))
      },
      SubmittedNew: ({ what }) => quiet.run(NewId.make().pipe(Command.map((id) => MoneyMessage.GotId({ id, what })))),
      GotId: ({ id, what }) => {
        if (what._tag === "Bill") {
          const { name, amount, due } = what
          return $.run(save({ _tag: "AddBill", id, name, amount, due }, "Added.", ["bill", "sum", "due"]))
        }
        const { name, kind, monthly, target, until, before } = what
        return $.run(
          save({ _tag: "AddPot", id, name, kind, monthly, target, until, before }, "Added to your plan.", POT)
        )
      },
      ClickedChange: ({ pot }) => $.evolve({ changing: pot, name: "", monthly: "", target: "", until: "" }),
      SubmittedChange: ({ id, name, monthly, target, until }) =>
        $.evolve({ said: null, trouble: null, changing: null }).run(
          save({ _tag: "ChangePot", id, name, monthly, target, until }, "Changed.", POT)
        ),
      ClickedRemovePot: ({ id }) =>
        $.evolve({ said: null, trouble: null, changing: null }).run(save({ _tag: "RemovePot", id }, "Removed.", POT)),
      ClickedPutAside: ({ pot, amount }) =>
        quiet.run(
          save(
            { _tag: "PutAside", pot, month: monthOf(today), amount },
            amount === 0 ? "Taken back." : `${francs(amount)} put aside.`
          )
        ),
      MarkedBill: ({ id, paid }) =>
        quiet.run(
          save({ _tag: "MarkBill", id, paid: paid ? today : null }, paid ? "Marked as paid." : "Not paid yet.")
        ),
      ClickedRemoveBill: ({ id }) => quiet.run(save({ _tag: "RemoveBill", id }, "Removed.")),
      ChoseFile: ({ file }) =>
        $.evolve({ said: null, trouble: null, found: null }).run(
          ReadBank.make({ file }).pipe(Command.map((found) => MoneyMessage.GotFound({ found })))
        ),
      GotFound: ({ found }) =>
        $.evolve(
          found === null ? { trouble: "This is no CSV file from Revolut or ZKB that Headrise can read." } : { found }
        ),
      ClickedKeep: () => {
        const { found } = $.model
        return found === null
          ? $.model
          : $.evolve({ said: null, trouble: null, found: null, month: null }).run(
              save({ _tag: "KeepSpending", bank: found.bank, totals: found.totals }, "Totals saved.")
            )
      },
      ClickedForget: () => $.evolve({ found: null }),
      MovedMonth: ({ month }) => $.evolve({ month }),
      Saved: ({ said, clear }) => $.evolve({ said, ...Object.fromEntries(clear.map((field) => [field, ""])) }),
      Failed: ({ behind }) => {
        const told = $.evolve({ trouble: "That was not saved. Check your connection and try again." })
        return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
      }
    })
  },
  view: (h, model) => {
    const busy = h.isRunning(ManageMoney) || h.isRunning(NewId) || h.isRunning(ReadBank)
    const today = dayName(h.props.now)
    const month = monthOf(today)
    const input = (field: Field, label: string, extra: Record<string, string> = {}) =>
      h.label.class("field").children(
        h.span(label),
        h.input
          .attrs({ inputmode: "numeric", autocomplete: "off", maxlength: "80", ...extra })
          .value(model[field])
          .on("input", ({ value }) => MoneyMessage.Typed({ field, value }))
      )
    const cross = (label: string, message: typeof MoneyMessage.Type) =>
      h.button.attrs({ type: "button", "aria-label": label }).disabled(busy).on("click", message).children("×")

    const bills = ({ bills }: Money) => {
      const open = bills.filter(({ paid }) => paid === null)
      const sum = exact(model.sum)
      const row = ({ id, name, amount, due, paid }: Bill) =>
        h.li.key(id).children(
          h.label.class(paid !== null && "done").children(
            h.input
              .attr("type", "checkbox")
              .checked(paid !== null)
              .disabled(busy)
              .on("change", ({ checked }) => MoneyMessage.MarkedBill({ id, paid: checked })),
            h.span(`${name}, ${francs(amount)}`)
          ),
          h.span
            .class(paid === null && due < today && "late")
            .children(
              paid === null ? (due < today ? `late since ${shown(due)}` : `by ${shown(due)}`) : `paid ${shown(paid)}`
            ),
          cross(`Remove ${name}`, MoneyMessage.ClickedRemoveBill({ id }))
        )
      return h.section(
        h.h2("Bills"),
        h.p
          .class("soft")
          .children(
            open.length === 0
              ? "Nothing to pay."
              : `${francs(open.reduce((all, { amount }) => all + amount, 0))} to pay.`
          ),
        bills.length > 0 && h.ul.class("sessions tasks bills").children(bills.map(row)),
        h.details(
          h.summary("Add a bill"),
          h.form
            .attr("novalidate", "")
            .on(
              "submit",
              MoneyMessage.SubmittedNew({
                what: { _tag: "Bill", name: model.bill.trim(), amount: sum ?? 0, due: model.due }
              })
            )
            .children(
              input("bill", "What for", { inputmode: "text" }),
              h.div
                .class("choices")
                .children(
                  input("sum", "Amount in CHF", { inputmode: "decimal" }),
                  input("due", "Pay by", { type: "date" })
                ),
              h.button
                .class("main")
                .attr("type", "submit")
                .disabled(busy || model.bill.trim() === "" || sum === null || model.due === "")
                .children("Add this bill")
            )
        )
      )
    }

    /** The pots' fields, for a new one and for changes. */
    const goal = (pot?: Pot) => [
      input("target", "Goal in CHF, if any", { placeholder: String(pot?.target ?? "") }),
      input("until", "Get there by", { type: "month" })
    ]

    const change = (pot: Pot) => {
      const name = model.name.trim() === "" ? pot.name : model.name.trim()
      const monthly = model.monthly.trim() === "" ? pot.monthly : whole(model.monthly)
      const target = model.target.trim() === "" ? pot.target : maybe(model.target)
      const until = model.until === "" ? pot.until : model.until
      return h.form
        .attr("novalidate", "")
        .on(
          "submit",
          MoneyMessage.SubmittedChange({
            id: pot.id,
            name,
            monthly: monthly ?? 0,
            target: target === 0 ? null : (target ?? null),
            until
          })
        )
        .children(
          input("name", "Name", { inputmode: "text", placeholder: pot.name }),
          input("monthly", "CHF a month", { placeholder: String(pot.monthly) }),
          pot.kind === "saving" && h.div.class("choices").children(...goal(pot)),
          h.div.class("choices").children(
            h.button
              .class("main")
              .attr("type", "submit")
              .disabled(busy || monthly === null || target === undefined)
              .children("Save"),
            h.button
              .attr("type", "button")
              .on("click", MoneyMessage.ClickedChange({ pot: null }))
              .children("Cancel")
          ),
          h.button
            .attr("type", "button")
            .disabled(busy)
            .on("click", MoneyMessage.ClickedRemovePot({ id: pot.id }))
            .children(`Remove ${pot.name} for good`)
        )
    }

    const pots = ({ pots, putAside, spending }: Money, shownMonth: string) =>
      h.ul.class("meals").children(
        pots.map((pot) => {
          const { id, name, kind, monthly, target, saved } = pot
          const now = putAside.find((row) => row.pot === id && row.month === month)?.amount ?? 0
          const ahead = kind === "saving" ? heading(pot, month, now > 0) : null
          const spent = kind === "saving" ? null : spentFrom(kind, spending, shownMonth)
          const over = spent !== null && spent > monthly
          return h.li.key(id).children(
            h.div.class("row").children(h.strong(name), h.span(`${francs(monthly)} a month`)),
            kind !== "saving" &&
              h.p
                .class("soft")
                .children(
                  spent === null
                    ? "Load a bank file to see what you spent."
                    : `${francs(spent)} spent in ${named(shownMonth)}, ${over ? `${francs(spent - monthly)} over` : `${francs(monthly - spent)} left`}.`
                ),
            spent !== null &&
              monthly > 0 &&
              h.progress.class(over ? "over" : "full").attrs({
                max: String(monthly),
                value: String(Math.min(Math.max(spent, 0), monthly)),
                "aria-label": `Spent: ${name}`
              }),
            kind === "saving" &&
              h.p
                .class("soft")
                .children(target === null ? `${francs(saved)} so far.` : `${francs(saved)} of ${francs(target)}.`),
            target !== null &&
              target > 0 &&
              h.progress.class("full").attrs({
                max: String(target),
                value: String(Math.min(saved, target)),
                "aria-label": `Put aside: ${name}`
              }),
            ahead !== null && h.p.class(ahead.good ? "soft" : "trouble").children(ahead.text),
            model.changing === id
              ? change(pot)
              : h.div.class("choose").children(
                  kind === "saving" &&
                    (now > 0
                      ? h.button
                          .attr("type", "button")
                          .disabled(busy)
                          .on("click", MoneyMessage.ClickedPutAside({ pot: id, amount: 0 }))
                          .children(`Take back this month’s ${francs(now)}`)
                      : monthly > 0 &&
                        h.button
                          .class("main")
                          .attr("type", "button")
                          .disabled(busy)
                          .on("click", MoneyMessage.ClickedPutAside({ pot: id, amount: monthly }))
                          .children(`I put ${francs(monthly)} aside`)),
                  h.button
                    .attrs({ type: "button", "aria-label": `Change ${name}` })
                    .on("click", MoneyMessage.ClickedChange({ pot: id }))
                    .children("Change")
                )
          )
        })
      )

    const plan = (money: Money, shownMonth: string) => {
      const pay = whole(model.pay)
      const left = money.pay === null ? null : free(money.pay, money.pots)
      const monthly = whole(model.monthly)
      const target = maybe(model.target)
      const before = maybe(model.before)
      const adding = model.changing === null
      return h.section(
        h.h2("Your plan"),
        left !== null &&
          money.pots.length > 0 &&
          h.p
            .class(left >= 0 ? "outlook good" : "outlook")
            .children(
              left === 0
                ? "Every franc of your pay has a purpose."
                : left > 0
                  ? `${francs(left)} of your pay has no purpose yet.`
                  : `This plan is ${francs(-left)} more than your pay.`
            ),
        money.pots.length > 0 && pots(money, shownMonth),
        h.form
          .class("inline")
          .attr("novalidate", "")
          .on("submit", MoneyMessage.SubmittedPay())
          .children(
            input("pay", "Your usual pay in a month, in CHF", {
              placeholder: money.pay === null ? "" : String(money.pay)
            }),
            h.button
              .class(money.pay === null && "main")
              .attr("type", "submit")
              .disabled(busy || pay === null)
              .children("Save")
          ),
        adding &&
          h.details(
            h.summary("Add to your plan"),
            h.form
              .attr("novalidate", "")
              .on(
                "submit",
                MoneyMessage.SubmittedNew({
                  what: {
                    _tag: "Pot",
                    name: model.name.trim(),
                    kind: model.kind,
                    monthly: monthly ?? 0,
                    target: model.kind === "saving" ? (target ?? null) : null,
                    until: model.kind === "saving" && model.until !== "" ? model.until : null,
                    before: model.kind === "saving" ? (before ?? 0) : 0
                  }
                })
              )
              .children(
                h.div
                  .class("kinds")
                  .attrs({ role: "group", "aria-label": "What kind" })
                  .children(
                    PotKind.literals.map((kind) =>
                      h.button
                        .key(kind)
                        .class(model.kind === kind && "main")
                        .attrs({ type: "button", "aria-pressed": model.kind === kind ? "true" : "false" })
                        .on("click", MoneyMessage.ChoseKind({ kind }))
                        .children(KINDS[kind])
                    )
                  ),
                input("name", "Name", { inputmode: "text" }),
                input("monthly", "CHF a month"),
                model.kind === "saving" && h.div.class("choices").children(...goal()),
                model.kind === "saving" && input("before", "Already in it, in CHF"),
                h.button
                  .class("main")
                  .attr("type", "submit")
                  .disabled(
                    busy || model.name.trim() === "" || monthly === null || target === undefined || before === undefined
                  )
                  .children("Add")
              )
          )
      )
    }

    const spending = ({ spending }: Money, shownMonth: string) => {
      const rows = spending.filter((row) => row.month === shownMonth)
      const out = rows.filter(({ kind }) => kind !== "Money in" && kind !== "Put aside")
      const most = Math.max(1, ...out.map(({ amount }) => amount))
      const has = (month: string) => spending.some((row) => row.month === month)
      const { found } = model
      const step = (by: number, label: string) => {
        const to = later(shownMonth, by)
        return h.button
          .attrs({ type: "button" })
          .disabled(!has(to))
          .on("click", MoneyMessage.MovedMonth({ month: to }))
          .children(label)
      }
      return h.section(
        h.h2("Where it went"),
        rows.length > 0 && h.div.class("days").children(step(-1, "Month before"), step(1, "Month after")),
        rows.length > 0 &&
          h.p
            .class("total")
            .children(
              h.strong(francs(out.reduce((sum, { amount }) => sum + amount, 0))),
              ` spent in ${named(shownMonth)}`
            ),
        rows.length > 0 &&
          h.ul
            .class("spent")
            .children(
              rows.map(({ kind, amount }) =>
                h.li
                  .key(kind)
                  .children(
                    h.span(kind),
                    h.span(francs(amount)),
                    kind !== "Money in" &&
                      kind !== "Put aside" &&
                      h.progress.attrs({ max: String(most), value: String(Math.max(amount, 0)), "aria-hidden": "true" })
                  )
              )
            ),
        found === null
          ? h.label.class("field").children(
              h.span("Load a CSV file from Revolut or ZKB"),
              h.input
                .attrs({ type: "file", accept: ".csv,text/csv" })
                .disabled(busy)
                .value("")
                .on("change", ({ files }) =>
                  files[0] === undefined ? MoneyMessage.ClickedForget() : MoneyMessage.ChoseFile({ file: files[0] })
                )
            )
          : h.div
              .class("code")
              .children(
                h.strong(`${found.bank}: ${found.payments} payments`),
                h.p(
                  `${shown(found.first)} ${found.first.slice(0, 4)} to ${shown(found.last)} ${found.last.slice(0, 4)}`
                ),
                found.unsorted.length > 0 && h.p(`The largest under “Other”: ${found.unsorted.join("; ")}.`),
                h.p
                  .class("soft")
                  .children(
                    `Months in this file replace what you loaded from ${found.bank} before, so load whole months.`
                  ),
                h.div
                  .class("choices")
                  .children(
                    h.button
                      .class("main")
                      .attr("type", "button")
                      .disabled(busy)
                      .on("click", MoneyMessage.ClickedKeep())
                      .children("Save the totals"),
                    h.button.attr("type", "button").on("click", MoneyMessage.ClickedForget()).children("Cancel")
                  )
              ),
        h.p
          .class("soft")
          .children(
            "The file stays in this browser. Only monthly totals are saved: no payments, shops or account numbers. The sorting goes by well-known names, so it is an estimate."
          )
      )
    }

    return h.main(
      h.header(h.h1("Money")),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      AsyncResult.match(h.queries.money, {
        onInitial: () => h.p.class("soft").children("Loading…"),
        onFailure: () =>
          h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
        onSuccess: ({ value }) => {
          const shownMonth = model.month ?? value.spending.at(-1)?.month ?? month
          return h.div.class("page").children(bills(value), plan(value, shownMonth), spending(value, shownMonth))
        }
      })
    )
  }
})
