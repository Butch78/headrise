import QtQuick
import Quickshell
import Quickshell.Wayland

// The posture glow, on every screen. desk-stretch starts this when you slouch and stops it when
// you sit up. Clicks and keys go straight through to the apps underneath.
ShellRoot {
  Variants {
    model: Quickshell.screens

    PanelWindow {
      id: window

      required property var modelData

      screen: modelData
      anchors { top: true; bottom: true; left: true; right: true }
      color: "transparent"
      exclusionMode: ExclusionMode.Ignore
      WlrLayershell.namespace: "desk-posture-glow"
      WlrLayershell.layer: WlrLayer.Overlay
      WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
      mask: Region {}

      Glow {
        id: glow

        width: Math.ceil(window.width / shrink)
        height: Math.ceil(window.height / shrink)
        scale: shrink
        transformOrigin: Item.TopLeft

        // Fades in, breathes twice to be noticed, then holds still.
        SequentialAnimation on opacity {
          NumberAnimation { from: 0; to: 1; duration: 900; easing.type: Easing.OutCubic }
          SequentialAnimation {
            loops: 2
            NumberAnimation { to: 0.45; duration: 1100; easing.type: Easing.InOutSine }
            NumberAnimation { to: 1; duration: 1100; easing.type: Easing.InOutSine }
          }
          NumberAnimation { to: 0.75; duration: 1100; easing.type: Easing.InOutSine }
        }
      }
    }
  }
}
