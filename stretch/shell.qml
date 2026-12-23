import QtQuick
import Quickshell
import Quickshell.Wayland

// The stretch break, in a corner of the screen you are using. headrise starts this and it closes
// itself. It never takes the keyboard, so you can finish your sentence first.
ShellRoot {
  PanelWindow {
    id: window

    readonly property string wanted: Quickshell.env("HEADRISE_SCREEN") || ""

    screen: Quickshell.screens.find((s) => s.name === wanted) || Quickshell.screens[0]
    anchors { bottom: true; right: true }
    margins { bottom: 24; right: 24 }
    implicitWidth: card.width
    implicitHeight: card.height
    color: "transparent"
    exclusiveZone: 0
    WlrLayershell.namespace: "headrise-stretch"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

    Card {
      id: card
      now: Quickshell.env("HEADRISE_NOW") === "1"
      onFinished: leave.start()

      NumberAnimation on opacity { from: 0; to: 1; duration: 350; easing.type: Easing.OutCubic }
      NumberAnimation { id: leave; target: card; property: "opacity"; to: 0; duration: 250; onFinished: Qt.quit() }
    }
  }
}
