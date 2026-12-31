// Food from the shops, one pack unless the name says otherwise. Coop's values are from its product
// pages, the others from Open Food Facts, all in late 2026. The photos belong to the shops, so the
// browser loads them from the shops' own sites and this project holds no copy.
import type { Portion } from "../src/api.ts"

export interface ShopFood {
  readonly portion: Portion
  /** In francs. Prices change. */
  readonly price: number | null
  readonly photo: string | null
}

const COOP = "https://www.coop.ch/img/produkte/1200_630/RGB/"
const ALDI = "https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/500/"
const LIDL = "https://sortiment.lidl.ch/media/catalog/product/cache/80b93a04f8c892116f517db3e19712d6/"

const food = (name: string, protein: number, kcal: number, price: number | null, photo: string | null): ShopFood => ({
  portion: { name, protein, kcal },
  price,
  photo
})

export const SHOPS: Record<"Coop" | "Aldi" | "Lidl", ReadonlyArray<ShopFood>> = {
  Coop: [
    food("Coop High Protein Drink strawberry, 500 ml", 40, 285, 1.95, `${COOP}6876664_001.jpg`),
    food("Bell salt and pepper chicken strips, 130 g", 31.2, 159, 6.1, `${COOP}3958397_001.jpg`),
    food("Betty Bossi grilled chicken breast, 110 g", 25.3, 130, 4.95, `${COOP}6690821_001.jpg`),
    food("Coop High Protein Cottage Cheese, 200 g", 30, 160, null, null),
    food("Emmi High Protein Double Zero Choco, 330 ml", 26.4, 205, 3.15, `${COOP}7420361_001.jpg`),
    food("Emmi High Protein Chocolate, 330 ml", 26.4, 211, 2.9, `${COOP}5876778_001.jpg`),
    food("Betty Bossi Mischsalat, 150 g", 2.3, 24, 1.95, `${COOP}6715958_001.jpg`),
    food("Coop Bio Vollkornbrot, 2 slices, 100 g", 9.3, 226, 0.88, `${COOP}6866534_200.jpg`)
  ],
  Aldi: [
    // An estimate from the bowls that Aldi sells in Germany and Britain.
    food("Aldi salmon poke bowl", 16, 450, null, null),
    food("Milsani Hüttenkäse, 250 g", 32.5, 240, 1.45, `${ALDI}d0407d61-e458-4b6c-b82b-b11103bfc0b7/Httenkse%20nature`),
    food("Crane High Protein milk, 250 ml", 17.5, 98, 0.57, `${ALDI}aa1db945-801a-44a3-a629-a4b409bb02fc/HighProteinMilch%200.1%25%20Fett`),
    food("Milsani Skyr, 200 g", 18.4, 156, null, null)
  ],
  Lidl: [
    food("Milbona High Protein Drink chocolate, 350 ml", 35, 217, 1.15, `${LIDL}5/0/5007051_Schoko_PSXX_1.jpg`),
    food("Lidl High Protein Cottage Cheese, 250 g", 31.3, 225, 1.89, `${LIDL}5/1/5107538_QS_High_Protein_Cottage_PSXX.jpg`)
  ]
}

const byName = new Map(Object.values(SHOPS).flat().map((food) => [food.portion.name.toLowerCase(), food]))

/** What a shop sells under this name, so that food you eat often keeps its photo. */
export const shopFood = (name: string) => byName.get(name.toLowerCase())
