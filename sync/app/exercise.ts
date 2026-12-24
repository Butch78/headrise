// Which exercise comes next, and whether an answer is right.
import type { German, Word } from "../src/api.ts"
import { type Card, DECK } from "../src/deck.ts"

/** An exercise with how well you know it. */
export interface Task extends Card {
  readonly box: number
}

const own = ({ id, de, en }: Word): Card => ({ id, topic: "Your words", ask: en, answers: de.split("|").map((a) => a.trim()), hint: null })

/** What to ask next: first what is due, then something new. Never what was asked a moment ago. */
export const next = (german: German, day: string, recent: ReadonlyArray<string>): Task | null => {
  const known = new Map(german.learned.map((l) => [l.card, l]))
  // Your own words come from your course, so they go first.
  const all = [...german.words.map(own), ...DECK]
  const fresh = (card: Card) => !recent.includes(card.id)
  const due = all.filter((card) => (known.get(card.id)?.due ?? "9999") <= day)
  const card = due.find(fresh) ?? all.find((card) => !known.has(card.id) && fresh(card)) ?? due[0]
  return card === undefined ? null : { ...card, box: known.get(card.id)?.box ?? 0 }
}

/** Capitals, full stops and how you type an umlaut do not decide. */
const plain = (text: string) =>
  text.normalize("NFC").toLowerCase()
    .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
    .replace(/[.,!?;:"'’]/g, "").replace(/\s+/g, " ").trim()

export const isRight = (typed: string, card: Pick<Card, "answers">) =>
  card.answers.some((answer) => plain(answer) === plain(typed))

/** The whole sentence with the gap filled in, or just the words. */
export const solved = ({ ask, answers }: Pick<Card, "ask" | "answers">) =>
  ask.includes("___") ? ask.replace("___", () => answers[0]!) : answers[0]!

const BETWEEN = /\t|\s*=\s*|\s+[-–—:]\s+|\s*;\s*/

/** Reads "German = English", a line for each. Also takes tabs, dashes, bullets and bold type. */
export const readWords = (text: string): ReadonlyArray<{ readonly de: string; readonly en: string }> => {
  const found = new Map<string, { de: string; en: string }>()
  for (const line of text.split("\n")) {
    const clean = line.replaceAll("*", "").replace(/^\s*(?:[-•–]|\d+[.)])\s+/, "").trim()
    const at = BETWEEN.exec(clean)
    if (at === null) continue
    const [de, en] = [clean.slice(0, at.index).trim(), clean.slice(at.index + at[0].length).trim()]
    if (de === "" || en === "" || de.length > 200 || en.length > 200) continue
    found.set(de, { de, en })
  }
  return [...found.values()].slice(0, 300)
}
