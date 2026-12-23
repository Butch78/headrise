import QtQuick
import "figures.js" as Figures

// A stretch break: an invitation, three stretches, and how you are doing at the end.
// The coach is a program that watches through the camera: `order` is a line for it, and `hear`
// takes in a line from it. Without it, or with the camera off, a clock counts each stretch down.
// Plain Qt Quick, so it can be drawn without a desktop. shell.qml puts it on the screen.
Rectangle {
  id: root

  /** Skips the invitation, for a break you asked for. */
  property bool now: false
  property var stretches: Figures.pick()
  property string phase: now ? "stretch" : "invite"
  property int step: 0
  /** Seconds into the current stretch. */
  property real clock: 0
  signal finished()
  signal order(string line)

  /** How this stretch is led: "" until the coach has answered, then "live" or "clock". */
  property string lead: ""
  property bool coachReady: false
  property bool cameraOn: false
  property var live: ({})
  property var progress: ({})
  property int completed: 0

  readonly property color ink: "#12302c"
  readonly property color soft: "#48625d"
  readonly property color paper: "#e4ebe8"
  readonly property color line: "#a9beb8"
  readonly property color aim: "#c0d0ca"
  readonly property color glow: "#ff7a1a"

  readonly property var current: stretches[Math.min(step, stretches.length - 1)]
  readonly property bool stretching: phase === "stretch"
  readonly property bool watched: stretching && lead === "live"
  readonly property bool otherSide: stretching && current.id === "neckTilt"
    && (watched ? live.right : clock >= current.seconds / 2)

  function begin() {
    lead = ""
    clock = 0
    live = {}
    if (coachReady) order("start " + current.id)
  }
  function byTheClock() {
    if (!stretching || lead === "clock") return
    lead = "clock"
    countdown.restart()
  }
  function next() {
    countdown.stop()
    if (step + 1 < stretches.length) {
      step += 1
      begin()
    } else {
      phase = "done"
    }
  }
  function toggleCamera() {
    cameraOn = !cameraOn
    order("camera " + (cameraOn ? "on" : "off"))
    if (!cameraOn) byTheClock()
  }

  function hear(line) {
    let said
    try {
      said = JSON.parse(line)
    } catch (e) {
      return
    }
    if (said.camera !== undefined) {
      progress = said
      if (!coachReady) {
        cameraOn = said.camera
        coachReady = true
        if (stretching && lead === "") order("start " + current.id)
      }
    } else if (said.guided) {
      byTheClock()
    } else if (said.live && stretching && lead !== "clock") {
      live = said
      lead = "live"
      if (said.done) {
        completed += 1
        next()
      }
    }
  }

  onPhaseChanged: {
    if (phase === "stretch") begin()
    if (phase === "done") order("end")
  }
  Component.onCompleted: if (stretching) begin()

  function summary() {
    const lines = []
    if (progress.breaks > 0) {
      lines.push(`${progress.breaks} of ${progress.goal} breaks today${progress.streak > 1 ? `, ${progress.streak} days in a row` : ""}.`)
    }
    if (progress.upright >= 0) {
      lines.push(`Upright ${progress.upright}% of today${progress.usual >= 0 ? `, usually ${progress.usual}%` : ""}.`)
    }
    if (progress.praise) lines.push(progress.praise)
    return lines.length > 0 ? lines.join("\n") : "Headrise is watching your posture again."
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
    onFinished: {
      root.order("finished " + root.current.id)
      root.completed += 1
      root.next()
    }
  }
  // The camera takes a second or two to start. If nothing comes back, carry on without it.
  Timer { interval: 8000; running: root.stretching && root.lead === ""; onTriggered: root.byTheClock() }
  // An invitation nobody answers goes away by itself.
  Timer { interval: 45000; running: root.phase === "invite"; onTriggered: root.finished() }
  Timer { interval: 8000; running: root.phase === "done"; onTriggered: root.finished() }

  Column {
    id: column
    x: 24
    y: 24
    width: parent.width - 48
    spacing: 10

    Item {
      width: parent.width
      height: heading.implicitHeight
      Words {
        id: heading
        text: root.stretching ? `${root.step + 1} of ${root.stretches.length}` : "Headrise"
        font { pixelSize: 15; variableAxes: ({ wght: 650 }) }
      }
      Row {
        anchors.right: parent.right
        spacing: 7
        visible: root.coachReady && root.phase !== "done"
        Rectangle {
          anchors.verticalCenter: parent.verticalCenter
          width: 9; height: 9; radius: 5
          color: root.watched ? root.glow : "transparent"
          border { width: root.watched ? 0 : 2; color: root.cameraOn ? root.soft : root.line }
        }
        Words {
          width: implicitWidth
          text: root.watched ? "Camera on" : root.cameraOn ? "Coaching on" : "Coaching off"
          font { pixelSize: 15; underline: hover.hovered; variableAxes: ({ wght: 650 }) }
        }
        TapHandler { onTapped: root.toggleCamera() }
        HoverHandler { id: hover; cursorShape: Qt.PointingHandCursor }
      }
    }

    Canvas {
      id: figure
      readonly property string which: root.stretching ? root.current.id : "chinTuck"
      // On the last page the head sits the higher, the more upright today was.
      property real p: {
        if (root.watched) return which === "neckTilt" ? root.live.pose : Math.min(Math.max(root.live.pose, 0), 1.1)
        if (root.stretching) return root.lead === "" ? 0 : Figures.pose(which, root.clock, root.current.seconds) * (root.otherSide ? -1 : 1)
        if (root.phase === "invite") return 0
        return root.progress.upright >= 0 ? root.progress.upright / 100 : 1
      }
      Behavior on p { enabled: root.watched || root.phase === "done"; NumberAnimation { duration: root.watched ? 120 : 900; easing.type: Easing.OutCubic } }
      readonly property bool other: root.otherSide
      width: parent.width
      height: Math.round(width * Figures.ratio)
      onWhichChanged: requestPaint()
      onPChanged: requestPaint()
      onOtherChanged: requestPaint()
      readonly property bool inIt: root.watched && root.live.good
      onInItChanged: requestPaint()
      onPaint: Figures.draw(getContext("2d"), width, which, p, other, {
        ink: root.ink,
        paper: root.paper,
        glow: root.stretching && !inIt ? root.glow : "",
        target: root.watched ? root.aim : ""
      })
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
        color: figure.inIt ? root.glow : root.ink
        width: parent.width * Math.min(root.watched ? root.live.progress : root.clock / root.current.seconds, 1)
      }
    }

    Item { width: 1; height: 2 }

    Item {
      width: parent.width
      height: title.implicitHeight
      Words {
        id: title
        width: parent.width - 60
        text: root.phase === "invite" ? "Time to stretch" : root.phase === "done" ? (root.completed > 0 ? "Nicely done" : "Maybe next time") : root.current.title
        color: root.ink
        font { pixelSize: 28; letterSpacing: -0.6; variableAxes: ({ wght: 720 }) }
      }
      Words {
        visible: root.stretching
        horizontalAlignment: Text.AlignRight
        text: root.watched ? (root.current.id === "shoulderRoll" ? `${root.live.left} ×` : root.live.left)
          : root.lead === "" ? "" : Math.max(Math.ceil(root.current.seconds - root.clock), 0)
        color: root.ink
        font { pixelSize: 28; variableAxes: ({ wght: 720 }) }
      }
    }

    Words {
      height: 72
      // Read from further back while you stretch.
      color: root.watched ? root.ink : root.soft
      font { pixelSize: root.watched ? 20 : 17; variableAxes: ({ wght: root.watched ? 600 : 400 }) }
      text: {
        if (root.phase === "invite") {
          const goal = root.progress.goal ? ` ${root.progress.breaks} of ${root.progress.goal} breaks done today.` : ""
          return "Three stretches, about a minute." + goal
            + (root.cameraOn ? " The camera helps with your technique. No pictures are kept." : "")
        }
        if (root.phase === "done") return root.summary()
        if (root.watched && root.live.tip) return root.live.tip
        if (root.lead === "" && root.cameraOn && root.current.coached) return "Starting the camera..."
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
        onChosen: {
          if (!root.stretching) {
            root.phase = "stretch"
            return
          }
          root.order("skip")
          root.next()
        }
      }
      Choice {
        width: (parent.width - 10) / 2
        label: root.stretching ? "End break" : "Not now"
        onChosen: root.finished()
      }
    }
  }
}
