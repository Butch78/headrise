import QtQuick
import "figures.js" as Figures

// A stretch break: an invitation, a few stretches with a countdown, and a word at the end.
// Plain Qt Quick, so it can be drawn without a desktop. shell.qml puts it on the screen.
Rectangle {
  id: root

  /** Skips the invitation, for a break you asked for. */
  property bool now: false
  property var stretches: Figures.pick(3)
  property string phase: now ? "stretch" : "invite"
  property int step: 0
  /** Seconds into the current stretch. */
  property real clock: 0
  signal finished()

  readonly property color ink: "#12302c"
  readonly property color soft: "#48625d"
  readonly property color paper: "#e4ebe8"
  readonly property color line: "#a9beb8"
  readonly property color glow: "#ff7a1a"

  readonly property var current: stretches[Math.min(step, stretches.length - 1)]
  readonly property bool stretching: phase === "stretch"
  readonly property bool otherSide: stretching && current.id === "neckTilt" && clock >= current.seconds / 2

  function next() {
    if (step + 1 < stretches.length) {
      step += 1
      countdown.restart()
    } else {
      phase = "done"
    }
  }

  width: 420
  height: column.implicitHeight + 48
  radius: 20
  color: paper
  border { width: 1; color: line }

  FontLoader { id: face; source: "SchibstedGrotesk.woff2" }

  component Words: Text {
    width: parent.width
    textFormat: Text.PlainText
    wrapMode: Text.WordWrap
    color: root.soft
    font { family: face.name; pixelSize: 17; variableAxes: ({ wght: 400 }) }
  }

  component Choice: Rectangle {
    id: choice
    property alias label: words.text
    property bool main: false
    signal chosen()
    height: 44
    radius: 10
    color: main ? (area.containsMouse ? "#0a201d" : root.ink) : area.containsMouse ? "#d3dfda" : "transparent"
    border { width: main ? 0 : 2; color: root.line }
    Words {
      id: words
      anchors.verticalCenter: parent.verticalCenter
      horizontalAlignment: Text.AlignHCenter
      color: choice.main ? root.paper : root.ink
      font.variableAxes: ({ wght: 650 })
    }
    MouseArea { id: area; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: choice.chosen() }
  }

  // Counts through one stretch, then moves on.
  NumberAnimation {
    id: countdown
    target: root
    property: "clock"
    from: 0
    to: root.current.seconds
    duration: root.current.seconds * 1000
    running: root.stretching
    onFinished: root.next()
  }
  // An invitation nobody answers goes away by itself.
  Timer { interval: 45000; running: root.phase === "invite"; onTriggered: root.finished() }
  Timer { interval: 3500; running: root.phase === "done"; onTriggered: root.finished() }

  Column {
    id: column
    x: 24
    y: 24
    width: parent.width - 48
    spacing: 10

    Words {
      text: root.stretching ? `${root.step + 1} of ${root.stretches.length}` : "Headrise"
      font { pixelSize: 15; variableAxes: ({ wght: 650 }) }
    }

    Canvas {
      id: figure
      readonly property string which: root.stretching ? root.current.id : "chinTuck"
      readonly property real p: root.stretching ? Figures.pose(which, root.clock, root.current.seconds) : root.phase === "done" ? 1 : 0
      readonly property bool other: root.otherSide
      width: parent.width
      height: Math.round(width * Figures.ratio)
      onWhichChanged: requestPaint()
      onPChanged: requestPaint()
      onOtherChanged: requestPaint()
      onPaint: Figures.draw(getContext("2d"), width, which, p, other, root.ink, root.paper, root.phase === "stretch" ? root.glow : "transparent")
    }

    // The desk line under the figure, which fills up as the time goes by.
    Rectangle {
      width: parent.width
      height: 4
      radius: 2
      color: root.stretching ? root.line : root.ink
      Rectangle {
        visible: root.stretching
        height: parent.height
        radius: 2
        color: root.ink
        width: parent.width * Math.min(root.clock / root.current.seconds, 1)
      }
    }

    Item { width: 1; height: 2 }

    Item {
      width: parent.width
      height: title.implicitHeight
      Words {
        id: title
        width: parent.width - 60
        text: root.phase === "invite" ? "Time to stretch" : root.phase === "done" ? "Nicely done" : root.current.title
        color: root.ink
        font { pixelSize: 28; letterSpacing: -0.6; variableAxes: ({ wght: 720 }) }
      }
      Words {
        visible: root.stretching
        horizontalAlignment: Text.AlignRight
        text: Math.max(Math.ceil(root.current.seconds - root.clock), 0)
        color: root.ink
        font { pixelSize: 28; variableAxes: ({ wght: 720 }) }
      }
    }

    Words {
      height: 50
      text: {
        if (root.phase === "invite") return `${root.stretches.length} stretches at your desk, ${root.stretches.reduce((sum, s) => sum + s.seconds, 0)} seconds in all.`
        if (root.phase === "done") return "Sit tall. Headrise is watching again."
        return root.otherSide ? "Now the other side. Slowly, without forcing it." : root.current.text
      }
    }

    Row {
      width: parent.width
      spacing: 10
      opacity: root.phase === "done" ? 0 : 1
      enabled: root.phase !== "done"
      Choice {
        width: (parent.width - 10) / 2
        main: !root.stretching
        label: root.stretching ? "Skip" : "Start"
        onChosen: root.stretching ? root.next() : root.phase = "stretch"
      }
      Choice {
        width: (parent.width - 10) / 2
        label: root.stretching ? "End break" : "Not now"
        onChosen: root.finished()
      }
    }
  }
}
