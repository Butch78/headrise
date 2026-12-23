import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

export const PostureDemoMessage = UiSchema.TaggedEnum({
  MovedSlider: { value: Schema.String }
})

/** How far down the slider counts as slouching. */
const SLIPPED = 45

/** Where the ear is when the head is balanced, straight above the shoulder. */
const PLUMB = 252

/** A head in profile, facing left, drawn around the ear at 0,0. */
const HEAD =
  "M52 66 C78 36 92 -8 82 -48 C70 -102 22 -124 -24 -120 C-64 -117 -92 -92 -96 -58 C-97 -46 -94 -38 -98 -28 " +
  "L-118 6 C-120 14 -110 17 -101 18 L-105 32 C-106 36 -102 39 -98 40 L-102 52 C-102 58 -96 60 -95 64 " +
  "C-98 74 -94 92 -76 94 C-52 96 -30 84 -14 74 Z"

// Head, neck and shoulder from the side. Only the head and neck move.
const Profile = <M>(h: Html.H<M>, slump: number) => {
  const between = (from: number, to: number) => from + (to - from) * slump / 100
  const ear = { x: between(PLUMB, 158), y: between(150, 186) }
  const tilt = between(0, -9)
  // A point given relative to the ear, after the head has moved and tilted.
  const onHead = (x: number, y: number) => {
    const angle = tilt * Math.PI / 180
    return [
      ear.x + x * Math.cos(angle) - y * Math.sin(angle),
      ear.y + x * Math.sin(angle) + y * Math.cos(angle)
    ].map((n) => n.toFixed(1)).join(" ")
  }
  const slipped = slump >= SLIPPED
  return h.svg.class("profile").attrs({
    viewBox: "20 14 370 446",
    role: "img",
    "aria-label": slipped
      ? "A head from the side, with the ear well in front of the shoulder"
      : "A head from the side, with the ear above the shoulder"
  }).children(
    h.path.class("skin").attr(
      "d",
      `M128 470 C132 402 158 366 196 344 C216 330 ${onHead(-34, 104)} ${onHead(-40, 78)} ` +
        `L${onHead(56, 40)} C${onHead(48, 100)} 300 270 322 304 C362 332 380 396 380 470 Z`
    ),
    h.path.class("skin").attrs({ d: HEAD, transform: `translate(${ear.x.toFixed(1)} ${ear.y.toFixed(1)}) rotate(${tilt.toFixed(1)})` }),
    h.path.class("plumb").attr("d", `M${PLUMB} 20 V372`),
    h.path.class("gap", slipped && "on").attr("d", `M${ear.x.toFixed(1)} ${ear.y.toFixed(1)} H${PLUMB}`),
    h.circle.class("ear", slipped && "on").attrs({ cx: ear.x.toFixed(1), cy: ear.y.toFixed(1), r: "11" }),
    h.circle.class("shoulder").attrs({ cx: String(PLUMB), cy: "384", r: "11" }),
    h.svgText.class("mark").attrs({ x: (ear.x - 20).toFixed(1), y: (ear.y + 6).toFixed(1), "text-anchor": "end" }).children("Ear"),
    h.svgText.class("mark").attrs({ x: String(PLUMB + 22), y: "390" }).children("Shoulder")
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
            slipped ? "Ear in front of shoulder. The glow is on." : "Ear over shoulder. The glow is off."
          )
        )
      ),
      Profile(h, model.slump)
    )
  }
})
