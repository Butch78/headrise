import { Route } from "effect/ui"

export const AppRoute = Route.union({
  Gym: Route.make("/"),
  Food: Route.make("/food"),
  Health: Route.make("/health"),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
