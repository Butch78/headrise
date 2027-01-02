// Meals for a day of about 2,500 kcal, 200 g of protein and 70 g of fat. The meals of one slot are
// about the same size, so any breakfast goes with any lunch, snack and dinner. Usual values for
// 100 g, or the label where a product is named. Meat, fish, rice and pasta are weighed uncooked.
import { Schema } from "effect"

import type { Portion } from "../src/api.ts"
import { PRODUCTS } from "./shops.ts"
import type { Product } from "./shops.ts"

/** What the planned meals of a day add up to, more or less. */
export const TARGET = { kcal: 2500, protein: 200 } as const

interface Ingredient {
  readonly name: string
  readonly kcal: number
  readonly protein: number
  readonly fat: number
  /** Bought by the piece, which weighs this many grams. */
  readonly piece?: { readonly grams: number; readonly one: string; readonly many: string }
}

const per100 = (name: string, kcal: number, protein: number, fat: number, piece?: Ingredient["piece"]): Ingredient =>
  piece === undefined ? { name, kcal, protein, fat } : { name, kcal, protein, fat, piece }

const FOOD = {
  oats: per100("oats", 370, 13.5, 7),
  skyr: per100("skyr, plain", 63, 11, 0.2),
  quark: per100("low-fat quark (Magerquark)", 67, 12, 0.2),
  cottage: per100("high-protein cottage cheese", 80, 15, 0.7),
  drink: per100("high-protein milk drink, 500 ml", 57, 8, 1.4, { grams: 500, one: "bottle", many: "bottles" }),
  pudding: per100("high-protein pudding, 200 g", 76, 10, 1.5, { grams: 200, one: "tub", many: "tubs" }),
  egg: per100("eggs", 143, 12.6, 9.5, { grams: 55, one: "", many: "" }),
  feta: per100("feta", 264, 14, 21),
  chicken: per100("chicken breast", 110, 23, 1.5),
  strips: per100("cooked chicken strips, 130 g", 122, 24, 2.5, { grams: 130, one: "pack", many: "packs" }),
  filets: per100("cooked chicken pieces from Lidl, 150 g", 133, 22.9, 4.1, { grams: 150, one: "pack", many: "packs" }),
  beef: per100("lean minced beef", 175, 20, 10.5),
  salmon: per100("salmon fillet", 205, 20, 13.5),
  // An estimate from Betty Bossi's other Caesar salads, with half of the dressing.
  caesar: per100("Betty Bossi Caesar salad with schnitzel", 174, 8.7, 9.6, { grams: 230, one: "", many: "" }),
  paprika: per100("Betty Bossi chicken strips, paprika and honey, 130 g", 129, 24, 2.9, {
    grams: 130,
    one: "pack",
    many: "packs"
  }),
  // An estimate from the bowls that Aldi sells in Germany and Britain.
  poke: per100("salmon poke bowl from Aldi", 128.6, 4.6, 2.6, { grams: 350, one: "", many: "" }),
  tuna: per100("tuna in water, drained", 110, 25, 0.8),
  lentils: per100("tinned lentils, drained", 100, 8, 0.5),
  bread: per100("wholegrain bread", 226, 9.3, 1.6),
  wrap: per100("wraps, wholegrain if there are any", 300, 9, 7),
  rice: per100("rice", 355, 7, 0.7),
  pasta: per100("wholegrain pasta", 350, 13, 2.5),
  potato: per100("potatoes", 77, 2, 0.1),
  veg: per100("mixed vegetables, fresh or frozen", 35, 2, 0.4),
  salad: per100("mixed salad leaves", 16, 1.5, 0),
  tomato: per100("tomatoes, fresh or tinned", 35, 1.5, 0.3),
  avocado: per100("avocado", 160, 2, 15),
  banana: per100("bananas", 89, 1.1, 0.3, { grams: 120, one: "", many: "" }),
  apple: per100("apples", 52, 0.3, 0.2, { grams: 150, one: "", many: "" }),
  berries: per100("berries, frozen", 45, 1, 0.4),
  almonds: per100("almonds", 600, 21, 52),
  peanut: per100("peanut butter", 600, 25, 50),
  oil: per100("olive oil", 884, 0, 100)
} satisfies Record<string, Ingredient>
type FoodId = keyof typeof FOOD

export const SLOTS = ["Breakfast", "Lunch", "Snack", "Dinner"] as const
export type Slot = (typeof SLOTS)[number]

export interface Meal {
  readonly name: string
  readonly how: string
  readonly grams: Partial<Record<FoodId, number>>
}

export const MEALS: Record<Slot, ReadonlyArray<Meal>> = {
  Breakfast: [
    {
      name: "Skyr bowl with oats and berries",
      how: "Stir together. No cooking.",
      grams: { skyr: 300, oats: 60, berries: 100, almonds: 15 }
    },
    {
      name: "Eggs on bread with cottage cheese",
      how: "Boil the eggs or fry them without oil.",
      grams: { egg: 110, bread: 100, cottage: 150, tomato: 100 }
    },
    {
      name: "Overnight oats with peanut butter",
      how: "Mix with some water the evening before and leave in the fridge.",
      grams: { quark: 250, oats: 80, peanut: 15 }
    },
    {
      name: "Avocado bread with cottage cheese",
      how: "Toast the bread and spread both on it.",
      grams: { bread: 130, cottage: 200, avocado: 70 }
    },
    {
      name: "Quark with oats, berries and a banana",
      how: "Stir together. No cooking.",
      grams: { quark: 250, oats: 60, berries: 100, banana: 120 }
    }
  ],
  Lunch: [
    {
      name: "Chicken and egg salad with avocado bread",
      how: "Cook the chicken and boil the eggs ahead, for a day or two at once. Half an avocado on the bread.",
      grams: { chicken: 140, egg: 110, salad: 150, bread: 120, avocado: 75 }
    },
    {
      name: "Chicken salad with bread",
      how: "No cooking. Oil and some lemon or vinegar as the dressing.",
      grams: { strips: 130, salad: 150, cottage: 100, bread: 120, oil: 10, banana: 120 }
    },
    {
      name: "Chicken, rice and vegetables",
      how: "Fry the chicken until no pink is left. Cook twice the amount for another day.",
      grams: { chicken: 210, rice: 90, veg: 200, oil: 15 }
    },
    {
      name: "Tuna and lentil salad",
      how: "No cooking. Rinse the lentils.",
      grams: { tuna: 120, lentils: 240, salad: 150, tomato: 100, bread: 80, oil: 15 }
    },
    {
      name: "Chicken wraps with feta",
      how: "Fry the chicken without oil until no pink is left, then roll it all up.",
      grams: { chicken: 170, wrap: 130, salad: 150, tomato: 100, feta: 40 }
    },
    {
      name: "Aldi salmon poke bowl with a protein drink",
      how: "Nothing to prepare. The drink adds the protein that the bowl lacks.",
      grams: { poke: 350, drink: 500 }
    },
    {
      name: "Caesar salad with chicken strips",
      how: "All from Coop, nothing to cook. Put the strips on the salad and use half of the dressing. Skyr and a banana after it.",
      grams: { caesar: 230, paprika: 130, skyr: 100, banana: 120 }
    },
    {
      name: "Chicken wraps with avocado and quark sauce",
      how: "Nothing to cook: the chicken is ready to eat. That is 3 small wraps of 20 cm, or 2 large ones. Stir lemon, salt and garlic into the quark for the sauce.",
      grams: { filets: 150, wrap: 120, salad: 100, avocado: 75, quark: 80 }
    }
  ],
  Snack: [
    { name: "Protein drink and a banana", how: "Good before or after training.", grams: { drink: 500, banana: 120 } },
    { name: "Skyr with berries and almonds", how: "Stir together.", grams: { skyr: 350, berries: 150, almonds: 15 } },
    {
      name: "Protein drink, apple and almonds",
      how: "Easy to take with you.",
      grams: { drink: 500, apple: 150, almonds: 5 }
    },
    {
      name: "Cottage cheese on bread",
      how: "Salt and pepper on top, almonds beside it.",
      grams: { cottage: 200, bread: 80, almonds: 10 }
    },
    {
      name: "Cottage cheese, protein pudding and an apple",
      how: "Nothing to prepare. Eat them together or through the day.",
      grams: { cottage: 150, pudding: 200, apple: 150 }
    }
  ],
  Dinner: [
    {
      name: "Salmon, potatoes and vegetables",
      how: "All in the oven at 200 °C, the potatoes 20 minutes ahead. Skyr with herbs as the sauce.",
      grams: { salmon: 170, potato: 350, veg: 200, skyr: 100, oil: 5 }
    },
    {
      name: "Pasta with beef and tomato",
      how: "Fry the beef, add the tomatoes and vegetables, and simmer for 15 minutes.",
      grams: { beef: 190, pasta: 90, tomato: 200, veg: 100, oil: 5 }
    },
    {
      name: "Chicken curry with rice",
      how: "Fry the chicken in the oil with curry powder, then add the vegetables.",
      grams: { chicken: 200, rice: 80, veg: 200, oil: 25 }
    },
    {
      name: "Vegetable omelette with feta and potatoes",
      how: "Boil the potatoes, fry the vegetables, pour the eggs over them.",
      grams: { egg: 165, feta: 50, veg: 200, potato: 350, cottage: 100 }
    },
    {
      name: "Chicken breast, potatoes and vegetables",
      how: "Potato wedges in half of the oil, 35 minutes in the oven at 200 °C. Fry the chicken in the rest until no pink is left.",
      grams: { chicken: 190, potato: 350, veg: 250, oil: 25 }
    }
  ]
}

// Object.entries and Object.keys forget which names there are.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const parts = (meal: Meal) => Object.entries(meal.grams) as Array<[FoodId, number]>
const sum = (meal: Meal, what: "kcal" | "protein" | "fat") =>
  parts(meal).reduce((total, [id, grams]) => total + (FOOD[id][what] * grams) / 100, 0)

export const fat = (meal: Meal) => sum(meal, "fat")
/** What is noted when you ate it. */
export const portionOf = (meal: Meal): Portion => ({
  name: meal.name,
  protein: Math.round(sum(meal, "protein")),
  kcal: Math.round(sum(meal, "kcal") / 5) * 5
})

const measured = (id: FoodId, grams: number): string => {
  const { name, piece } = FOOD[id]
  if (piece === undefined) {
    return grams >= 1000 ? `${(grams / 1000).toFixed(1)} kg ${name}` : `${grams} g ${name}`
  }
  const count = Math.ceil(grams / piece.grams)
  const word = count === 1 ? piece.one : piece.many
  return word === "" ? `${count} ${count === 1 ? name.replace(/s$/u, "") : name}` : `${count} ${word} ${name}`
}

export interface Item {
  readonly text: string
  /** Null for what looks the same everywhere, such as bananas. */
  readonly product: Product | null
}
const item = ([id, grams]: [FoodId, number]): Item => ({
  text: measured(id, grams),
  product: (PRODUCTS as Partial<Record<FoodId, Product>>)[id] ?? null
})
export const ingredients = (meal: Meal): ReadonlyArray<Item> => parts(meal).map(item)

/** For one day: how many meals further you went in a slot, or null for a meal you skip. */
export const Swaps = Schema.Struct({
  day: Schema.String,
  moved: Schema.Record(Schema.String, Schema.NullOr(Schema.Int))
})
export type Swaps = typeof Swaps.Type

export const swapsOf = (swaps: Swaps | null, day: string): Swaps => (swaps?.day === day ? swaps : { day, moved: {} })

/** Days with the same meals, the last of each slot, so that one trip to the shop is enough. */
const SAME = { from: "2027-01-02", to: "2027-01-04" } as const

/** The meal for a slot on a day. Each day has the next one, or the same one for a while. Null if you skip it. */
export const mealFor = (slot: Slot, { day, moved }: Swaps): Meal | null => {
  const by = moved[slot]
  if (by === null) {
    return null
  }
  const list = MEALS[slot]
  const first = day >= SAME.from && day <= SAME.to ? list.length - 1 : Date.parse(day) / 86_400_000
  return list[(first + (by ?? 0)) % list.length] ?? null
}

/** Whether a day is going well, in words. `end` is what it comes to with the planned meals that are left. */
export const outlook = (day: {
  readonly protein: number
  readonly goal: number
  readonly end: { readonly protein: number; readonly kcal: number }
  readonly left: number
}): { readonly good: boolean; readonly says: string } => {
  const { protein, goal, end, left } = day
  const g = (grams: number) => `${Math.round(grams)} g`
  const extra =
    end.kcal > TARGET.kcal * 1.04
      ? ` That is about ${Math.round((end.kcal - TARGET.kcal) / 10) * 10} kcal more than planned, so skip or swap something.`
      : ""
  if (protein >= goal) {
    return { good: extra === "", says: `You have all your protein for today.${extra}` }
  }
  const missing = goal - end.protein
  if (missing <= goal * 0.05) {
    return {
      good: extra === "",
      says: `${extra === "" ? "On track. " : ""}Eat the ${left === 1 ? "meal" : `${left} meals`} left in your plan and you end at about ${g(end.protein)} protein.${extra}`
    }
  }
  const drinks = Math.ceil(missing / 40)
  return {
    good: false,
    says: `${left === 0 ? "" : `With the ${left === 1 ? "meal" : `${left} meals`} left in your plan you end at about ${g(end.protein)} protein. `}You need about ${g(missing)} more, such as ${
      drinks === 1 ? "a protein drink" : `${drinks} protein drinks`
    } or ${Math.ceil(missing / 30)} × 200 g of high-protein cottage cheese.${extra}`
  }
}

/** All that these meals need, added up. */
export const shopping = (meals: ReadonlyArray<Meal>): ReadonlyArray<Item> => {
  const need = new Map<FoodId, number>()
  for (const [id, grams] of meals.flatMap(parts)) {
    need.set(id, (need.get(id) ?? 0) + grams)
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (Object.keys(FOOD) as Array<FoodId>).flatMap((id) => {
    const grams = need.get(id)
    return grams === undefined ? [] : [item([id, grams])]
  })
}
