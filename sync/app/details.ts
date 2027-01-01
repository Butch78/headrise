// The form for what you know of a person, to add them and to change them.
import { Schema } from "effect"
import type { Html } from "effect/ui/html"

import type { Person, PersonDetails } from "../src/api.ts"
import { amount } from "./parts.ts"

export const Typed = Schema.Struct({
  name: Schema.String,
  about: Schema.String,
  date: Schema.String,
  month: Schema.String,
  born: Schema.String,
  every: Schema.String
})
export type Typed = typeof Typed.Type
export const TypedField = Schema.Literals(["name", "about", "date", "month", "born", "every"])
export type TypedField = typeof TypedField.Type

export const EMPTY: Typed = { name: "", about: "", date: "", month: "", born: "", every: "30" }

export const typedOf = ({ name, about, birthday, born, every }: Person): Typed => ({
  name,
  about,
  date: birthday === null ? "" : String(Number(birthday.slice(3))),
  month: birthday === null ? "" : birthday.slice(0, 2),
  born: born === null ? "" : String(born),
  every: every === null ? "" : String(every)
})

const whole = (typed: string, min: number, max: number) => {
  const n = amount(typed, min, max)
  return n !== null && Number.isInteger(n) ? n : null
}

/** Null if something is missing or cannot be. A birthday needs its day and month, or nothing at all. */
export const detailsOf = (typed: Typed, year: number): PersonDetails | null => {
  const name = typed.name.trim()
  if (name === "") {
    return null
  }
  const rest = { name, about: typed.about.trim(), every: typed.every === "" ? null : Number(typed.every) }
  const [date, born] = [typed.date.trim(), typed.born.trim()]
  if (date === "" && typed.month === "" && born === "") {
    return { ...rest, birthday: null, born: null }
  }
  // 2000 had a 29 February.
  const day = typed.month === "" ? null : whole(date, 1, new Date(2000, Number(typed.month), 0).getDate())
  const known = born === "" ? null : whole(born, 1900, year)
  return day === null || (born !== "" && known === null)
    ? null
    : { ...rest, birthday: `${typed.month}-${String(day).padStart(2, "0")}`, born: known }
}

const EVERY = [
  ["7", "Every week"],
  ["14", "Every 2 weeks"],
  ["30", "Every month"],
  ["91", "Every 3 months"],
  ["182", "Every 6 months"],
  ["365", "Every year"],
  ["", "No reminder"]
] as const
/** How often that is, in the words of the form. */
export const everyName = (days: number) =>
  (EVERY.find(([value]) => value === String(days))?.[1] ?? `Every ${days} days`).toLowerCase()
const MONTHS = Array.from(
  { length: 12 },
  (_, n) =>
    [String(n + 1).padStart(2, "0"), new Date(2000, n, 1).toLocaleDateString("en-GB", { month: "long" })] as const
)

export const DetailFields = <M>(h: Html.H<M>, typed: Typed, change: (field: TypedField, value: string) => M) => {
  const input = (field: TypedField, label: string, extra: Record<string, string>) =>
    h.label.class("field").children(
      h.span(label),
      h.input
        .attrs({ autocomplete: "off", ...extra })
        .value(typed[field])
        .on("input", ({ value }) => change(field, value))
    )
  const select = (field: TypedField, label: string, options: ReadonlyArray<readonly [string, string]>) =>
    h.label.class("field").children(
      h.span(label),
      h.select
        .value(typed[field])
        .on("change", ({ value }) => change(field, value))
        .children(options.map(([value, text]) => h.option.key(value).attr("value", value).children(text)))
    )
  return [
    input("name", "Name", { maxlength: "80" }),
    select("every", "Stay in touch", EVERY),
    h.label.class("field").children(
      h.span("What to remember"),
      h.textarea
        .attrs({ maxlength: "2000", placeholder: "How you met, their family, what they like" })
        .value(typed.about)
        .on("input", ({ value }) => change("about", value))
    ),
    h.div
      .attrs({ role: "group", "aria-label": "Birthday" })
      .class("birthday")
      .children(
        input("date", "Birthday", { inputmode: "numeric", maxlength: "2", placeholder: "Day" }),
        select("month", "Month", [["", "–"], ...MONTHS]),
        input("born", "Year", { inputmode: "numeric", maxlength: "4", placeholder: "If known" })
      )
  ]
}
