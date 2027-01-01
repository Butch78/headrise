import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { Allow } from "../src/api.ts"
import { AllowClaude, LookAgain, ReadClaude, StopClaude } from "./client.ts"
import { Leave } from "./leave.ts"
import { AppRoute } from "./routes.ts"

export const ConnectMessage = UiSchema.TaggedEnum({
  ClickedAllow: { asked: Allow },
  Allowed: { to: Schema.String },
  ClickedStop: {},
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
    Stopped: ($) => $.evolve({ said: "Disconnected. Claude can no longer read anything here." }),
    Failed: ($, { behind }) => {
      const told = $.evolve({ trouble: "That did not work. Check your connection and try again." })
      return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
    }
  },
  view: (h, model) => {
    const { asked, address } = h.props
    const busy = h.isRunning(AllowClaude) || h.isRunning(StopClaude) || h.isRunning(Leave)
    const may = h.section(
      h.h2("What it can read"),
      h.p(
        "Food, weight, water, your watch's days, gym, sleep, morning routine, German, reading and posture. What it looks up goes to Anthropic, as part of your chat."
      ),
      h.p("It cannot change anything, and it cannot see People or anything about money.")
    )
    return h.main(
      h.header(h.h1(asked === null ? "Let Claude read" : "Claude wants to read Headrise")),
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
              h.div
                .class("page")
                .children(
                  value.connected
                    ? h.section(
                        h.h2("Connected"),
                        h.p("Claude can look things up here when you ask it something."),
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
                  may
                )
          })
        : h.div
            .class("page")
            .children(
              may,
              h.section(
                h.p(
                  "Allow this only if you just added Headrise in Claude yourself. You go back to ",
                  h.strong("claude.ai"),
                  "."
                ),
                h.button
                  .class("main")
                  .attr("type", "button")
                  .disabled(busy)
                  .on("click", ConnectMessage.ClickedAllow({ asked }))
                  .children("Allow"),
                h.p(h.a.attr("href", AppRoute.Today.href()).children("Do not allow"))
              )
            )
    )
  }
})
