import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland

// The stretch break, a rest for the eyes, a walk or a little German, in a corner of the screen you are using. headrise starts this and it closes
// itself. It never takes the keyboard, so you can finish your sentence first.
ShellRoot {
  id: root
  readonly property bool eyes: Quickshell.env("HEADRISE_EYES") === "1"
  /** Minutes at the desk, for a walk. */
  readonly property string walk: Quickshell.env("HEADRISE_WALK") || ""
  /** "invite" or "now", for German. */
  readonly property string german: Quickshell.env("HEADRISE_GERMAN") || ""
  readonly property string program: Quickshell.env("HEADRISE_PROGRAM") || "headrise"
  readonly property var card: holder.item

  // Watches the stretches through the camera. It ends when this does.
  Process {
    id: coach
    command: [root.program, "coach"]
    running: root.walk === "" && root.german === ""
    stdinEnabled: true
    stdout: SplitParser { onRead: (line) => root.card.hear(line) }
    onExited: root.card.byTheClock()
  }

  // The questions of a German break.
  Process {
    command: [root.program, "quiz"]
    running: root.german !== ""
    stdout: StdioCollector { id: quiz }
    onExited: (code) => {
      try {
        root.card.steps = JSON.parse(quiz.text).steps
      } catch (e) {
        Qt.quit()
      }
    }
  }

  // You are not looking at the screen when the time is up.
  Process {
    id: sound
    command: ["pw-play", "--volume=0.5", "/usr/share/sounds/freedesktop/stereo/complete.oga"]
  }

  PanelWindow {
    id: window

    readonly property string wanted: Quickshell.env("HEADRISE_SCREEN") || ""

    screen: Quickshell.screens.find((s) => s.name === wanted) || Quickshell.screens[0]
    anchors { bottom: true; right: true }
    margins { bottom: 24; right: 24 }
    implicitWidth: holder.width
    implicitHeight: holder.height
    color: "transparent"
    exclusiveZone: 0
    WlrLayershell.namespace: "headrise-stretch"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    Loader {
      id: holder
      sourceComponent: root.german !== "" ? german : root.walk !== "" ? walk : root.eyes ? eyes : stretches

      Component {
        id: stretches
        Card {
          now: Quickshell.env("HEADRISE_NOW") === "1"
          onFinished: leave.start()
          onOrder: (line) => coach.write(line + "\n")
        }
      }
      Component {
        id: walk
        Walk {
          minutes: parseInt(root.walk, 10) || 0
          onFinished: leave.start()
          onOrder: (word) => Quickshell.execDetached([root.program, word])
        }
      }
      Component {
        id: german
        German {
          invite: root.german === "invite"
          anki: Quickshell.env("HEADRISE_ANKI") === "1"
          onFinished: leave.start()
          onOrder: (word) => Quickshell.execDetached([root.program, word])
          onAnswered: (id, right) => Quickshell.execDetached([root.program, "quiz", id, right ? "right" : "wrong"])
        }
      }
      Component {
        id: eyes
        Eyes {
          onFinished: leave.start()
          onOrder: (line) => coach.write(line + "\n")
          onChime: sound.running = true
        }
      }

      NumberAnimation on opacity { from: 0; to: 1; duration: 350; easing.type: Easing.OutCubic }
      NumberAnimation { id: leave; target: holder; property: "opacity"; to: 0; duration: 250; onFinished: Qt.quit() }
    }
  }
}
