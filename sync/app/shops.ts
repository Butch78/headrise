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

/** One product that fits an ingredient, so you know what to look for. */
export interface Product {
  readonly name: string
  readonly price: number
  readonly photo: string
  readonly page: string
}

const COOP = "https://www.coop.ch/img/produkte/1200_630/RGB/"
const ALDI = "https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/500/"
const LIDL = "https://sortiment.lidl.ch/media/catalog/product/cache/80b93a04f8c892116f517db3e19712d6/"

const food = (name: string, protein: number, kcal: number, price: number | null, photo: string | null): ShopFood => ({
  portion: { name, protein, kcal },
  price,
  photo
})

const FILETS =
  "https://sortiment.lidl.ch/media/catalog/product/cache/01ac656d42d771456e2ee4639e4ecea8/6/0/60474_Nature_PSXX.jpg"

export const SHOPS: Record<"Coop" | "Aldi" | "Lidl", ReadonlyArray<ShopFood>> = {
  Coop: [
    food("Coop High Protein Drink strawberry, 500 ml", 40, 285, 1.95, `${COOP}6876664_001.jpg`),
    food("Bell salt and pepper chicken strips, 130 g", 31.2, 159, 6.1, `${COOP}3958397_001.jpg`),
    food("Betty Bossi chicken strips paprika and honey, 130 g", 31.2, 168, 5.95, `${COOP}6661313_001.jpg`),
    // An estimate from Betty Bossi's other Caesar salads.
    food("Betty Bossi Caesar salad with schnitzel, half the dressing", 20, 400, null, null),
    // From Open Food Facts (7624841861953), 325 kcal and 13.4 g for the whole 285 g.
    // The 60 g of dressing is about 200 kcal of that, an estimate from the fat. Not on Coop's site.
    food("Betty Bossi Classic salad with chicken, 30% of the dressing", 13, 185, null, null),
    food("Betty Bossi grilled chicken breast, 110 g", 25.3, 130, 4.95, `${COOP}6690821_001.jpg`),
    food("Coop High Protein Cottage Cheese, 200 g", 30, 160, null, null),
    food("Emmi High Protein Double Zero Choco, 330 ml", 26.4, 205, 3.15, `${COOP}7420361_001.jpg`),
    food("Emmi High Protein Chocolate, 330 ml", 26.4, 211, 2.9, `${COOP}5876778_001.jpg`),
    food("Emmi Caffè Latte High Protein, Big, 370 ml", 28.5, 204, 3.6, `${COOP}6548560_001.jpg`),
    food("Emmi Caffè Latte Cappuccino, large, 370 ml", 11.1, 222, 3.2, `${COOP}4411961_001.jpg`),
    food("Betty Bossi Mischsalat, 150 g", 2.3, 24, 1.95, `${COOP}6715958_001.jpg`),
    food("Coop Bio Vollkornbrot, 2 slices, 100 g", 9.3, 226, 0.88, `${COOP}6866534_200.jpg`)
  ],
  Aldi: [
    // An estimate from the bowls that Aldi sells in Germany and Britain.
    food("Aldi salmon poke bowl", 16, 450, null, null),
    food("Milsani Hüttenkäse, 250 g", 32.5, 240, 1.45, `${ALDI}d0407d61-e458-4b6c-b82b-b11103bfc0b7/Httenkse%20nature`),
    food(
      "Crane High Protein milk, 250 ml",
      17.5,
      98,
      0.57,
      `${ALDI}aa1db945-801a-44a3-a629-a4b409bb02fc/HighProteinMilch%200.1%25%20Fett`
    ),
    food("Milsani Skyr, 200 g", 18.4, 156, null, null)
  ],
  Lidl: [
    // The values of the same pack in Germany, where it is called Klassik. Its 557 kJ are 133 kcal.
    food("Chef Select chicken breast pieces, natural, 150 g", 34.4, 200, 2.79, FILETS),
    food("Milbona High Protein Quark strawberry, 200 g", 24, 136, 1.35, null),
    food("Milbona High Protein Drink chocolate, 350 ml", 35, 217, 1.15, `${LIDL}5/0/5007051_Schoko_PSXX_1.jpg`),
    food(
      "Lidl High Protein Cottage Cheese, 250 g",
      31.3,
      225,
      1.89,
      `${LIDL}5/1/5107538_QS_High_Protein_Cottage_PSXX.jpg`
    )
  ]
}

const lidl = (name: string, price: number, photo: string, page: string): Product => ({
  name: `Lidl ${name}`,
  price,
  photo: `${LIDL}${photo}.jpg`,
  page: `https://sortiment.lidl.ch/de/catalog/product/view/${page}`
})
const coop = (name: string, price: number, photo: string, page: string): Product => ({
  name,
  price,
  photo: `${COOP}${photo}.jpg`,
  page: `https://www.coop.ch/${page}`
})

export const PRODUCTS = {
  oats: lidl("Haferflocken zart, 500 g", 0.69, "1/9/19661_PSXX", "id/16260/s/haferflocken-zart-0019661/category/145/"),
  skyr: lidl("Schweizer Skyr, 500 g", 2.85, "5/1/5113702_SkyrLaktosefrei_PSXX", "id/21282/"),
  quark: lidl("Magerquark, 500 g", 1.29, "5/1/5106470_QS_PSXX", "id/14867/s/magerquark-5106470/category/62/"),
  cottage: {
    ...lidl("High Protein Cottage Cheese, 250 g", 1.89, "5/1/5107538_QS_High_Protein_Cottage_PSXX", ""),
    page: "https://sortiment.lidl.ch/de/milchprodukte-eier/high-protein-cottage-cheese-5107538"
  },
  drink: coop(
    "Coop High Protein Drink, 500 ml",
    1.95,
    "6876664_001",
    "de/lebensmittel/getraenke/kalte-milchgetraenke/milchshakes-lassi/high-protein-drink-erdbeere/p/6876664"
  ),
  pudding: {
    name: "Lidl High Protein Pudding, 200 g",
    price: 1.89,
    photo:
      "https://sortiment.lidl.ch/media/catalog/product/cache/01ac656d42d771456e2ee4639e4ecea8/1/7/172111_Caramel_Oben_PSXX.jpg",
    page: "https://sortiment.lidl.ch/de/milchprodukte-eier/high-protein-pudding-0172111"
  },
  feta: lidl("Feta AOP, 200 g", 2.59, "4/8/48087_PSXX", "id/13772/s/feta-aop-0048087/category/62/"),
  chicken: lidl("Pouletbrust, 700 g", 9.45, "1/5/158795_FKBF_1", "_ignore_category/1/id/14707/s/pouletbrust-0158795/"),
  strips: coop(
    "Bell chicken strips at Coop, 130 g",
    6.1,
    "3958397_001",
    "en/food/meat-fish/breaded-ready-to-cook/meat-fish/bell-diced-salted-peppered-chicken-breast/p/3958397"
  ),
  filets: {
    name: "Lidl Chef Select Pouletbrust-Filetstücke Natur, 150 g",
    price: 2.79,
    photo: FILETS,
    page: "https://sortiment.lidl.ch/de/catalog/product/view/_ignore_category/1/id/13278/s/pouletbrust-filetstuecke-0060474/"
  },
  paprika: coop(
    "Betty Bossi strips at Coop, 130 g",
    5.95,
    "6661313_001",
    "en/food/meat-fish/breaded-ready-to-cook/meat-fish/betty-bossi-chicken-strips-paprika-honey/p/6661313"
  ),
  beef: lidl(
    "Rindshackfleisch, 300 g",
    5.95,
    "5/1/5110568_FKBF",
    "_ignore_category/1/id/15411/s/rindshackfleisch-5110568/"
  ),
  salmon: lidl(
    "ASC Lachsfilet, 3 × 125 g",
    11.99,
    "1/5/158757_PSXX_1",
    "_ignore_category/1/id/14238/s/asc-lachsfilet-portionen-0158757/"
  ),
  tuna: {
    ...lidl("MSC Thon naturel, 150 g drained", 1.29, "1/5/152887_PSXX_1", ""),
    page: "https://sortiment.lidl.ch/it/msc-tonno-al-naturale-0152887"
  },
  lentils: lidl("Linsen, 260 g drained", 1.29, "3/2/32913_PSXX", "id/15468/"),
  bread: coop(
    "Coop Bio Vollkornbrot, 450 g",
    3.95,
    "6866534_200",
    "en/food/bread-baked-goods/bakery/bio-vollkornbrot/p/6866534"
  ),
  wrap: lidl("Tortilla Wraps, 320 g", 1.52, "2/9/29059_PSXX", "_ignore_category/1/id/14203/s/tortilla-wraps-0029059/"),
  rice: lidl(
    "Bio Basmati Reis, 500 g",
    1.99,
    "1/0/1001052_BioBasmatiReisFairtrade_PSXX",
    "id/21226/s/bio-basmati-reis-fairtrade-1001052/category/143/"
  ),
  pasta: lidl("Bio Spaghetti, 500 g", 1.19, "1/2/127393_Vollkorn_PSXX", "id/12433/category/142/"),
  veg: lidl("Gemüsemischung Gartenmix, 1200 g", 4.79, "5/1/5111552_Gartenmix_PSXX", "id/16134/category/124/"),
  salad: coop(
    "Betty Bossi Mischsalat at Coop, 150 g",
    1.95,
    "6715958_001",
    "de/lebensmittel/fruechte-gemuese/salate/geschnittene-salate/betty-bossi-mischsalat/p/6715958"
  ),
  berries: lidl(
    "Beerenmix, 750 g",
    3.79,
    "2/9/29029_Beerenmix_PSXX",
    "_ignore_category/1/id/13367/s/beerenmix-erdbeeren-0029029/"
  ),
  almonds: lidl("Mandeln, 150 g", 2.17, "1/3/130737_PSXX", "_ignore_category/1/id/12623/s/mandeln-0130737/"),
  oil: lidl(
    "Olivenöl extra vergine, 750 ml",
    8.95,
    "6/8/68400_PSXX",
    "id/16078/s/olivenoel-extra-vergine-0068400/category/59/"
  )
} satisfies Record<string, Product>

const byName = new Map(
  Object.values(SHOPS)
    .flat()
    .map((food) => [food.portion.name.toLowerCase(), food])
)

/** What a shop sells under this name, so that food you eat often keeps its photo. */
export const shopFood = (name: string) => byName.get(name.toLowerCase())
