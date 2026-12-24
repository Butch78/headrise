import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland

// Puts the gym card in the middle of the screen. "headrise gym" starts this.
ShellRoot {
  id: root
  readonly property string program: Quickshell.env("HEADRISE_PROGRAM") || "headrise"
  /** Orders still to give, one at a time and in the order they were asked for. */
  property var waiting: [["state"]]

  function next() {
    if (book.running || waiting.length === 0) return
    book.command = [program, "gym"].concat(waiting[0])
    waiting = waiting.slice(1)
    book.running = true
  }
  Component.onCompleted: next()

  Process {
    id: book
    stdout: StdioCollector { id: answer }
    stderr: StdioCollector { id: complaint }
    onExited: (code) => {
      if (code === 0) card.hear(answer.text)
      else card.fail(complaint.text.split("\n")[0].replace("headrise: ", ""))
      root.next()
    }
  }

  PanelWindow {
    readonly property string wanted: Quickshell.env("HEADRISE_SCREEN") || ""

    screen: Quickshell.screens.find((s) => s.name === wanted) || Quickshell.screens[0]
    implicitWidth: card.width
    implicitHeight: card.height
    color: "transparent"
    exclusiveZone: 0
    WlrLayershell.namespace: "headrise-gym"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    Gym {
      id: card
      onOrder: (words) => { root.waiting = root.waiting.concat([words]); root.next() }
      onFinished: Qt.quit()
    }
  }
}
