.pragma library
// The people in the stretch break: silhouettes drawn from a few points, the same ones as on the
// website (site/src/silhouette.ts). `p` runs from 0, at rest, to 1, in the stretch.

const list = [
  { id: "neckTilt", coached: true, title: "Neck tilt", seconds: 20, view: [0, 0, 300], text: "Lower one ear towards its shoulder. Keep both shoulders down." },
  { id: "chinTuck", title: "Chin tuck", seconds: 15, view: [26, 22, 412], text: "Draw your chin straight back. Hold for 3 seconds, let go, repeat." },
  { id: "shoulderRoll", coached: true, title: "Shoulder rolls", seconds: 15, view: [0, 0, 300], text: "Lift your shoulders to your ears, then roll them back and down." },
  { id: "scapula", title: "Shoulder squeeze", seconds: 15, view: [-30, -14, 360], text: "Pull your elbows back and squeeze. Hold for 3 seconds, let go." },
  { id: "chestOpen", coached: true, title: "Chest opener", seconds: 12, view: [-30, -14, 360], text: "Hands behind your head, elbows wide, chest gently up." },
  { id: "reachUp", coached: true, title: "Reach up", seconds: 12, view: [-64, -86, 428], text: "Stretch both arms to the ceiling and breathe in deeply." }
]

/** Height of every picture for a width of 1. */
const ratio = 262 / 300

function shuffled(all) {
  const left = all.slice()
  const out = []
  while (left.length > 0) out.push(left.splice(Math.floor(Math.random() * left.length), 1)[0])
  return out
}

/** Three stretches: two that the camera can coach, then one it cannot, so it can go off early. */
function pick() {
  const coached = shuffled(list.filter((s) => s.coached)), rest = shuffled(list.filter((s) => !s.coached))
  return [coached[0], coached[1], rest[0]]
}

const ease = (x) => {
  const t = Math.min(Math.max(x, 0), 1)
  return t * t * (3 - 2 * t)
}
// Into the stretch, a hold, and out again, within `length` seconds.
const hold = (t, into, out, length) => Math.min(ease(t / into), ease((length - t) / out))

/** Where the figure is `t` seconds into a stretch. */
function pose(id, t, seconds) {
  if (id === "neckTilt") return hold(t % (seconds / 2), 2.5, 1.5, seconds / 2)
  if (id === "shoulderRoll") return (1 - Math.cos(2 * Math.PI * t / 3.75)) / 2
  if (id === "chinTuck" || id === "scapula") return hold(t % 5, 1, 1, 5)
  return hold(t, 2.5, 1.5, seconds)
}

const mix = (a, b, p) => a + (b - a) * p
const mixAll = (from, to, p) => from.map((joint, i) => joint.map((n, k) => mix(n, to[i][k], p)))

const HEAD =
  "M52 66 C78 36 92 -8 82 -48 C70 -102 22 -124 -24 -120 C-64 -117 -92 -92 -96 -58 C-97 -46 -94 -38 -98 -28 " +
  "L-118 6 C-120 14 -110 17 -101 18 L-105 32 C-106 36 -102 39 -98 40 L-102 52 C-102 58 -96 60 -95 64 " +
  "C-98 74 -94 92 -76 94 C-52 96 -30 84 -14 74 Z"
const FACE =
  "M109 74 C109 44 126 28 150 28 C174 28 191 44 191 74 C199 74 200 84 198 92 C196 100 192 102 188 102 " +
  "C183 124 168 140 150 140 C132 140 117 124 112 102 C108 102 104 100 102 92 C100 84 101 74 109 74 Z"
const TORSO =
  "M130 118 L130 150 C130 166 112 170 84 178 C70 182 62 186 58 194 C56 222 72 246 77 276 C80 300 82 320 82 340 " +
  "L218 340 C218 320 220 300 223 276 C228 246 244 222 242 194 C238 186 230 182 216 178 C188 170 170 166 170 150 L170 118 Z"

function fill(ctx, d) {
  ctx.path = d
  ctx.fill()
}

// Neck and shoulders. The neck bends as the head leans.
function shoulders(ctx, lean) {
  const n = (a, b) => mix(a, b, lean).toFixed(1)
  fill(ctx,
    `M${n(130, 117)} ${n(118, 124)} C${n(130, 126)} ${n(130, 138)} 130 ${n(140, 142)} 130 150 ` +
    "C130 166 112 170 84 178 C52 187 40 206 36 330 L264 330 C260 206 248 187 216 178 C188 170 170 166 170 150 " +
    `C170 138 ${n(170, 166)} ${n(128, 126)} ${n(170, 156)} ${n(118, 108)} Z`)
}

// Head, neck and shoulder from the side. `slump` runs from 0, upright, to 100.
function bust(ctx, slump) {
  const x = mix(252, 158, slump / 100), y = mix(150, 186, slump / 100), tilt = mix(0, -9, slump / 100) * Math.PI / 180
  const at = (hx, hy) =>
    `${(x + hx * Math.cos(tilt) - hy * Math.sin(tilt)).toFixed(1)} ${(y + hx * Math.sin(tilt) + hy * Math.cos(tilt)).toFixed(1)}`
  fill(ctx,
    `M128 470 C132 402 158 366 196 344 C216 330 ${at(-34, 104)} ${at(-40, 78)} L${at(56, 40)} ` +
    `C${at(48, 100)} 300 270 322 304 C362 332 380 396 380 470 Z`)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(tilt)
  fill(ctx, HEAD)
  ctx.restore()
}

// Points along a smooth curve through every joint, each [x, y, radius].
function smooth(joints) {
  const at = (i) => joints[Math.min(Math.max(i, 0), joints.length - 1)]
  const out = []
  for (let i = 0; i < joints.length - 1; i++) {
    const last = i === joints.length - 2 ? 10 : 9
    for (let step = 0; step <= last; step++) {
      const t = step / 10
      out.push([0, 1, 2].map((n) => {
        const a = at(i - 1)[n], b = at(i)[n], c = at(i + 1)[n], d = at(i + 2)[n]
        return (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t) / 2
      }))
    }
  }
  return out
}

function limb(ctx, joints) {
  const line = smooth(joints)
  const side = (sign) => line.map(([x, y, r], i) => {
    const [x1, y1] = line[Math.max(i - 1, 0)]
    const [x2, y2] = line[Math.min(i + 1, line.length - 1)]
    const length = Math.hypot(x2 - x1, y2 - y1) || 1
    return [x - sign * r * (y2 - y1) / length, y + sign * r * (x2 - x1) / length]
  })
  ctx.beginPath()
  side(1).concat(side(-1).reverse()).forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))
  ctx.closePath()
  ctx.fill()
  for (const [x, y, r] of [joints[0], joints[joints.length - 1]]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    ctx.fill()
  }
}

function pair(ctx, joints) {
  limb(ctx, joints)
  limb(ctx, joints.map(([x, y, r]) => [300 - x, y, r]))
}

function arrow(ctx, d, x, y, dx, dy) {
  const leg = (turn) => {
    const angle = Math.atan2(dy, dx) + turn
    return `${x - 15 * Math.cos(angle)} ${y - 15 * Math.sin(angle)}`
  }
  ctx.path = `${d} M${leg(0.65)} L${x} ${y} L${leg(-0.65)}`
  ctx.stroke()
}

const ARMS = {
  scapula: [
    [[84, 206, 24], [64, 232, 23], [50, 280, 18], [44, 326, 15]],
    [[82, 204, 24], [58, 226, 24], [34, 276, 18], [16, 322, 15]]
  ],
  chestOpen: [
    [[84, 208, 24], [64, 170, 22], [50, 128, 17], [46, 106, 15], [56, 92, 15], [82, 82, 13], [116, 74, 10]],
    [[84, 208, 24], [48, 168, 21], [16, 124, 16], [12, 102, 14], [32, 92, 15], [72, 82, 13], [116, 74, 10]]
  ],
  reachUp: [
    [[84, 210, 24], [54, 184, 21], [26, 156, 18], [18, 130, 14], [26, 98, 15], [42, 52, 9], [48, 28, 12], [54, 6, 9], [57, -10, 5]],
    [[84, 210, 24], [62, 164, 21], [50, 116, 18], [46, 80, 14], [51, 44, 15], [63, -8, 9], [69, -34, 12], [75, -56, 9], [78, -72, 5]]
  ],
  thumb: [
    [[49, 38, 7], [61, 28, 5], [67, 14, 4]],
    [[70, -24, 7], [82, -34, 5], [88, -48, 4]]
  ]
}

function figure(ctx, id, p) {
  if (id === "neckTilt") {
    shoulders(ctx, p)
    ctx.save()
    ctx.translate(150, 152)
    ctx.rotate(-22 * p * Math.PI / 180)
    ctx.translate(-150, -152)
    fill(ctx, FACE)
    ctx.restore()
  } else if (id === "chinTuck") {
    bust(ctx, 36 * (1 - p))
  } else if (id === "shoulderRoll") {
    ctx.save()
    ctx.translate(0, -20 * p)
    shoulders(ctx, 0)
    ctx.restore()
    fill(ctx, FACE)
  } else {
    fill(ctx, TORSO)
    fill(ctx, FACE)
    pair(ctx, mixAll(ARMS[id][0], ARMS[id][1], p))
    if (id === "reachUp") pair(ctx, mixAll(ARMS.thumb[0], ARMS.thumb[1], p))
  }
}

function arrows(ctx, id, p) {
  if (id === "neckTilt") {
    arrow(ctx, "M184 14 A142 142 0 0 0 82 27", 82, 27, -0.88, 0.48)
  } else if (id === "chinTuck") {
    arrow(ctx, "M40 232 L92 232", 92, 232, 1, 0)
  } else if (id === "shoulderRoll") {
    arrow(ctx, "M18 186 A56 56 0 0 1 80 134", 80, 134, 1, 0.06)
    arrow(ctx, "M282 186 A56 56 0 0 0 220 134", 220, 134, -1, 0.06)
  } else if (id === "scapula") {
    arrow(ctx, "M72 230 L106 230", 106, 230, 1, 0)
    arrow(ctx, "M228 230 L194 230", 194, 230, -1, 0)
  } else if (id === "chestOpen") {
    arrow(ctx, "M42 50 L0 50", 0, 50, -1, 0)
    arrow(ctx, "M258 50 L300 50", 300, 50, 1, 0)
  } else {
    arrow(ctx, "M150 2 L150 -58", 150, -58, 0, -1)
  }
}

/**
 * Paints one stretch. `p` is how far into it the figure is; below 0 is towards the other side.
 * `other` turns the arrows and the target round, for the second side of a stretch.
 * `colors` holds ink and paper, and glow for the arrows and target for the shape to aim for, if wanted.
 */
function draw(ctx, width, id, p, other, colors) {
  const [left, top, across] = list.find((s) => s.id === id).view
  const scale = width / across
  const turned = (turn, paint) => {
    ctx.save()
    if (turn) {
      ctx.translate(300, 0)
      ctx.scale(-1, 1)
    }
    paint()
    ctx.restore()
  }
  ctx.reset()
  ctx.scale(scale, scale)
  ctx.translate(-left, -top)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"

  if (colors.target) {
    ctx.fillStyle = colors.target
    turned(other, () => figure(ctx, id, 1))
  }
  ctx.fillStyle = colors.ink
  turned(p < 0, () => figure(ctx, id, Math.abs(p)))
  if (id === "scapula") {
    const x = 7 * p
    ctx.strokeStyle = colors.paper
    ctx.lineWidth = 4 / scale
    ctx.path = `M${119 + x} 204 C${113 + x} 222 ${116 + x} 240 ${128 + x} 254 M${181 - x} 204 C${187 - x} 222 ${184 - x} 240 ${172 - x} 254`
    ctx.stroke()
  }
  if (colors.glow) {
    ctx.strokeStyle = colors.glow
    ctx.lineWidth = 5 / scale
    turned(other, () => arrows(ctx, id, p))
  }
}
