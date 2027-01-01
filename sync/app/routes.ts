import { Schema } from "effect"
import { Route } from "effect/ui"

import { DayName, PersonId, PhoneChallenge } from "../src/api.ts"

/** A day that is over, to note something you forgot. Without it a page is about today. */
const search = { day: Schema.optional(DayName) }

export const AppRoute = Route.union({
  /** Before version 1.23 the gym was here, and the desktop may still ask for it on a day. */
  Today: Route.make("/", { search }),
  /** Not /gym, where devices send their records. */
  Gym: Route.make("/training", { search }),
  Food: Route.make("/food", { search }),
  Health: Route.make("/health"),
  German: Route.make("/german", { search }),
  Reading: Route.make("/reading", { search }),
  /** With an id, the page of that one person. */
  People: Route.make("/people", { search: { who: Schema.optional(PersonId) } }),
  Chat: Route.make("/chat"),
  /** Leads to the pages that are not in the menu. */
  More: Route.make("/more"),
  /** The cog on every page leads to it. */
  Settings: Route.make("/settings"),
  /** Settings leads to it, and so do a test notification and the Android app. */
  Reminders: Route.make("/reminders"),
  /** Claude sends you here to ask whether it may read. Settings leads to it too. */
  Connect: Route.make("/connect"),
  /** The Android app sends you here to ask whether it may send. Not among the pages at the top. */
  Phone: Route.make("/phone", { search: { challenge: Schema.optional(PhoneChallenge) } }),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
