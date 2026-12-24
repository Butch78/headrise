import { Route } from "effect/ui"

export const AppRoute = Route.union({
  Gym: Route.make("/"),
  Food: Route.make("/food"),
  Health: Route.make("/health"),
  German: Route.make("/german"),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
