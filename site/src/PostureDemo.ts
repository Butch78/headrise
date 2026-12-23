import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

export const PostureDemoMessage = UiSchema.TaggedEnum({
  MovedSlider: { value: Schema.String }
})

/** How far down the slider counts as slouching. */
const SLIPPED = 45

const between = (from: number, to: number, slump: number) => (from + (to - from) * slump / 100).toFixed(1)

// Someone at a desk, from the side. Only the upper body moves.
const Sitter = <M>(h: Html.H<M>, slump: number) => {
  const at = (from: number, to: number) => between(from, to, slump)
  const shoulder = `${at(268, 222)} ${at(196, 226)}`
  const arm = `M${at(266, 224)} ${at(212, 240)} L${at(238, 196)} ${at(282, 288)} L136 272`
  const head = { cx: at(256, 158), cy: at(112, 168), r: "40" }
  return h.svg.class("sitter").attrs({
    viewBox: "0 0 420 450",
    role: "img",
    "aria-label": slump >= SLIPPED ? "A person slouching towards their desk" : "A person sitting upright at their desk"
  }).children(
    h.path.class("chair").attr("d", "M326 362 V150 M210 372 H330 M270 372 V428 M222 430 H318"),
    h.path.class("rest").attr("d", "M326 88 V128"),
    h.path.class("desk").attr("d", "M24 292 H176 M52 292 V430"),
    h.circle.class("learned").attrs({ cx: "256", cy: "112", r: "47" }),
    h.path.class("body").attr("d", `M280 340 Q${at(292, 330)} ${at(268, 262)} ${shoulder}`),
    h.path.class("neck").attr("d", `M${shoulder} L${head.cx} ${head.cy}`),
    h.path.class("leg").attr("d", "M280 340 H164 V424 H140"),
    h.path.class("arm-edge").attr("d", arm),
    h.path.class("arm").attr("d", arm),
    h.circle.class("head").attrs(head)
  )
}

export const PostureDemo = Html.component({
  name: "PostureDemo",
  model: Schema.Struct({ slump: Schema.Number }),
  message: PostureDemoMessage
}).make({
  init: () => ({ slump: 80 }),
  update: {
    MovedSlider: ($, { value }) => $.evolve({ slump: 100 - Number(value) })
  },
  view: (h, model) => {
    const slipped = model.slump >= SLIPPED
    return h.section.class("demo").children(
      h.div.class("glow", slipped && "on").attr("aria-hidden", "true"),
      h.div.class("pitch").children(
        h.h1.children("Your screen glows when you slouch"),
        h.p.class("lead").children(
          "Headrise checks how you sit through your webcam, about once a minute. Slip, and a soft light around the screen asks you to sit back up."
        ),
        h.div.class("try").children(
          h.label.attr("for", "posture").children("Drag to sit up"),
          h.input.id("posture").attrs({ type: "range", min: "0", max: "100", step: "1" })
            .value(String(100 - model.slump))
            .on("input", ({ value }) => PostureDemoMessage.MovedSlider({ value })),
          h.p.class("verdict").attr("role", "status").children(
            slipped ? "Slouching. The glow is on." : "Sitting well. The glow is off."
          )
        )
      ),
      Sitter(h, model.slump)
    )
  }
})
