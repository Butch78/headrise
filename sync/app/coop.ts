// Food from Coop, one pack unless the name says otherwise. Worked out from the label values on Coop's
// pages in late 2026; the cottage cheese is from Open Food Facts. The photos belong to Coop, so the
// browser loads them from Coop's own site and this project holds no copy.
import type { Portion } from "../src/api.ts"

export interface CoopFood {
  readonly portion: Portion
  /** In francs. Prices change. */
  readonly price: number | null
  readonly photo: string | null
}

const PHOTOS = "https://www.coop.ch/img/produkte/1200_630/RGB/"

const food = (name: string, protein: number, kcal: number, price: number | null, photo: string | null): CoopFood => ({
  portion: { name, protein, kcal },
  price,
  photo: photo === null ? null : `${PHOTOS}${photo}.jpg`
})

export const COOP: ReadonlyArray<CoopFood> = [
  food("Coop High Protein Drink strawberry, 500 ml", 40, 285, 1.95, "6876664_001"),
  food("Bell salt and pepper chicken strips, 130 g", 31.2, 159, 6.1, "3958397_001"),
  food("Betty Bossi grilled chicken breast, 110 g", 25.3, 130, 4.95, "6690821_001"),
  food("Coop High Protein Cottage Cheese, 200 g", 30, 160, null, null),
  food("Emmi High Protein Double Zero Choco, 330 ml", 26.4, 205, 3.15, "7420361_001"),
  food("Emmi High Protein Chocolate, 330 ml", 26.4, 211, 2.9, "5876778_001"),
  food("Betty Bossi Mischsalat, 150 g", 2.3, 24, 1.95, "6715958_001"),
  food("Coop Bio Vollkornbrot, 2 slices, 100 g", 9.3, 226, 0.88, "6866534_200")
]

const byName = new Map(COOP.map((food) => [food.portion.name.toLowerCase(), food]))

/** What Coop sells under this name, so that food you eat often keeps its photo. */
export const coopFood = (name: string) => byName.get(name.toLowerCase())
