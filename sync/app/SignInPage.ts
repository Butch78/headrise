import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { SignIn } from "./client.ts"

export const SignInMessage = UiSchema.TaggedEnum({
  UpdatedCode: { code: Schema.String },
  SubmittedCode: {},
  SucceededSignIn: {},
  FailedSignIn: { reason: Schema.String }
})

const enter = (code: string) =>
  SignIn.make({ payload: { code } }).pipe(
    Command.match({
      onSuccess: () => SignInMessage.SucceededSignIn(),
      onFailure: (error) =>
        SignInMessage.FailedSignIn({
          reason:
            error._tag === "Forbidden"
              ? "That code is wrong, used or too old. Get a new one."
              : "There is no connection. Try again."
        })
    })
  )

export const SignInPage = Html.component({
  name: "SignInPage",
  /** The code from the address, if the page was opened with one. */
  props: Schema.Struct({ initialCode: Schema.String }),
  model: Schema.Struct({ code: Schema.String, trouble: Schema.NullOr(Schema.String) }),
  message: SignInMessage
}).make({
  init: ($) => {
    const start = $.set({ code: $.props.initialCode, trouble: null })
    return $.props.initialCode === "" ? start : start.run(enter($.props.initialCode))
  },
  update: {
    UpdatedCode: ($, { code }) => $.evolve({ code, trouble: null }),
    SubmittedCode: ($) => ($.model.code.trim() === "" ? $.model : $.evolve({ trouble: null }).run(enter($.model.code))),
    SucceededSignIn: ($) => $.evolve({ code: "" }),
    FailedSignIn: ($, { reason }) => $.evolve({ trouble: reason })
  },
  view: (h, model) =>
    h.main.class("door").children(
      h.h1("Sign in to Headrise"),
      h.p("On your computer, run ", h.code("sync/app.sh"), " in the Headrise folder. It shows a code that works once."),
      h.form.on("submit", SignInMessage.SubmittedCode()).children(
        h.label.attr("for", "code").children("Code"),
        h.input
          .id("code")
          .attrs({
            autocomplete: "one-time-code",
            autocapitalize: "characters",
            spellcheck: "false",
            placeholder: "XXXX-XXXX",
            "aria-describedby": "trouble"
          })
          .value(model.code)
          .on("input", ({ value }) => SignInMessage.UpdatedCode({ code: value })),
        h.button
          .class("main")
          .attr("type", "submit")
          .disabled(h.isRunning(SignIn))
          .children(h.isRunning(SignIn) ? "Signing in…" : "Sign in"),
        h.p.id("trouble").class("trouble").attr("role", "alert").children(model.trouble)
      )
    )
})
