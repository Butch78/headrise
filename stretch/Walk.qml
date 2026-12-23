import QtQuick

// Asks you to leave the desk. Getting up is the answer, so nothing has to be clicked. `order` is
// a word for the monitor: when to ask again.
Rectangle {
  id: root

  property int minutes: 0
  signal finished()
  signal order(string word)

  readonly property color ink: "#12302c"

  width: 340
  height: column.implicitHeight + 40
  radius: 20
  color: "#e4ebe8"
  border { width: 1; color: "#a9beb8" }

  Timer { interval: 45000; running: true; onTriggered: root.finished() }

  Column {
    id: column
    x: 20
    y: 20
    width: parent.width - 40
    spacing: 16

    Row {
      width: parent.width
      spacing: 16

      // Someone on their way.
      Canvas {
        width: 72
        height: 88
        onPaint: {
          const ctx = getContext("2d")
          const line = (color, wide, points) => {
            ctx.strokeStyle = color
            ctx.lineWidth = wide
            ctx.beginPath()
            points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
            ctx.stroke()
          }
          ctx.reset()
          ctx.lineCap = "round"
          ctx.lineJoin = "round"
          line(root.ink, 6, [[37, 30], [25, 38], [20, 49]])
          line(root.ink, 8, [[35, 51], [29, 66], [15, 78]])
          line(root.ink, 13, [[38, 30], [35, 48]])
          line(root.ink, 8, [[35, 51], [46, 63], [48, 80], [55, 80]])
          line(root.ink, 6, [[39, 30], [47, 41], [57, 43]])
          ctx.fillStyle = root.ink
          ctx.beginPath()
          ctx.arc(42, 12, 8.5, 0, 2 * Math.PI)
          ctx.fill()
          line("#ff7a1a", 3, [[4, 86], [68, 86]])
        }
      }

      Column {
        width: parent.width - 88
        anchors.verticalCenter: parent.verticalCenter
        spacing: 4
        Words {
          width: parent.width
          text: "Time for a walk"
          color: root.ink
          font { pixelSize: 24; letterSpacing: -0.5; variableAxes: ({ wght: 720 }) }
        }
        Words {
          width: parent.width
          text: (root.minutes >= 10 ? `You have been at your desk for ${root.minutes} minutes. ` : "")
            + "Just get up and go. Five minutes away counts."
        }
      }
    }

    Row {
      width: parent.width
      spacing: 10
      Choice {
        width: (parent.width - 10) / 2
        label: "In 10 minutes"
        onChosen: { root.order("walk-later"); root.finished() }
      }
      Choice {
        width: (parent.width - 10) / 2
        label: "Not now"
        onChosen: { root.order("walk-skip"); root.finished() }
      }
    }
  }
}
