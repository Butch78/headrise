import type { Html } from "effect/ui/html"

/** Where the ear is when the head is balanced, straight above the shoulder. */
export const PLUMB = 252

/** A head in profile, facing left, drawn around the ear at 0,0. */
const HEAD =
  "M52 66 C78 36 92 -8 82 -48 C70 -102 22 -124 -24 -120 C-64 -117 -92 -92 -96 -58 C-97 -46 -94 -38 -98 -28 " +
  "L-118 6 C-120 14 -110 17 -101 18 L-105 32 C-106 36 -102 39 -98 40 L-102 52 C-102 58 -96 60 -95 64 " +
  "C-98 74 -94 92 -76 94 C-52 96 -30 84 -14 74 Z"

/** Head, neck and shoulder from the side. `slump` runs from 0, upright, to 100. */
export const bust = <M>(h: Html.H<M>, slump: number) => {
  const between = (from: number, to: number) => from + ((to - from) * slump) / 100
  const ear = { x: between(PLUMB, 158), y: between(150, 186) }
  const tilt = between(0, -9)
  // A point given relative to the ear, after the head has moved and tilted.
  const onHead = (x: number, y: number) => {
    const angle = (tilt * Math.PI) / 180
    return [ear.x + x * Math.cos(angle) - y * Math.sin(angle), ear.y + x * Math.sin(angle) + y * Math.cos(angle)]
      .map((n) => n.toFixed(1))
      .join(" ")
  }
  return {
    ear,
    paths: [
      h.path
        .class("skin")
        .attr(
          "d",
          `M128 470 C132 402 158 366 196 344 C216 330 ${onHead(-34, 104)} ${onHead(-40, 78)} ` +
            `L${onHead(56, 40)} C${onHead(48, 100)} 300 270 322 304 C362 332 380 396 380 470 Z`
        ),
      h.path.class("skin").attrs({
        d: HEAD,
        transform: `translate(${ear.x.toFixed(1)} ${ear.y.toFixed(1)}) rotate(${tilt.toFixed(1)})`
      })
    ]
  }
}

/** A head from the front or back, centred on x = 150. */
export const face = <M>(h: Html.H<M>) =>
  h.path
    .class("skin")
    .attr(
      "d",
      "M109 74 C109 44 126 28 150 28 C174 28 191 44 191 74 C199 74 200 84 198 92 C196 100 192 102 188 102 " +
        "C183 124 168 140 150 140 C132 140 117 124 112 102 C108 102 104 100 102 92 C100 84 101 74 109 74 Z"
    )

const NECK = { left: "M130 118 V150", right: "V118" }

/** How far `face` leans in a neck tilt, and the neck that bends to meet it. */
export const TILT = {
  transform: "rotate(-22 150 152)",
  neck: { left: "M117 124 C126 138 130 142 130 150", right: "C170 138 166 126 156 108" }
}

/** Neck and shoulders to go with `face`. */
export const shoulders = <M>(h: Html.H<M>, neck = NECK) =>
  h.path
    .class("skin")
    .attr(
      "d",
      `${neck.left} C130 166 112 170 84 178 C52 187 40 206 36 300 H264 C260 206 248 187 216 178 C188 170 170 166 170 150 ${neck.right} Z`
    )

/** Neck, shoulders and chest without the arms, for figures that draw their own. */
export const torso = <M>(h: Html.H<M>) =>
  h.path
    .class("skin")
    .attr(
      "d",
      "M130 118 V150 C130 166 112 170 84 178 C70 182 62 186 58 194 C56 222 72 246 77 276 C80 300 82 320 82 340 " +
        "H218 C218 320 220 300 223 276 C228 246 244 222 242 194 C238 186 230 182 216 178 C188 170 170 166 170 150 V118 Z"
    )

type Joint = readonly [x: number, y: number, radius: number]

/** The joint at `i`, or the last one on that side. */
const near = (joints: ReadonlyArray<Joint>, i: number): Joint =>
  joints[Math.min(Math.max(i, 0), joints.length - 1)] ?? [0, 0, 0]

/** Points along a smooth curve (Catmull-Rom) that passes through every joint. */
const smooth = (joints: ReadonlyArray<Joint>): ReadonlyArray<Joint> => {
  const at = (i: number) => near(joints, i)
  const steps = 10
  return joints.slice(1).flatMap((_, i) =>
    Array.from({ length: steps + (i === joints.length - 2 ? 1 : 0) }, (_, step): Joint => {
      const t = step / steps
      const axis = (n: 0 | 1 | 2) => {
        const [a, b, c, d] = [at(i - 1)[n], at(i)[n], at(i + 1)[n], at(i + 2)[n]]
        return (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3) / 2
      }
      return [axis(0), axis(1), axis(2)]
    })
  )
}

// An arm or a thumb: the outline either side of a curve through its joints, with round ends.
const limb = <M>(h: Html.H<M>, joints: ReadonlyArray<Joint>) => {
  const line = smooth(joints)
  const side = (sign: 1 | -1) =>
    line.map(([x, y, r], i) => {
      const [x1, y1] = near(line, i - 1)
      const [x2, y2] = near(line, i + 1)
      const length = Math.hypot(x2 - x1, y2 - y1)
      return `${(x - (sign * r * (y2 - y1)) / length).toFixed(1)} ${(y + (sign * r * (x2 - x1)) / length).toFixed(1)}`
    })
  const ends = [near(joints, 0), near(joints, joints.length)]
  return [
    h.path.class("skin").attr("d", `M${[...side(1), ...side(-1).toReversed()].join(" L")} Z`),
    ...ends.map(([x, y, r]) => h.circle.class("skin").attrs({ cx: String(x), cy: String(y), r: String(r) }))
  ]
}

/** The same limbs on both sides of the body. They are given for the left of the picture. */
export const pair = <M>(h: Html.H<M>, ...limbs: ReadonlyArray<ReadonlyArray<Joint>>) =>
  [limbs, limbs.map((joints) => joints.map(([x, y, r]): Joint => [300 - x, y, r]))]
    .flat()
    .flatMap((joints) => limb(h, joints))

/** A line showing a movement, with its arrowhead at the end pointing along `dx, dy`. */
export const arrow = <M>(
  h: Html.H<M>,
  d: string,
  [x, y]: readonly [number, number],
  [dx, dy]: readonly [number, number]
) => {
  const leg = (turn: number) => {
    const angle = Math.atan2(dy, dx) + turn
    return `${(x - 15 * Math.cos(angle)).toFixed(1)} ${(y - 15 * Math.sin(angle)).toFixed(1)}`
  }
  return h.path.class("move").attr("d", `${d} M${leg(0.65)} L${x} ${y} L${leg(-0.65)}`)
}
