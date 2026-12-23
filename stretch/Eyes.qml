import QtQuick

// A rest for the eyes: 20 seconds that only run while you look away from the screen. It needs no
// click, and goes away by itself if you carry on working. The same lines to and from the coach as
// in Card.qml; without the camera, a clock counts.
Rectangle {
  id: root

  readonly property int seconds: 20
  property string phase: "wait"
  /** "" until the coach has answered, then "live" or "clock". */
  property string lead: ""
  property var live: ({})
  property real clock: 0
  signal finished()
  signal order(string line)
  signal chime()

  readonly property color ink: "#12302c"
  readonly property color soft: "#48625d"
  readonly property color paper: "#e4ebe8"
  readonly property color line: "#a9beb8"
  readonly property color glow: "#ff7a1a"

  readonly property bool watched: phase === "wait" && lead === "live"
  readonly property bool resting: phase === "wait" && (watched ? live.good === true : lead === "clock")
  readonly property real part: phase === "done" ? 1 : watched ? live.progress : clock / seconds

  function byTheClock() {
    if (phase !== "wait" || lead === "clock") return
    // Carry on from where the camera got to.
    clock = watched ? live.progress * seconds : 0
    lead = "clock"
    countdown.restart()
  }
  function end() {
    if (phase === "done") return
    phase = "done"
    chime()
  }
  function hear(line) {
    let said
    try {
      said = JSON.parse(line)
    } catch (e) {
      return
    }
    if (said.camera !== undefined) {
      if (lead === "" && !said.over) order("start lookAway")
    } else if (said.guided) {
      byTheClock()
    } else if (said.live && phase === "wait" && lead !== "clock") {
      live = said
      lead = "live"
      if (said.done) end()
    }
  }

  width: 340
  height: column.implicitHeight + 40
  radius: 20
  color: paper
  border { width: 1; color: line }

  FontLoader { id: face; source: "SchibstedGrotesk.woff2" }

  component Words: Text {
    textFormat: Text.PlainText
    wrapMode: Text.WordWrap
    color: root.soft
    font { family: face.name; pixelSize: 16; variableAxes: ({ wght: 400 }) }
  }
  component Choice: Rectangle {
    id: choice
    property alias label: words.text
    signal chosen()
    height: 40
    radius: 10
    color: area.containsMouse ? "#d3dfda" : "transparent"
    border { width: 2; color: root.line }
    Words {
      id: words
      anchors.centerIn: parent
      color: root.ink
      font.variableAxes: ({ wght: 650 })
    }
    MouseArea { id: area; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: choice.chosen() }
  }

  NumberAnimation {
    id: countdown
    target: root
    property: "clock"
    to: root.seconds
    duration: (root.seconds - root.clock) * 1000
    onFinished: {
      root.order("finished lookAway")
      root.end()
    }
  }
  // The camera did not answer.
  Timer { interval: 8000; running: root.lead === ""; onTriggered: root.byTheClock() }
  // You are busy. Another one comes later.
  Timer { interval: 40000; running: root.phase === "wait" && !root.resting; onTriggered: root.finished() }
  Timer { interval: 4000; running: root.phase === "done"; onTriggered: root.finished() }

  Column {
    id: column
    x: 20
    y: 20
    width: parent.width - 40
    spacing: 16

    Row {
      width: parent.width
      spacing: 16

      Canvas {
        id: ring
        readonly property real part: root.part
        width: 72
        height: 72
        onPartChanged: requestPaint()
        onPaint: {
          const ctx = getContext("2d"), c = width / 2, r = c - 4
          ctx.reset()
          ctx.lineWidth = 6
          ctx.lineCap = "round"
          ctx.strokeStyle = root.line
          ctx.beginPath()
          ctx.arc(c, c, r, 0, 2 * Math.PI)
          ctx.stroke()
          if (part <= 0) return
          ctx.strokeStyle = root.glow
          ctx.beginPath()
          ctx.arc(c, c, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(part, 1))
          ctx.stroke()
        }
        Words {
          anchors.centerIn: parent
          text: root.phase === "done" ? "✓" : Math.ceil(root.seconds * (1 - root.part) - 0.001)
          color: root.ink
          font { pixelSize: 26; variableAxes: ({ wght: 720 }) }
        }
      }

      Column {
        width: parent.width - 88
        anchors.verticalCenter: parent.verticalCenter
        spacing: 4
        Words {
          width: parent.width
          text: root.phase === "done" ? "Welcome back" : "Look away"
          color: root.ink
          font { pixelSize: 24; letterSpacing: -0.5; variableAxes: ({ wght: 720 }) }
        }
        Words {
          width: parent.width
          text: root.phase === "done" ? "Your eyes had a rest."
            : root.watched && root.live.tip ? root.live.tip
            : "Turn your head to something far off. A sound tells you when to come back."
        }
      }
    }

    Row {
      width: parent.width
      spacing: 10
      visible: root.phase !== "done"
      Choice {
        width: root.lead === "clock" ? 0 : (parent.width - 10) / 2
        visible: root.lead !== "clock"
        label: "Just count"
        onChosen: {
          root.order("skip")
          root.byTheClock()
        }
      }
      Choice {
        width: root.lead === "clock" ? parent.width : (parent.width - 10) / 2
        label: "Not now"
        onChosen: root.finished()
      }
    }

    Row {
      spacing: 7
      visible: root.watched
      Rectangle { anchors.verticalCenter: parent.verticalCenter; width: 9; height: 9; radius: 5; color: root.glow }
      Words { text: "Camera on, no pictures kept"; font.pixelSize: 14 }
    }
  }
}
