import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

export const COMMANDS = "git clone https://github.com/Butch78/headrise.git ~/headrise\n~/headrise/install.sh"

export const InstallMessage = UiSchema.TaggedEnum({
  ClickedCopy: {},
  SucceededCopyCommands: {},
  FailedCopyCommands: {}
})

export class CopyCommands extends Command.Service<CopyCommands>()("site/CopyCommands", {
  args: { text: Schema.String },
  success: InstallMessage
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ text }) =>
      Effect.tryPromise({
        try: () => navigator.clipboard.writeText(text),
        catch: () => "refused" as const
      }).pipe(
        Effect.match({
          onSuccess: () => InstallMessage.SucceededCopyCommands(),
          onFailure: () => InstallMessage.FailedCopyCommands()
        })
      )
    )
  )
}

const label = { ready: "Copy commands", copied: "Copied", failed: "Select the text to copy it" } as const

export const Install = Html.component({
  name: "Install",
  model: Schema.Struct({ copy: Schema.Literals(["ready", "copied", "failed"]) }),
  message: InstallMessage
})
  .make({
    init: () => ({ copy: "ready" }),
    update: {
      ClickedCopy: ($) => $.run(CopyCommands.make({ text: COMMANDS })),
      SucceededCopyCommands: ($) => $.evolve({ copy: "copied" }),
      FailedCopyCommands: ($) => $.evolve({ copy: "failed" })
    },
    view: (h, model) =>
      h.section
        .id("install")
        .class("install")
        .children(
          h.h2.children("Install it on Omarchy"),
          h.p.children(
            "You need Omarchy 4, a webcam, Rust, ffmpeg and SQLite. It builds on your machine and adds a seat icon to the bar."
          ),
          h.pre.attr("tabindex", "0").children(h.code.children(COMMANDS)),
          h.button.attr("type", "button").on("click", InstallMessage.ClickedCopy()).children(label[model.copy]),
          h.p.class("later").children("Headrise runs only on Omarchy for now. There is no Mac or Windows version yet.")
        )
  })
  .pipe(Component.provide(CopyCommands.layer))
