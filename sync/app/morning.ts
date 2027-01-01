// The morning, one step after the other, from getting up to going out.

/** Minutes after midnight. The steps count from here. */
export const UP = 7 * 60
/** The hours between which the list is open and comes first. */
export const OPEN = [4, 12] as const
/** The first glass, in ml. */
export const GLASS = 500

export const STEPS = [
  { step: "weight", after: 0, what: "Weigh yourself", how: "Before you drink anything" },
  { step: "water", after: 0, what: "Drink a big glass of water", how: `Adds ${GLASS} ml to your water` },
  { step: "exercises", after: 5, what: "Do the exercises", how: "Ten easy minutes, shown below" },
  { step: "shower", after: 15, what: "Shower and skincare", how: null },
  { step: "breakfast", after: 30, what: "Breakfast and creatine", how: "With plenty of protein" },
  { step: "german", after: 40, what: "Ten minutes of German", how: "Your Anki cards" },
  { step: "ready", after: 50, what: "Get dressed and go", how: null }
] as const
export type Step = (typeof STEPS)[number]["step"]

/** Such as 7:05. */
export const timeOf = (after: number, up: number = UP) =>
  `${Math.floor((up + after) / 60)}:${String((up + after) % 60).padStart(2, "0")}`

export const isOpen = (hour: number) => hour >= OPEN[0] && hour < OPEN[1]
