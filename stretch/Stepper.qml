import QtQuick

// A number with a button on each side. Hold a button to go faster.
Item {
  id: root
  property string label: ""
  property real value: 0
  property real step: 1
  property real from: 0
  property real to: 100
  property string unit: ""
  /** The number is right now, after a click or a longer press. */
  signal chosen(real value)

  height: 40

  component Side: Rectangle {
    id: side
    property alias sign: words.text
    property real by: 0
    function go() { root.value = Math.max(root.from, Math.min(root.to, root.value + by)) }
    width: 40
    height: 40
    radius: 10
    color: area.containsMouse ? "#d3dfda" : "transparent"
    border { width: 2; color: "#a9beb8" }
    Words { id: words; anchors.centerIn: parent; color: "#12302c"; font { pixelSize: 20; variableAxes: ({ wght: 650 }) } }
    MouseArea {
      id: area
      anchors.fill: parent
      hoverEnabled: true
      cursorShape: Qt.PointingHandCursor
      onPressed: { side.go(); again.interval = 400; again.start() }
      onReleased: { again.stop(); root.chosen(root.value) }
      onCanceled: { again.stop(); root.chosen(root.value) }
    }
    Timer { id: again; repeat: true; onTriggered: { interval = 70; side.go() } }
  }

  Words { anchors.verticalCenter: parent.verticalCenter; width: parent.width - 190; text: root.label; color: "#12302c" }
  Row {
    anchors.right: parent.right
    Side { sign: "−"; by: -root.step }
    Words {
      width: 100
      height: 40
      horizontalAlignment: Text.AlignHCenter
      verticalAlignment: Text.AlignVCenter
      text: root.value + (root.unit ? " " + root.unit : "")
      color: "#12302c"
      font { variableAxes: ({ wght: 650 }) }
    }
    Side { sign: "+"; by: root.step }
  }
}
