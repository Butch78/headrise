import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import { bust, PLUMB } from "./silhouette.ts"

export const PostureDemoMessage = UiSchema.TaggedEnum({
  MovedSlider: { value: Schema.String }
})

/** How far down the slider counts as slouching. */
const SLIPPED = 45

// Head, neck and shoulder from the side. Only the head and neck move.
const Profile = <M>(h: Html.H<M>, slump: number) => {
  const { ear, paths } = bust(h, slump)
  const slipped = slump >= SLIPPED
  return h.svg
    .class("profile")
    .attrs({
      viewBox: "20 14 370 446",
      role: "img",
      "aria-label": slipped
        ? "A head from the side, with the ear well in front of the shoulder"
        : "A head from the side, with the ear above the shoulder"
    })
    .children(
      ...paths,
      h.path.class("plumb").attr("d", `M${PLUMB} 20 V372`),
      h.path.class("gap", slipped && "on").attr("d", `M${ear.x.toFixed(1)} ${ear.y.toFixed(1)} H${PLUMB}`),
      h.circle.class("ear", slipped && "on").attrs({ cx: ear.x.toFixed(1), cy: ear.y.toFixed(1), r: "11" }),
      h.circle.class("shoulder").attrs({ cx: String(PLUMB), cy: "384", r: "11" }),
      h.svgText
        .class("mark")
        .attrs({ x: (ear.x - 20).toFixed(1), y: (ear.y + 6).toFixed(1), "text-anchor": "end" })
        .children("Ear"),
      h.svgText
        .class("mark")
        .attrs({ x: String(PLUMB + 22), y: "390" })
        .children("Shoulder")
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
        h.p
          .class("lead")
          .children(
            "Headrise checks how you sit through your webcam, about once a minute. Slip, and a soft light around the screen asks you to sit back up."
          ),
        h.div.class("try").children(
          h.label.attr("for", "posture").children("Drag to sit up"),
          h.input
            .id("posture")
            .attrs({ type: "range", min: "0", max: "100", step: "1" })
            .value(String(100 - model.slump))
            .on("input", ({ value }) => PostureDemoMessage.MovedSlider({ value })),
          h.p
            .class("verdict")
            .attr("role", "status")
            .children(slipped ? "Ear in front of shoulder. The glow is on." : "Ear over shoulder. The glow is off.")
        )
      ),
      Profile(h, model.slump)
    )
  }
})
