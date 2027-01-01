// Everyday food, for before you have habits here. Usual amounts for one portion, rounded.
import type { Portion } from "../src/api.ts"

const portion = (name: string, protein: number, kcal: number): Portion => ({ name, protein, kcal })

export const COMMON: ReadonlyArray<Portion> = [
  portion("Egg", 6, 70),
  portion("Chicken breast, cooked, 100 g", 31, 165),
  portion("Salmon, cooked, 120 g", 26, 245),
  portion("Tuna, one tin, 100 g", 25, 115),
  portion("Greek yoghurt, 150 g", 14, 145),
  portion("Cottage cheese, 100 g", 11, 98),
  portion("Milk, 250 ml", 8.5, 160),
  portion("Protein powder, 30 g", 24, 120),
  portion("Tofu, firm, 100 g", 14, 140),
  portion("Lentils, cooked, 150 g", 13.5, 175),
  portion("Oats, 60 g", 8, 230),
  portion("Bread, one slice", 4, 100),
  portion("Rice, cooked, 150 g", 4, 195),
  portion("Almonds, 30 g", 6, 175)
]

export const COFFEE: ReadonlyArray<Portion> = [
  // An estimate with 200 ml of whole milk and no sugar.
  portion("Iced coffee with milk", 6.6, 130),
  // From the labels, with their photos among Coop's food.
  portion("Emmi Caffè Latte High Protein, Big, 370 ml", 28.5, 204),
  portion("Emmi Caffè Latte Cappuccino, large, 370 ml", 11.1, 222)
]

/** Dinners worth having again, for one person. Estimates from the usual values of what goes in. */
export const HOME: ReadonlyArray<Portion> = [
  // 147 g of lean beef, 3 eggs, 300 g of potatoes and 2 teaspoons of oil.
  portion("Steak, 3 eggs and 2 potatoes", 58, 710),
  // 250 g of Emmi's quark at 58 kcal and 11 g, from Open Food Facts, and 125 g of blueberries.
  portion("Magerquark, 250 g, with blueberries", 28.5, 205)
]
