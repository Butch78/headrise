import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons

// Puts your week above the wallpaper and below every window. A click on a square opens its page in the
// browser; every other click goes through to the desktop.
Item {
  id: root

  readonly property string program: Quickshell.env("HOME") + "/.local/share/headrise/bin/headrise"
  property var week: ({})
  readonly property bool on: week.on === true
  property date now: new Date()

  function read(raw) {
    try {
      const said = JSON.parse(String(raw || "").slice(0, 100000))
      week = said && Array.isArray(said.habits) ? said : ({})
    } catch (e) {
      // Not written yet; the next change brings it.
    }
  }

  Commons.Translations { id: catalog; directory: Qt.resolvedUrl("i18n") }

  FileView {
    id: file
    path: Quickshell.env("XDG_RUNTIME_DIR") + "/headrise-week.json"
    watchChanges: true
    printErrors: false
    onLoaded: root.read(text())
    onFileChanged: reload()
  }

  Process {
    id: refresh
    command: [root.program, "background", "refresh"]
    onExited: if (!root.on) file.reload()
  }
  Process { id: opener }
  function open(habit, day) {
    opener.command = [root.program, "open", habit, day]
    opener.running = true
    fetching.left = 10
  }

  // For a few minutes after a click, what you noted shows up soon.
  Process { id: fetch; command: [root.program, "background", "fetch"] }
  Timer {
    id: fetching
    property int left: 0
    interval: 30000
    repeat: true
    running: root.on && left > 0
    onTriggered: { left--; fetch.running = true }
  }
  Component.onCompleted: refresh.running = true

  Timer {
    interval: 60000
    repeat: true
    running: root.on
    onTriggered: {
      root.now = new Date()
      if (root.now.getMinutes() % 2 === 0) refresh.running = true
    }
  }

  Variants {
    model: root.on ? Quickshell.screens : []

    PanelWindow {
      required property var modelData

      screen: modelData
      anchors { left: true; bottom: true }
      margins { left: Style.space(40); bottom: Style.space(40) }
      implicitWidth: card.implicitWidth
      implicitHeight: card.implicitHeight
      color: "transparent"
      exclusionMode: ExclusionMode.Ignore
      mask: Region { x: card.door.x; y: card.door.y; width: card.door.width; height: card.door.height }
      WlrLayershell.namespace: "headrise-week"
      WlrLayershell.layer: WlrLayer.Bottom
      WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

      Week {
        id: card
        anchors.fill: parent
        strings: catalog
        week: root.week
        now: root.now
        onChosen: (habit, day) => root.open(habit, day)
      }
    }
  }
}
