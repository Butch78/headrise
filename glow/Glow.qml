import QtQuick

// A soft light around the inside of the screen, strongest at the edge, with a rounded inner
// shape. Painted once at quarter size and scaled up, so showing it costs almost nothing.
Canvas {
  id: root

  property color tint: "#ff7a1a"
  property real depth: 64
  property real rounding: 8
  property real strength: 0.75
  readonly property real shrink: 4

  // The canvas is small; whoever places it scales it up to the screen.
  smooth: true
  renderStrategy: Canvas.Immediate

  onPaint: {
    const ctx = getContext("2d")
    const w = width, h = height
    const reach = depth / shrink, r = reach + rounding / shrink
    ctx.reset()

    // Full at the edge, easing to nothing. `from` is where the light has faded out.
    const fill = (gradient, from) => {
      for (let i = 0; i <= 8; i++) {
        const level = i / 8
        gradient.addColorStop(from + (1 - from) * level, Qt.rgba(tint.r, tint.g, tint.b, strength * level * level))
      }
      ctx.fillStyle = gradient
    }

    // The four sides, between the corners.
    fill(ctx.createLinearGradient(0, reach, 0, 0), 0)
    ctx.fillRect(r, 0, w - 2 * r, reach)
    fill(ctx.createLinearGradient(0, h - reach, 0, h), 0)
    ctx.fillRect(r, h - reach, w - 2 * r, reach)
    fill(ctx.createLinearGradient(reach, 0, 0, 0), 0)
    ctx.fillRect(0, r, reach, h - 2 * r)
    fill(ctx.createLinearGradient(w - reach, 0, w, 0), 0)
    ctx.fillRect(w - reach, r, reach, h - 2 * r)

    // The corners curve round a point set in from each one.
    for (const [x, y] of [[0, 0], [w - r, 0], [0, h - r], [w - r, h - r]]) {
      const cx = x === 0 ? r : w - r, cy = y === 0 ? r : h - r
      fill(ctx.createRadialGradient(cx, cy, 0, cx, cy, r), (r - reach) / r)
      ctx.fillRect(x, y, r, r)
    }
  }
}
