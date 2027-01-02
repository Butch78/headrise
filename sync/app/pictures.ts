// Where to find the pictures of an exercise: its two ends. See public/exercises/LICENSE.md.
import type { Html } from "effect/ui/html"

export const PICTURES: Readonly<Record<string, string>> = {
  "Bench press": "bench-press",
  "Overhead press": "overhead-press",
  Squat: "squat",
  Deadlift: "deadlift",
  "Sumo deadlift": "sumo-deadlift",
  "Incline bench press": "incline-bench-press",
  "Front squat": "front-squat",
  "Close-grip bench press": "close-grip-bench-press",
  "Romanian deadlift": "romanian-deadlift",
  "Chest-supported row": "chest-supported-row",
  "Lat pulldown": "lat-pulldown",
  "Lateral raise": "lateral-raise",
  "Triceps pushdown": "tricep-pushdown",
  "Calf raise": "calf-raise",
  "Pallof press": "pallof-press",
  "Pull-up or pulldown": "pull-up",
  "Pull-up": "pull-up",
  "Seated cable row": "seated-row",
  "Biceps curl": "bicep-curl",
  "Leg press": "leg-press",
  "Incline curl": "incline-dumbbell-curl",
  "Overhead triceps extension": "overhead-tricep-extension",
  Plank: "plank",
  "One-dumbbell carry": "farmer-carry",
  "Push-ups": "push-up",
  Squats: "bodyweight-squat",
  "Bird dog": "bird-dog",
  "Side plank": "side-plank"
}

/** One that you only hold has a single picture. */
export const picturesOf = (name: string): ReadonlyArray<string> => {
  const file = PICTURES[name]
  if (file === undefined) {
    return []
  }
  return (file === "side-plank" || file === "plank" ? [1] : [1, 2]).map((n) => `/exercises/${file}-${n}.svg`)
}

export const Pictures = <M>(h: Html.H<M>, name: string) => {
  const files = picturesOf(name)
  return (
    files.length > 0 &&
    h.div.class("pictures").children(
      // The name is right next to it, so there is nothing to add for who cannot see them.
      files.map((src) => h.img.key(src).attrs({ src, alt: "", loading: "lazy", width: "512", height: "512" }))
    )
  )
}

/** The licence asks for it wherever the pictures are. */
export const credit = <M>(h: Html.H<M>) =>
  h.p
    .class("soft")
    .children(
      "Pictures: ",
      h.a.attr("href", "https://github.com/bryllim/workout-guide").children("Workout Guide"),
      " by Bryl Lim, after Everkinetic, ",
      h.a.attr("href", "https://creativecommons.org/licenses/by-sa/4.0/").children("CC BY-SA 4.0"),
      ", recoloured."
    )
