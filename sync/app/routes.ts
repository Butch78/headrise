import { Schema } from "effect"
import { Route } from "effect/ui"
import { DayName } from "../src/api.ts"

/** A day that is over, to note something you forgot. Without it a page is about today. */
const search = { day: Schema.optional(DayName) }

export const AppRoute = Route.union({
  Gym: Route.make("/", { search }),
  Food: Route.make("/food", { search }),
  Health: Route.make("/health"),
  German: Route.make("/german", { search }),
  Reading: Route.make("/reading", { search }),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
