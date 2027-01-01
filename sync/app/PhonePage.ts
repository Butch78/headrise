import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { AllowPhone, LookAgain } from "./client.ts"
import { Leave } from "./leave.ts"
import { AppRoute } from "./routes.ts"

/** Back to the Android app, and to no other one. Without the secret that it kept, the code is of no use. */
export const backToApp = (code: string) =>
  `intent://paired?code=${code}#Intent;scheme=headrise;package=cards.fruit.headrise;end`

export const PhoneMessage = UiSchema.TaggedEnum({
  ClickedAllow: { challenge: Schema.String },
  Allowed: { code: Schema.String },
  Failed: { behind: Schema.Boolean }
})

export const PhonePage = Html.component({
  name: "PhonePage",
  /** `challenge` is there when the app sent you. */
  props: Schema.Struct({ challenge: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({ said: Schema.NullOr(Schema.String), trouble: Schema.NullOr(Schema.String) }),
  message: PhoneMessage
}).make({
  init: () => ({ said: null, trouble: null }),
  update: {
    ClickedAllow: ($, { challenge }) =>
      $.set({ said: null, trouble: null }).run(
        AllowPhone.make({ payload: { challenge } }).pipe(
          Command.match({
            onSuccess: ({ code }) => PhoneMessage.Allowed({ code }),
            onFailure: (error) => PhoneMessage.Failed({ behind: error._tag === "Unauthorized" })
          })
        )
      ),
    Allowed: ($, { code }) =>
      $.evolve({ said: "Going back to the app…" }).run(Leave.make({ to: backToApp(code) }).pipe(Command.asNoop)),
    Failed: ($, { behind }) => {
      const told = $.evolve({ trouble: "That did not work. Check your connection and try again." })
      return behind ? told.run(LookAgain.make().pipe(Command.asNoop)) : told
    }
  },
  view: (h, model) => {
    const { challenge } = h.props
    return h.main(
      h.header(h.h1("Connect this phone")),
      h.div
        .class("news")
        .attr("role", "status")
        .children(model.said !== null && h.p(model.said)),
      model.trouble !== null && h.p.class("trouble").attr("role", "alert").children(model.trouble),
      h.div.class("page").children(
        h.section(
          h.h2("What it sends"),
          h.p(
            "The names of the apps that you use and the minutes in each, your steps and sleep, and when you were at the gym. Never what is on your screen, or where you are. Each needs your permission in Android as well."
          ),
          h.p("Its widgets show today's protein, calories and water, and can add water. It sees nothing else.")
        ),
        challenge === null
          ? h.p("Open the Headrise app on your Android phone, and choose Connect there.")
          : h.section(
              h.p("Allow this only if you just chose Connect in the Headrise app yourself."),
              h.button
                .class("main")
                .attr("type", "button")
                .disabled(h.isRunning(AllowPhone) || h.isRunning(Leave))
                .on("click", PhoneMessage.ClickedAllow({ challenge }))
                .children("Connect"),
              h.p(h.a.attr("href", AppRoute.Today.href()).children("Do not connect"))
            )
      )
    )
  }
})
