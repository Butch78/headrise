import type { Html } from "effect/ui/html"

import { AppRoute } from "./routes.ts"

/** The pages that you need less often, in the order of the list. */
const PAGES = [
  ["Health", "Steps, heart rate, and time on your phone"],
  ["Reading", "Your book, and last night's pages"],
  ["People", "Birthdays, and who to get in touch with"],
  ["Chat", "Ask about your days"],
  ["Settings", "Goals, reminders, sounds and devices"]
] as const

export const MorePage = <M>(h: Html.H<M>) =>
  h.main(
    h.header(h.h1("More")),
    h.ul
      .class("rows")
      .children(
        PAGES.map(([page, about]) =>
          h.li
            .key(page)
            .children(
              h.a.attr("href", AppRoute[page].href()).children(h.strong(page), h.span.class("soft").children(about))
            )
        )
      )
  )
