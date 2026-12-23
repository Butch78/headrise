import QtQuick

// A button on one of the small cards.
Rectangle {
  id: choice
  property alias label: words.text
  signal chosen()
  height: 40
  radius: 10
  color: area.containsMouse ? "#d3dfda" : "transparent"
  border { width: 2; color: "#a9beb8" }
  Words {
    id: words
    anchors.centerIn: parent
    color: "#12302c"
    font.variableAxes: ({ wght: 650 })
  }
  MouseArea { id: area; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: choice.chosen() }
}
