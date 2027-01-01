// Adds up files from your bank, here in the browser. Only the totals leave this page.
import { Effect, Schema } from "effect"
import { Command } from "effect/ui"

import { Bank, Total } from "../src/api.ts"
import type { SpendingKind } from "../src/api.ts"

/** The cells of a CSV file. Quoted ones may hold the separator and line breaks. */
export const cells = (text: string, separator: string): ReadonlyArray<ReadonlyArray<string>> => {
  const rows: Array<Array<string>> = []
  let row: Array<string> = []
  let cell = ""
  let quoted = false
  // A quote just closed the cell, unless another one follows: two of them stand for one.
  let closed = false
  const end = () => {
    row.push(cell)
    cell = ""
  }
  for (const c of text) {
    const twice = closed && c === '"'
    closed = false
    if (twice) {
      cell += c
      quoted = true
    } else if (quoted) {
      if (c === '"') {
        quoted = false
        closed = true
      } else {
        cell += c
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === separator) {
      end()
    } else if (c === "\n") {
      end()
      rows.push(row)
      row = []
    } else if (c !== "\r") {
      cell += c
    }
  }
  if (cell !== "" || row.length > 0) {
    end()
    rows.push(row)
  }
  return rows
}

// The first that fits counts. Only well-known names, so what you buy elsewhere may end up under "Other".
const KINDS: ReadonlyArray<readonly [SpendingKind, RegExp]> = [
  ["Put aside", /interactive brokers|sparen 3|frankly|viac|finpension|s(ä|ae|a)ule 3a|swissquote/iu],
  ["Tax", /steuerbezug|steueramt|steuerverwaltung/iu],
  [
    "Software",
    /claude|anthropic|openai|github|hetzner|planetscale|vercel|cloudflare|zed industries|spotify|netflix|jetbrains|microsoft|twitter|grok|pydantic/iu
  ],
  [
    "Travel",
    /airbnb|booking\.com|swiss ?intair|swiss international air|qantas|jetstar|easyjet|hotel|hostel|car ?rental|discover cars|rent a car|click rent|\b(EUR|AUD|GBP|HKD|NZD|JPY) ?[\d']+/iu
  ],
  [
    "Health",
    /helsana|\bcss\b|swica|sanitas|visana|concordia|groupe mutuel|apothek|pharma|medbase|amavita|arzt|dentist|zahn/iu
  ],
  [
    "Fun",
    /golf|migros gp|puregym|fitness|kino|cinema|path(é|e)\b|ticketcorner|eventfrog|museum|kunst|\bbad\b|freibad|seebad|zoo\b|steam/iu
  ],
  ["Transport", /\bsbb\b(?!.*(kiosk|\bbk\b))|\bzvv\b|\bvbz\b|publibike|parking|migrol|\bavia\b|\bshell\b|mobility/iu],
  [
    "Eating out",
    /restaurant|\brest\b|burger|\bbk \d|popeyes|mcdonald|five guys|pizz|sandwich|kebab|d(ö|o)ner|thai|b(á|a)nh|brezel|b(ä|ae|a)cker|bakery|caf(é|e)|coffee|starbucks|\bbar\b|pub\b|gastro|bistro|gelat|kiosk|selecta|takeaway|sumup/iu
  ],
  ["Groceries", /coop|migros|lidl|aldi|denner|\bvolg\b|\bspar\b|\bavec\b|migrolino/iu],
  [
    "Home and bills",
    /init7|sunrise|swisscom|\bsalt\b|\bewz\b|serafe|mobiliar|miete|wohnbau|versicherung|krankenkasse/iu
  ],
  ["Shopping", /digitec|galaxus|decathlon|h&m|uniqlo|zalando|interdiscount|ikea|jumbo|breuninger|amazon|sport/iu],
  ["Cash", /withdrawal|bezug|bancomat|\batm\b/iu],
  ["People", /twint/iu]
]
export const kindOf = (text: string): SpendingKind => KINDS.find(([, names]) => names.test(text))?.[0] ?? "Other"

const money = (text: string | undefined) => Number((text ?? "").replaceAll(/['’\s]/gu, "")) || 0

/** What a file came to. Nothing in it says what you bought or where. */
export const Found = Schema.Struct({
  bank: Bank,
  first: Schema.String,
  last: Schema.String,
  payments: Schema.Int,
  totals: Schema.Array(Total),
  /** The largest ones under "Other". Shown to you once, and never sent. */
  unsorted: Schema.Array(Schema.String)
})
export type Found = typeof Found.Type

interface Entry {
  readonly day: string
  readonly text: string
  /** Above zero is money spent. */
  readonly spent: number
}

/** Moving money between your own accounts is no spending: the other account's file says what became of it. */
const between = /revolut|balance migration/iu

const revolut = ([head = [], ...rows]: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<Entry> => {
  const at = {
    type: head.indexOf("Type"),
    day: head.indexOf("Completed Date"),
    text: head.indexOf("Description"),
    amount: head.indexOf("Amount"),
    fee: head.indexOf("Fee"),
    currency: head.indexOf("Currency"),
    state: head.indexOf("State")
  }
  return rows.flatMap((row) =>
    row[at.state] !== "COMPLETED" || row[at.currency] !== "CHF" || /deposit|top-?up|exchange/iu.test(row[at.type] ?? "")
      ? []
      : [
          {
            day: (row[at.day] ?? "").slice(0, 10),
            text: row[at.text] ?? "",
            spent: money(row[at.fee]) - money(row[at.amount])
          }
        ]
  )
}

const zkb = ([head = [], ...rows]: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<Entry> => {
  const find = (names: RegExp) => head.findIndex((name) => names.test(name.trim()))
  const at = {
    date: find(/^(datum|date)$/iu),
    text: find(/^(buchungstext|booking text)/iu),
    part: find(/^(betrag detail|amount detail)/iu),
    debit: find(/^(belastung|debit)/iu),
    credit: find(/^(gutschrift|credit)/iu)
  }
  const more = head.flatMap((name, i) => (/^(zahlungszweck|payment purpose|details)/iu.test(name.trim()) ? [i] : []))
  const said = (row: ReadonlyArray<string>) => [row[at.text], ...more.map((i) => row[i])].join(" ").trim()
  // Several payments in one order follow it, without a date.
  const orders: Array<{ readonly whole: Entry; readonly parts: Array<Entry> }> = []
  for (const row of rows) {
    const [d, m, y] = (row[at.date] ?? "").split(".")
    const order = orders.at(-1)
    if (y !== undefined) {
      const day = `${y.length === 2 ? `20${y}` : y}-${m}-${d}`
      orders.push({ whole: { day, text: said(row), spent: money(row[at.debit]) - money(row[at.credit]) }, parts: [] })
    } else if (order !== undefined && money(row[at.part]) !== 0) {
      const { day, spent } = order.whole
      order.parts.push({ day, text: said(row), spent: money(row[at.part]) * Math.sign(spent) })
    }
  }
  return orders.flatMap(({ whole, parts }) => {
    const sum = parts.reduce((all, { spent }) => all + spent, 0)
    return parts.length > 0 && Math.abs(sum - whole.spent) < 0.01 ? parts : [whole]
  })
}

/** Null if this is no file that we know. */
export const addUp = (text: string): Found | null => {
  const file = text.replace(/^\uFEFF/u, "")
  const head = file.slice(0, file.search(/[\r\n]|$/u))
  const [bank, found]: readonly [Bank, ReadonlyArray<Entry>] | readonly [null, readonly []] =
    head.includes("Started Date") && head.includes("Description")
      ? ["Revolut", revolut(cells(file, ","))]
      : /(Buchungstext|Booking text)/iu.test(head) && /(Belastung|Debit)/iu.test(head)
        ? ["ZKB", zkb(cells(file, ";"))]
        : [null, []]
  const entries = found.filter(
    ({ day, text, spent }) => /^\d{4}-\d{2}-\d{2}$/u.test(day) && spent !== 0 && !between.test(text)
  )
  if (bank === null || entries.length === 0) {
    return null
  }
  const sums = new Map<string, Total>()
  const other: Array<Entry> = []
  for (const entry of entries) {
    const known = kindOf(entry.text)
    // What comes in and is no refund from a shop we know, nor from a friend.
    const kind = known === "Other" && entry.spent < 0 ? "Money in" : known
    if (kind === "Other") {
      other.push(entry)
    }
    const month = entry.day.slice(0, 7)
    const key = `${month} ${kind}`
    const amount = (sums.get(key)?.amount ?? 0) + (kind === "Money in" ? -entry.spent : entry.spent)
    sums.set(key, { month, kind, amount })
  }
  const days = entries.map(({ day }) => day).toSorted()
  return {
    bank,
    first: days[0] ?? "",
    last: days.at(-1) ?? "",
    payments: entries.length,
    totals: [...sums.values()]
      .map((total) => ({ ...total, amount: Math.round(total.amount) }))
      .toSorted((a, b) => a.month.localeCompare(b.month) || b.amount - a.amount),
    unsorted: [...new Set(other.toSorted((a, b) => b.spent - a.spent).map(({ text }) => text.slice(0, 60)))].slice(0, 5)
  }
}

export class ReadBank extends Command.Service<ReadBank>()("app/ReadBank", {
  args: { file: Schema.instanceOf(File) },
  success: Schema.NullOr(Found)
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ file }) =>
      Effect.promise(() => file.arrayBuffer()).pipe(
        Effect.map((bytes) => {
          try {
            return addUp(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
          } catch {
            return addUp(new TextDecoder("windows-1252").decode(bytes))
          }
        })
      )
    )
  )
}
