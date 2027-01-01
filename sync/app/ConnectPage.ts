import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Allow } from "../src/api.ts"
import { AllowClaude, LookAgain, ReadClaude, StopClaude, UndoClaude } from "./client.ts"
import { Leave } from "./leave.ts"
import { shown, toSettings } from "./parts.ts"
import { AppRoute } from "./routes.ts"

export const ConnectMessage = UiSchema.TaggedEnum({
  ClickedAllow: { asked: Allow },
  Allowed: { to: Schema.String },
  ClickedStop: {},
  ClickedUndo: { id: Schema.String },
  Undone: {},
  Stopped: {},
  Failed: { behind: Schema.Boolean }
})

const failed = (error: { readonly _tag: string }) => ConnectMessage.Failed({ behind: error._tag === "Unauthorized" })

export const ConnectPage = Html.component({
  name: "ConnectPage",
  /** `asked` is there when Claude sent you, and null when you came to look. */
  props: Schema.Struct({ asked: Schema.NullOr(Allow), address: Schema.String }),
  model: Schema.Struct({ said: Schema.NullOr(Schema.String), trouble: Schema.NullOr(Schema.String) }),
  message: ConnectMessage,
  queries: { claude: { query: ReadClaude, args: () => ({}) } }
}).make({
  init: () => ({ said: null, trouble: null }),
  update: {
    ClickedAllow: ($, { asked }) =>
      $.set({ said: null, trouble: null }).run(
        AllowClaude.make({ payload: asked }).pipe(
          Command.match({ onSuccess: ({ to }) => ConnectMessage.Allowed({ to }), onFailure: failed })
        )
      ),
    Allowed: ($, { to }) => $.evolve({ said: "Going back to Claude…" }).run(Leave.make({ to }).pipe(Command.asNoop)),
    ClickedStop: ($) =>
      $.set({ said: null, trouble: null }).run(
        StopClaude.make().pipe(Command.match({ onSuccess: () => ConnectMessage.Stopped(), onFailure: failed }))
      ),
    ClickedUndo: ($, { id }) =>
      $.set({ said: null, trouble: null }).run(
        UndoClaude.make({ payload: { id } }).pipe(
          Command.match({ onSuccess: () => ConnectMessage.Undone(), onFailure: failed })
        )
      ),
    Undone: ($) => $.evolve({ said: "Taken back." }),
    Stopped: ($) => $.evolve({ said: "Disconnected. Claude can no longer read anything here." }),
    Failed: ($, { behind }) => {
      const told = $.evolve({ trouble: "That did not work. Check your connection and try again." })
      return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
    }
  },
  view: (h, model) => {
    const { asked, address } = h.props
    const busy = h.isRunning(AllowClaude) || h.isRunning(StopClaude) || h.isRunning(UndoClaude) || h.isRunning(Leave)
    const may = h.section(
      h.h2("What it can read"),
      h.p(
        "Food, weight, water, your watch's days, gym and when you were there, sleep, morning routine, German, reading, posture, and the apps you used on your phone with their minutes. What it looks up goes to Anthropic, as part of your chat."
      ),
      h.p("It cannot see People or anything about money.")
    )
    const mayAdd = h.section(
      h.h2("What it can add"),
      h.p(
        "Food, water, weight, sleep and pages you read, when you ask it to. Each is marked as Claude's, and it can take back only those. It cannot change or remove what you noted yourself."
      )
    )
    const allow = (asked: Allow, words: string, main: boolean) =>
      h.button
        .class(main ? "main" : "")
        .attr("type", "button")
        .disabled(busy)
        .on("click", ConnectMessage.ClickedAllow({ asked }))
        .children(words)
    return h.main(
      h.header(
        asked === null && toSettings(h),
        h.h1(
          asked === null
            ? "Claude in your chats"
            : asked.add
              ? "Claude wants to read and add"
              : "Claude wants to read Headrise"
        )
      ),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      asked === null
        ? AsyncResult.match(h.queries.claude, {
            onInitial: () => h.p.class("soft").children("Loading…"),
            onFailure: () =>
              h.p.class("trouble").attr("role", "alert").children("There is no connection. Load the page again."),
            onSuccess: ({ value }) =>
              h.div.class("page").children(
                value.connected
                  ? h.section(
                      h.h2("Connected"),
                      h.p(
                        value.adds
                          ? "Claude can look things up here and add entries when you ask it to."
                          : "Claude can look things up here. It cannot add anything yet: ask it to note something, and it brings you here to allow that."
                      ),
                      h.button
                        .attr("type", "button")
                        .disabled(busy)
                        .on("click", ConnectMessage.ClickedStop())
                        .children("Disconnect")
                    )
                  : h.section(
                      h.h2("Not connected"),
                      h.p("In Claude's settings, under Connectors, add a custom connector with this address:"),
                      h.p(h.strong(`https://${address}/mcp`)),
                      h.p.class("soft").children("Claude then brings you back here to allow it.")
                    ),
                value.added.length > 0 &&
                  h.section(
                    h.h2("What Claude added"),
                    h.ul.class("sessions eaten").children(
                      value.added.map(({ id, day, what }) =>
                        h.li.key(id).children(
                          h.span(what),
                          h.span(shown(day)),
                          h.button
                            .attrs({ type: "button", "aria-label": `Take back ${what}` })
                            .disabled(busy)
                            .on("click", ConnectMessage.ClickedUndo({ id }))
                            .children("×")
                        )
                      )
                    )
                  ),
                may,
                value.adds && mayAdd
              )
          })
        : h.div
            .class("page")
            .children(
              may,
              asked.add && mayAdd,
              h.section(
                h.p(
                  "Allow this only if you just came from Claude yourself. You go back to ",
                  h.strong("claude.ai"),
                  "."
                ),
                allow(asked, asked.add ? "Allow reading and adding" : "Allow", true),
                asked.add && allow({ ...asked, add: false }, "Allow only reading", false),
                h.p(h.a.attr("href", AppRoute.Today.href()).children("Do not allow"))
              )
            )
    )
  }
})
